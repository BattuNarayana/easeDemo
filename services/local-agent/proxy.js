
const http = require("http");
const net = require("net");
const httpProxy = require("http-proxy");

const DEFAULT_PROXY_PORT = 8787;
const CONNECTION_TIMEOUT = 2000;
const SHUTDOWN_TIMEOUT = 5000;

function validatePort(port, name) {
    if (
        !Number.isInteger(port) ||
        port < 1 ||
        port > 65535
    ) {
        throw new Error(`Invalid ${name}.`);
    }
}

function isLoopbackHost(host) {
    return (
        host === "127.0.0.1" ||
        host === "::1" ||
        host === "localhost"
    );
}

function canConnect(host, port) {
    return new Promise(resolve => {
        const socket = net.createConnection({
            host,
            port
        });

        let settled = false;

        function finish(result) {
            if (settled) return;

            settled = true;
            socket.destroy();
            resolve(result);
        }

        socket.setTimeout(CONNECTION_TIMEOUT);

        socket.once("connect", () => finish(true));
        socket.once("timeout", () => finish(false));
        socket.once("error", () => finish(false));
    });
}

async function resolveTargetHost(requestedHost, targetPort) {
    if (requestedHost && !isLoopbackHost(requestedHost)) {
        throw new Error(
            "Only localhost applications can be shared."
        );
    }

    const candidates = requestedHost === "localhost"
        ? ["127.0.0.1", "::1"]
        : requestedHost
            ? [requestedHost]
            : ["127.0.0.1", "::1"];

    for (const host of candidates) {
        if (await canConnect(host, targetPort)) {
            return host;
        }
    }

    throw new Error(
        `Cannot connect to the application on port ${targetPort}. Make sure it is running.`
    );
}

function startProxy(
    requestedHost,
    targetPort,
    proxyPort = DEFAULT_PROXY_PORT,
    auth
) {
    return new Promise(async (resolve, reject) => {
        let targetHost;
        let target;

        try {
            validatePort(targetPort, "target port");
            validatePort(proxyPort, "proxy port");

            if (targetPort === proxyPort) {
                throw new Error(
                    "Target port and proxy port cannot be the same."
                );
            }

            if (
                !auth ||
                typeof auth.handle !== "function" ||
                typeof auth.isAuthorized !== "function" ||
                typeof auth.sendLoginPage !== "function"
            ) {
                throw new Error(
                    "A valid authentication handler is required."
                );
            }

            targetHost = await resolveTargetHost(
                requestedHost,
                targetPort
            );

            target = `http://${targetHost}:${targetPort}`;
        } catch (error) {
            reject(error);
            return;
        }

        const proxy = httpProxy.createProxyServer({
            target,
            changeOrigin: true,
            ws: true,
            xfwd: true,
            proxyTimeout: 30000,
            timeout: 30000
        });

        const sockets = new Set();
        const upgradedSockets = new Set();

        let stopping = false;
        let stopPromise = null;

        const server = http.createServer((req, res) => {
            if (stopping) {
                res.writeHead(503, {
                    "Connection": "close",
                    "Content-Type": "text/plain"
                });

                res.end("Sharing session is shutting down.");
                return;
            }

            try {
                // Authentication endpoints are handled first.
                if (auth.handle(req, res)) {
                    return;
                }

                if (!auth.isAuthorized(req)) {
                    auth.sendLoginPage(res);
                    return;
                }

                proxy.web(req, res);
            } catch (error) {
                console.error(
                    "[easeDemo] Proxy request error:",
                    error.message
                );

                if (!res.headersSent && !res.destroyed) {
                    res.writeHead(500, {
                        "Content-Type": "text/plain",
                        "Cache-Control": "no-store"
                    });

                    res.end("Internal proxy error.");
                } else if (!res.destroyed) {
                    res.destroy();
                }
            }
        });

        // Track incoming TCP connections.
        server.on("connection", socket => {
            sockets.add(socket);

            socket.once("close", () => {
                sockets.delete(socket);
                upgradedSockets.delete(socket);
            });
        });

        // Handle WebSocket upgrades separately.
        server.on("upgrade", (req, socket, head) => {
            if (stopping) {
                socket.end(
                    "HTTP/1.1 503 Service Unavailable\r\n" +
                    "Connection: close\r\n\r\n"
                );

                return;
            }

            let authorized = false;

            try {
                authorized = auth.isAuthorized(req);
            } catch (error) {
                console.error(
                    "[easeDemo] WebSocket authentication error:",
                    error.message
                );
            }

            if (!authorized) {
                socket.end(
                    "HTTP/1.1 401 Unauthorized\r\n" +
                    "Connection: close\r\n" +
                    "Content-Length: 0\r\n\r\n"
                );

                return;
            }

            upgradedSockets.add(socket);

            try {
                proxy.ws(req, socket, head);
            } catch (error) {
                console.error(
                    "[easeDemo] WebSocket proxy error:",
                    error.message
                );

                socket.destroy();
            }
        });

        // Handle proxy errors without crashing the process.
        proxy.on("error", (error, req, res) => {
            console.error(
                "[easeDemo] Upstream proxy error:",
                error.message
            );

            if (res && !res.destroyed) {
                if (!res.headersSent) {
                    res.writeHead(502, {
                        "Content-Type": "text/plain",
                        "Connection": "close"
                    });

                    res.end(
                        "The shared application is temporarily unavailable."
                    );
                } else {
                    res.destroy();
                }

                return;
            }

            const socket = req?.socket;

            if (socket && !socket.destroyed) {
                socket.destroy();
            }
        });

        server.on("clientError", (error, socket) => {
            if (!socket.destroyed) {
                socket.end(
                    "HTTP/1.1 400 Bad Request\r\n" +
                    "Connection: close\r\n\r\n"
                );
            }
        });

        // Start listening only on the local machine.
        server.once("error", error => {
            proxy.close();

            reject(
                new Error(
                    `Could not start local proxy on port ${proxyPort}: ${error.message}`
                )
            );
        });

        server.listen(proxyPort, "127.0.0.1", () => {
            server.removeAllListeners("error");

            console.log(
                `[easeDemo] Proxy listening on 127.0.0.1:${proxyPort}`
            );

            console.log(
                `[easeDemo] Forwarding requests to ${target}`
            );

            resolve({
                server,
                proxy,
                port: proxyPort,
                targetHost,

                stop() {
                    if (stopPromise) {
                        return stopPromise;
                    }

                    stopping = true;

                    stopPromise = new Promise((resolveStop, rejectStop) => {
                        let completed = false;
                        let shutdownTimer;

                        function finish(error) {
                            if (completed) return;

                            completed = true;

                            if (shutdownTimer) {
                                clearTimeout(shutdownTimer);
                            }

                            if (error) {
                                rejectStop(error);
                            } else {
                                resolveStop();
                            }
                        }

                        // Stop accepting new connections.
                        try {
                            server.close(error => {
                                if (
                                    error &&
                                    error.code !== "ERR_SERVER_NOT_RUNNING"
                                ) {
                                    finish(error);
                                    return;
                                }

                                finish();
                            });
                        } catch (error) {
                            if (
                                error.code === "ERR_SERVER_NOT_RUNNING"
                            ) {
                                finish();
                            } else {
                                finish(error);
                            }
                        }

                        // WebSocket connections can otherwise keep the
                        // HTTP server alive indefinitely.
                        for (const socket of upgradedSockets) {
                            socket.destroy();
                        }

                        upgradedSockets.clear();

                        // Give ordinary HTTP requests time to finish.
                        // Force-close remaining connections afterwards.
                        shutdownTimer = setTimeout(() => {
                            for (const socket of sockets) {
                                socket.destroy();
                            }

                            if (
                                typeof server.closeAllConnections ===
                                "function"
                            ) {
                                server.closeAllConnections();
                            }

                            // The close callback normally completes after
                            // all connections have been closed.
                            if (!completed) {
                                finish(
                                    new Error(
                                        "Proxy shutdown timed out."
                                    )
                                );
                            }
                        }, SHUTDOWN_TIMEOUT);

                        if (typeof shutdownTimer.unref === "function") {
                            shutdownTimer.unref();
                        }
                    });

                    return stopPromise;
                }
            });
        });
    });
}

module.exports = {
    startProxy
};
