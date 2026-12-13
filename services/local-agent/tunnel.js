
const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");

const STARTUP_TIMEOUT = 45000;
const SHUTDOWN_TIMEOUT = 10000;
const MAX_OUTPUT_LENGTH = 10000;

let activeTunnel = null;

function isPackagedElectron() {
    try {
        const { app } = require("electron");
        return Boolean(app?.isPackaged);
    } catch {
        return false;
    }
}

function getCloudflaredPath() {
    if (process.env.CLOUDFLARED_PATH) {
        const customPath = path.resolve(
            process.env.CLOUDFLARED_PATH
        );

        if (!fs.existsSync(customPath)) {
            throw new Error(
                `Cloudflared executable not found: ${customPath}`
            );
        }

        return customPath;
    }

    if (isPackagedElectron()) {
        const packagedPath = path.join(
            process.resourcesPath,
            "cloudflared",
            "cloudflared.exe"
        );

        if (!fs.existsSync(packagedPath)) {
            throw new Error(
                `Cloudflared executable missing from packaged application: ${packagedPath}`
            );
        }

        return packagedPath;
    }

    const candidates = [
        path.join(
            process.cwd(),
            "resources",
            "cloudflared.exe"
        ),

        path.resolve(
            __dirname,
            "../../apps/desktop/resources/cloudflared.exe"
        ),

        path.join(
            process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)",
            "cloudflared",
            "cloudflared.exe"
        )
    ];

    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            return candidate;
        }
    }

    throw new Error(
        "Cloudflared executable not found. Install cloudflared or place cloudflared.exe in the desktop resources directory."
    );
}

function startTunnel(port, options = {}) {
    if (
        !Number.isInteger(port) ||
        port < 1 ||
        port > 65535
    ) {
        return Promise.reject(
            new Error("Invalid tunnel target port.")
        );
    }

    if (
        options === null ||
        typeof options !== "object"
    ) {
        return Promise.reject(
            new Error("Invalid tunnel options.")
        );
    }

    if (
        options.onExit !== undefined &&
        typeof options.onExit !== "function"
    ) {
        return Promise.reject(
            new Error("onExit must be a function.")
        );
    }

    if (activeTunnel) {
        return Promise.reject(
            new Error(
                "A Cloudflare tunnel is already running or shutting down."
            )
        );
    }

    let executable;

    try {
        executable = getCloudflaredPath();
    } catch (error) {
        return Promise.reject(error);
    }

    return new Promise((resolve, reject) => {
        let settled = false;
        let startupTimer = null;
        let output = "";
        let tunnelUrl = null;
        let closeInfo = null;
        let stopPromise = null;
        let startupFailure = null;

        const tunnelState = {
            child: null,
            stopping: false,
            closed: false,
            closePromise: null,
            resolveClose: null
        };

        const child = spawn(
            executable,
            [
                "tunnel",
                "--no-autoupdate",
                "--url",
                `http://127.0.0.1:${port}`
            ],
            {
                windowsHide: true,
                stdio: ["ignore", "pipe", "pipe"]
            }
        );

        tunnelState.child = child;

        tunnelState.closePromise = new Promise(resolveClose => {
            tunnelState.resolveClose = resolveClose;
        });

        activeTunnel = tunnelState;

        function clearStartupTimer() {
            if (startupTimer) {
                clearTimeout(startupTimer);
                startupTimer = null;
            }
        }

        function finishStartup(error, result) {
            if (settled) return;

            settled = true;
            clearStartupTimer();

            if (error) {
                reject(error);
            } else {
                resolve(result);
            }
        }

        function appendOutput(chunk) {
            output += chunk.toString();

            if (output.length > MAX_OUTPUT_LENGTH) {
                output = output.slice(-MAX_OUTPUT_LENGTH);
            }

            if (tunnelUrl) return;

            const match = output.match(
                /https:\/\/[a-zA-Z0-9-]+\.trycloudflare\.com/
            );

            if (!match) return;

            tunnelUrl = match[0];

            console.log(
                `[easeDemo] Cloudflare tunnel established: ${tunnelUrl}`
            );

            finishStartup(null, {
                url: tunnelUrl,

                stop() {
                    return stopTunnel();
                },

                child
            });
        }

        function reportUnexpectedExit(info) {
            if (typeof options.onExit !== "function") {
                return;
            }

            try {
                options.onExit(info);
            } catch (error) {
                console.error(
                    "[easeDemo] Tunnel exit callback error:",
                    error.message
                );
            }
        }

        // Wait for the actual child-process close event.
        child.once("close", (code, signal) => {
            closeInfo = {
                code,
                signal,
                url: tunnelUrl
            };

            tunnelState.closed = true;

            if (activeTunnel === tunnelState) {
                activeTunnel = null;
            }

            tunnelState.resolveClose(closeInfo);

            clearStartupTimer();

            if (!settled) {
                const reason = startupFailure ||
                    new Error(
                        `Cloudflared exited before establishing a tunnel. Exit code: ${code ?? "unknown"}`
                    );

                finishStartup(reason);
                return;
            }

            if (!tunnelState.stopping && tunnelUrl) {
                console.error(
                    `[easeDemo] Cloudflared exited unexpectedly. Code: ${code}, signal: ${signal}`
                );

                reportUnexpectedExit(closeInfo);
            } else {
                console.log(
                    "[easeDemo] Cloudflared process closed."
                );
            }
        });

        child.once("error", error => {
            console.error(
                "[easeDemo] Cloudflared process error:",
                error.message
            );

            if (!settled) {
                startupFailure = new Error(
                    `Failed to start Cloudflared: ${error.message}`
                );

                finishStartup(startupFailure);
            }
        });

        child.stdout.on("data", appendOutput);
        child.stderr.on("data", appendOutput);

        // If Cloudflared does not establish a tunnel in time,
        // terminate it and wait for the process to close.
        startupTimer = setTimeout(async () => {
            if (settled) return;

            startupFailure = new Error(
                `Cloudflare tunnel startup timed out after ${STARTUP_TIMEOUT / 1000} seconds. Check your internet connection and Cloudflare connectivity.`
            );

            finishStartup(startupFailure);

            try {
                await stopTunnel();
            } catch (error) {
                console.error(
                    "[easeDemo] Startup cleanup failed:",
                    error.message
                );
            }
        }, STARTUP_TIMEOUT);

        if (typeof startupTimer.unref === "function") {
            startupTimer.unref();
        }

        console.log(
            `[easeDemo] Starting Cloudflare tunnel for port ${port}...`
        );
    });
}

function stopTunnel() {
    if (!activeTunnel) {
        return Promise.resolve();
    }

    const tunnelState = activeTunnel;

    if (tunnelState.stopPromise) {
        return tunnelState.stopPromise;
    }

    tunnelState.stopping = true;

    tunnelState.stopPromise = (async () => {
        if (tunnelState.closed) {
            return;
        }

        const child = tunnelState.child;

        if (!child || !child.pid) {
            if (tunnelState.closed) return;

            throw new Error(
                "Cloudflared process is unavailable for shutdown."
            );
        }

        if (child.exitCode !== null || child.signalCode !== null) {
            // The process has exited; wait for the close event.
        } else {
            try {
                const killed = child.kill();

                if (!killed && !tunnelState.closed) {
                    throw new Error(
                        "Could not terminate the Cloudflared process."
                    );
                }
            } catch (error) {
                if (!tunnelState.closed) {
                    throw new Error(
                        `Could not stop Cloudflared: ${error.message}`
                    );
                }
            }
        }

        if (tunnelState.closed) {
            return;
        }

        let shutdownTimer;

        try {
            await Promise.race([
                tunnelState.closePromise,

                new Promise((_, rejectTimeout) => {
                    shutdownTimer = setTimeout(() => {
                        rejectTimeout(
                            new Error(
                                `Cloudflared did not exit within ${SHUTDOWN_TIMEOUT / 1000} seconds.`
                            )
                        );
                    }, SHUTDOWN_TIMEOUT);

                    if (
                        typeof shutdownTimer.unref === "function"
                    ) {
                        shutdownTimer.unref();
                    }
                })
            ]);
        } finally {
            if (shutdownTimer) {
                clearTimeout(shutdownTimer);
            }
        }

        console.log(
            "[easeDemo] Cloudflare tunnel stopped."
        );
    })();

    return tunnelState.stopPromise;
}

module.exports = {
    startTunnel,
    stopTunnel,
    getCloudflaredPath
};
