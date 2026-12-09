
const { spawn } = require("child_process");
const { startProxy } = require("./proxy");
const { startTunnel } = require("./tunnel");
const { createAuth } = require("./auth");

const PROXY_PORT = 8787;

let sessionActive = false;

function copyToClipboard(text) {
    return new Promise((resolve, reject) => {
        const clipboard = spawn("clip");

        let errorOutput = "";

        clipboard.stderr.on("data", (data) => {
            errorOutput += data.toString();
        });

        clipboard.on("error", reject);

        clipboard.on("close", (code) => {
            if (code === 0) {
                resolve();
            } else {
                reject(new Error(errorOutput || "Clipboard copy failed."));
            }
        });

        clipboard.stdin.end(text);
    });
}

function promptHidden(label) {
    return new Promise((resolve, reject) => {
        const stdin = process.stdin;

        if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
            return reject(
                new Error("Password input requires an interactive terminal.")
            );
        }

        let password = "";

        process.stdout.write(label);
        stdin.setRawMode(true);
        stdin.resume();

        function cleanup() {
            stdin.removeListener("keypress", onKeypress);
            stdin.setRawMode(false);
            process.stdout.write("\n");
        }

        function onKeypress(character, key) {
            if (key && key.ctrl && key.name === "c") {
                cleanup();
                reject(new Error("Password input cancelled."));
                return;
            }

            if (key && key.name === "return") {
                cleanup();
                resolve(password);
                return;
            }

            if (key && key.name === "backspace") {
                if (password.length > 0) {
                    password = password.slice(0, -1);
                    process.stdout.write("\b \b");
                }
                return;
            }

            if (
                character &&
                !(key && (key.ctrl || key.meta)) &&
                character.length === 1
            ) {
                password += character;
                process.stdout.write("*");
            }
        }

        require("readline").emitKeypressEvents(stdin);
        stdin.on("keypress", onKeypress);
    });
}

async function getSharingPassword() {
    while (true) {
        const password = await promptHidden(
            "Set sharing password (minimum 8 characters): "
        );

        if (password.length < 8) {
            console.log("Password must contain at least 8 characters.\n");
            continue;
        }

        const confirmation = await promptHidden(
            "Confirm sharing password: "
        );

        if (password !== confirmation) {
            console.log("Passwords do not match. Try again.\n");
            continue;
        }

        return password;
    }
}

async function startSession(
    applicationHostOrPort,
    applicationPortOrPassword,
    suppliedPassword
) {
    const isLegacyCall = typeof applicationHostOrPort === "number";

    const applicationHost = isLegacyCall
        ? null
        : applicationHostOrPort;

    const applicationPort = isLegacyCall
        ? applicationHostOrPort
        : applicationPortOrPassword;

    const passwordInput = isLegacyCall
        ? applicationPortOrPassword
        : suppliedPassword;

    if (sessionActive) {
        throw new Error("A sharing session is already active.");
    }

    sessionActive = true;

    let proxy;
    let tunnel;
    let stopped = false;

    try {
        if (
            applicationHost !== null &&
            applicationHost !== "127.0.0.1" &&
            applicationHost !== "::1"
        ) {
            throw new Error("Invalid application host.");
        }

        if (
            !Number.isInteger(applicationPort) ||
            applicationPort < 1 ||
            applicationPort > 65535 ||
            applicationPort === PROXY_PORT
        ) {
            throw new Error("Invalid application port.");
        }

        console.log("\nStarting easeDemo sharing session...\n");

        const password =
            passwordInput === undefined
                ? await getSharingPassword()
                : passwordInput;

        if (
            typeof password !== "string" ||
            password.length < 8 ||
            password.length > 1024
        ) {
            throw new Error("Password must contain at least 8 characters.");
        }

        const auth = createAuth(password);

        proxy = await startProxy(
            applicationHost,
            applicationPort,
            PROXY_PORT,
            auth
        );

        tunnel = await startTunnel(proxy.port);

        try {
            await copyToClipboard(tunnel.url);
            console.log("Public URL copied to clipboard!");
        } catch (error) {
            console.log("Could not copy URL automatically:", error.message);
        }

        const startedAt = new Date().toISOString();

        console.log("\neaseDemo sharing is live!");
        console.log(`Application: ${proxy.targetHost}:${applicationPort}`);
        console.log(`Public URL: ${tunnel.url}`);
        console.log("Password: Set by you (not displayed)\n");

        return {
            url: tunnel.url,
            host: proxy.targetHost,
            port: applicationPort,
            startedAt,

            async stop() {
                if (stopped) return;
                stopped = true;

                console.log("Stopping easeDemo sharing session...");

                let shutdownError;

                if (tunnel) {
                    try {
                        await tunnel.stop();
                    } catch (error) {
                        shutdownError = error;
                    } finally {
                        tunnel = null;
                    }
                }

                if (proxy) {
                    try {
                        await proxy.stop();
                    } catch (error) {
                        shutdownError = shutdownError || error;
                    } finally {
                        proxy = null;
                    }
                }

                sessionActive = false;

                if (shutdownError) {
                    throw shutdownError;
                }

                console.log("easeDemo session stopped.");
            }
        };
    } catch (error) {
        console.error("Session startup failed:", error.message);

        try {
            if (tunnel) await tunnel.stop();
        } catch (cleanupError) {
            console.error("Tunnel cleanup failed:", cleanupError.message);
        }

        try {
            if (proxy) await proxy.stop();
        } catch (cleanupError) {
            console.error("Proxy cleanup failed:", cleanupError.message);
        }

        sessionActive = false;
        throw error;
    }
}

if (require.main === module) {
    const applicationPort = Number(process.argv[2] || 5173);

    let session;
    let stopping = false;

    startSession(applicationPort)
        .then((result) => {
            session = result;

            process.once("SIGINT", async () => {
                if (stopping) return;
                stopping = true;

                try {
                    await session.stop();
                    process.exitCode = 0;
                } catch (error) {
                    console.error("Shutdown failed:", error.message);
                    process.exitCode = 1;
                }
            });
        })
        .catch(() => {
            process.exitCode = 1;
        });
}

module.exports = { startSession };
