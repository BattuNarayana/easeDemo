
const readline = require("readline");
const { spawn } = require("child_process");

const { startProxy } = require("./proxy");
const { startTunnel } = require("./tunnel");
const { createAuth } = require("./auth");
const { buildViteProject } = require("./project");
const { startStaticServer } = require("./static-server");

const PROXY_PORT = 8787;

let sessionActive = false;

function validateHost(host) {
    return (
        host === undefined ||
        host === null ||
        host === "127.0.0.1" ||
        host === "::1" ||
        host === "localhost"
    );
}

function validatePort(port) {
    return (
        Number.isInteger(port) &&
        port >= 1 &&
        port <= 65535 &&
        port !== PROXY_PORT
    );
}

function promptForPassword() {
    return new Promise((resolve, reject) => {
        const rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout
        });

        rl.question("Enter sharing password: ", answer => {
            rl.close();
            resolve(answer);
        });

        rl.on("error", error => {
            rl.close();
            reject(error);
        });
    });
}

async function resolvePassword(password) {
    const result = password === undefined
        ? await promptForPassword()
        : password;

    if (
        typeof result !== "string" ||
        Buffer.byteLength(result, "utf8") < 8 ||
        Buffer.byteLength(result, "utf8") > 1024
    ) {
        throw new Error(
            "Share password must contain between 8 and 1024 bytes."
        );
    }

    return result;
}

function copyToClipboard(value) {
    return new Promise(resolve => {
        let command;
        let args = [];

        if (process.platform === "win32") {
            command = "clip";
        } else if (process.platform === "darwin") {
            command = "pbcopy";
        } else {
            command = "xclip";
            args = ["-selection", "clipboard"];
        }

        let child;

        try {
            child = spawn(command, args, {
                windowsHide: true,
                stdio: ["pipe", "ignore", "ignore"]
            });
        } catch {
            resolve(false);
            return;
        }

        let completed = false;

        function finish(success) {
            if (completed) return;

            completed = true;
            resolve(success);
        }

        child.once("error", () => finish(false));
        child.once("close", code => finish(code === 0));

        child.stdin.once("error", () => finish(false));
        child.stdin.end(value);
    });
}

function reserveSession() {
    if (sessionActive) {
        throw new Error(
            "A sharing session is already running or starting."
        );
    }

    sessionActive = true;
}

function releaseSession() {
    sessionActive = false;
}

function normalizeArguments(hostOrPort, portOrPassword, password) {
    let host;
    let port;
    let resolvedPassword;

    if (typeof hostOrPort === "number") {
        // Legacy: startSession(port, password)
        host = "127.0.0.1";
        port = hostOrPort;
        resolvedPassword = portOrPassword;
    } else {
        // Current: startSession(host, port, password)
        host = hostOrPort || "127.0.0.1";
        port = portOrPassword;
        resolvedPassword = password;
    }

    if (!validateHost(host)) {
        throw new Error(
            "Only localhost applications can be shared."
        );
    }

    if (!validatePort(port)) {
        throw new Error("Invalid application port.");
    }

    return {
        host,
        port,
        password: resolvedPassword
    };
}

async function startSessionResources(
    host,
    port,
    suppliedPassword,
    staticServer = null
) {
    let auth = null;
    let proxy = null;
    let tunnel = null;

    let stopping = false;
    let stopPromise = null;
    let startupComplete = false;

    let session;

    async function stopResources() {
        if (stopPromise) {
            return stopPromise;
        }

        stopping = true;

        stopPromise = (async () => {
            const errors = [];

            // Stop the public tunnel first.
            if (tunnel) {
                try {
                    await tunnel.stop();
                    tunnel = null;
                } catch (error) {
                    errors.push(
                        new Error(
                            `Tunnel shutdown failed: ${error.message}`
                        )
                    );
                }
            }

            // Stop accepting requests through the local proxy.
            if (proxy) {
                try {
                    await proxy.stop();
                    proxy = null;
                } catch (error) {
                    errors.push(
                        new Error(
                            `Proxy shutdown failed: ${error.message}`
                        )
                    );
                }
            }

            // Invalidate all authentication sessions.
            if (auth) {
                try {
                    auth.destroy();
                    auth = null;
                } catch (error) {
                    errors.push(
                        new Error(
                            `Authentication cleanup failed: ${error.message}`
                        )
                    );
                }
            }

            // Stop the project's static server, if present.
            if (staticServer) {
                try {
                    await staticServer.stop();
                    staticServer = null;
                } catch (error) {
                    errors.push(
                        new Error(
                            `Static server shutdown failed: ${error.message}`
                        )
                    );
                }
            }

            if (errors.length > 0) {
                throw new AggregateError(
                    errors,
                    "One or more sharing resources could not be stopped."
                );
            }

            releaseSession();

            console.log("[easeDemo] Sharing session stopped.");
        })();

        try {
            await stopPromise;
        } catch (error) {
            // Permit another cleanup attempt.
            stopPromise = null;
            throw error;
        }
    }

    try {
        const password = await resolvePassword(suppliedPassword);

        if (stopping) {
            throw new Error("Session startup was cancelled.");
        }

        auth = createAuth(password);

        proxy = await startProxy(
            host,
            port,
            PROXY_PORT,
            auth
        );

        if (stopping) {
            throw new Error("Session startup was cancelled.");
        }

        tunnel = await startTunnel(
            proxy.port,
            {
                onExit(info) {
                    if (!startupComplete || stopping) return;

                    console.error(
                        "[easeDemo] Public tunnel terminated unexpectedly:",
                        info
                    );

                    void stopResources().catch(error => {
                        console.error(
                            "[easeDemo] Unexpected-exit cleanup failed:",
                            error
                        );
                    });
                }
            }
        );

        if (stopping) {
            throw new Error("Session startup was cancelled.");
        }

        startupComplete = true;

        const startedAt = new Date().toISOString();

        session = {
            url: tunnel.url,
            host,
            port,
            startedAt,

            stop() {
                return stopResources();
            }
        };

        // Clipboard copying is best-effort.
        try {
            const copied = await copyToClipboard(tunnel.url);

            if (copied) {
                console.log(
                    "[easeDemo] Public URL copied to clipboard."
                );
            }
        } catch (error) {
            console.warn(
                "[easeDemo] Could not copy URL:",
                error.message
            );
        }

        return session;
    } catch (error) {
        try {
            await stopResources();
        } catch (cleanupError) {
            console.error(
                "[easeDemo] Startup cleanup failed:",
                cleanupError
            );

            throw new AggregateError(
                [error, cleanupError],
                "Session startup failed and resource cleanup was incomplete."
            );
        }

        throw error;
    }
}

async function startSession(hostOrPort, portOrPassword, password) {
    const args = normalizeArguments(
        hostOrPort,
        portOrPassword,
        password
    );

    reserveSession();

    console.log(
        `[easeDemo] Starting sharing session for port ${args.port}...`
    );

    return startSessionResources(
        args.host,
        args.port,
        args.password
    );
}

async function startViteProjectSession(
    projectFolder,
    password
) {
    if (
        typeof projectFolder !== "string" ||
        projectFolder.trim().length === 0
    ) {
        throw new Error("A valid project folder is required.");
    }

    // Acquire the lock before building.
    reserveSession();

    let staticServer = null;

    try {
        console.log(
            "[easeDemo] Preparing project for sharing..."
        );

        const buildResult = await buildViteProject(projectFolder);

        if (
            !buildResult ||
            typeof buildResult.outputDirectory !== "string"
        ) {
            throw new Error(
                "Project build did not return a valid output directory."
            );
        }

        console.log(
            "[easeDemo] Project build completed."
        );

        staticServer = await startStaticServer(
            buildResult.outputDirectory
        );

        console.log(
            "[easeDemo] Starting project sharing session..."
        );

        return await startSessionResources(
            staticServer.host,
            staticServer.port,
            password,
            staticServer
        );
    } catch (error) {
        if (staticServer) {
            try {
                await staticServer.stop();
                staticServer = null;
            } catch (cleanupError) {
                console.error(
                    "[easeDemo] Static server cleanup failed:",
                    cleanupError
                );

                throw new AggregateError(
                    [error, cleanupError],
                    "Project sharing failed and static server cleanup was incomplete."
                );
            }
        }

        // Release the lock only if no resources remain.
        if (!staticServer) {
            releaseSession();
        }

        throw error;
    }
}

module.exports = {
    startSession,
    startViteProjectSession
};
