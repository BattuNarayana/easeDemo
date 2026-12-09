
const http = require("http");
const net = require("net");
const httpProxy = require("http-proxy");

async function canConnect(host, port) {
    return new Promise((resolve) => {
        const socket = net.createConnection({ host, port });

        socket.setTimeout(2000);

        socket.once("connect", () => {
            socket.destroy();
            resolve(true);
        });

        socket.once("error", () => {
            socket.destroy();
            resolve(false);
        });

        socket.once("timeout", () => {
            socket.destroy();
            resolve(false);
        });
    });
}

async function resolveTargetHost(port) {
    const candidates = ["127.0.0.1", "::1"];

    for (const host of candidates) {
        if (await canConnect(host, port)) {
            return host;
        }
    }

    throw new Error(
        `Cannot reach an application on port ${port} using IPv4 or IPv6.`
    );
}

async function startProxy(
    requestedHost,
    targetPort,
    proxyPort = 8787,
    auth
) {
    if (
        !Number.isInteger(targetPort) ||
        targetPort < 1 ||
        targetPort > 65535 ||
        !Number.isInteger(proxyPort) ||
        proxyPort < 1 ||
        proxyPort > 65535 ||
        targetPort === proxyPort
    ) {
        throw new Error("Invalid proxy configuration.");
    }

    if (
        requestedHost !== null &&
        requestedHost !== "127.0.0.1" &&
        requestedHost !== "::1"
    ) {
        throw new Error("Only localhost application targets are allowed.");
    }

    if (
        !auth ||
        typeof auth.handle !== "function" ||
        typeof auth.isAuthorized !== "function" ||
        typeof auth.sendLoginPage !== "function"
    ) {
        throw new Error("Authentication module is required.");
    }

    // Use the exact selected host. Resolve only for manual port entry.
    const targetHost =
        requestedHost || await resolveTargetHost(targetPort);

    // Confirm the selected endpoint is reachable.
    if (!(await canConnect(targetHost, targetPort))) {
        throw new Error(
            `Cannot reach the selected application at ${targetHost}:${targetPort}.`
        );
    }

    const targetAddress =
        targetHost === "::1"
            ? `http://[${targetHost}]:${targetPort}`
            : `http://${targetHost}:${targetPort}`;

    console.log(`Target application: ${targetAddress}`);

    const proxy = httpProxy.createProxyServer({
        target: targetAddress,
        changeOrigin: true,
        ws: true,
        xfwd: true
    });

    proxy.on("error", (error, req, res) => {
        console.error("Proxy error:", error.message);

        if (res && typeof res.writeHead === "function") {
            if (!res.headersSent) {
                res.writeHead(502, {
                    "Content-Type": "text/plain"
                });
            }

            if (!res.writableEnded) {
                res.end(
                    "easeDemo: Unable to reach the local application."
                );
            }
        } else if (res && typeof res.destroy === "function") {
            res.destroy();
        }
    });

    const server = http.createServer((req, res) => {
        if (auth.handle(req, res)) {
            return;
        }

        if (!auth.isAuthorized(req)) {
            auth.sendLoginPage(res);
            return;
        }

        proxy.web(req, res);
    });

    server.on("upgrade", (req, socket, head) => {
        if (!auth.isAuthorized(req)) {
            socket.write(
                "HTTP/1.1 401 Unauthorized\r\n" +
                "Connection: close\r\n\r\n"
            );

            socket.destroy();
            return;
        }

        proxy.ws(req, socket, head);
    });

    await new Promise((resolve, reject) => {
        server.once("error", reject);

        server.listen(proxyPort, "127.0.0.1", () => {
            server.removeListener("error", reject);
            resolve();
        });
    }).catch((error) => {
        proxy.close();
        throw error;
    });

    console.log(
        `easeDemo proxy running: ${proxyPort} -> ${targetAddress}`
    );

    return {
        server,
        proxy,
        port: proxyPort,
        targetHost,

        stop() {
            return new Promise((resolve, reject) => {
                server.close((error) => {
                    if (error) {
                        return reject(error);
                    }

                    console.log("easeDemo proxy stopped.");
                    resolve();
                });
            });
        }
    };
}

module.exports = { startProxy };
