
const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");

// Electron is available when this module runs inside the desktop app.
// Standalone Node.js usage remains supported.
let electronApp = null;

try {
    electronApp = require("electron").app || null;
} catch {
    electronApp = null;
}

function getCloudflaredPath() {
    // Explicit override, useful for testing and custom installations.
    if (process.env.CLOUDFLARED_PATH) {
        return process.env.CLOUDFLARED_PATH;
    }

    // Packaged Windows application.
    if (electronApp?.isPackaged) {
        return path.join(
            process.resourcesPath,
            "cloudflared",
            "cloudflared.exe"
        );
    }

    // Development: apps/desktop/resources/cloudflared.exe
    const candidates = [
        path.resolve(
            process.cwd(),
            "resources",
            "cloudflared.exe"
        ),
        path.resolve(
            __dirname,
            "../../apps/desktop/resources/cloudflared.exe"
        ),
        "C:\\Program Files (x86)\\cloudflared\\cloudflared.exe"
    ];

    return candidates.find(candidate => fs.existsSync(candidate))
        || candidates[0];
}

let activeTunnel = null;

function startTunnel(port) {
    return new Promise((resolve, reject) => {
        if (activeTunnel) {
            return reject(
                new Error("A tunnel is already running.")
            );
        }

        if (!Number.isInteger(port) || port < 1 || port > 65535) {
            return reject(new Error("Invalid application port."));
        }

        const cloudflaredPath = getCloudflaredPath();

        if (!fs.existsSync(cloudflaredPath)) {
            return reject(
                new Error(
                    `Cloudflared executable not found: ${cloudflaredPath}`
                )
            );
        }

        console.log(`\nStarting tunnel for port ${port}...`);
        console.log(`Using Cloudflared: ${cloudflaredPath}`);

        const tunnel = spawn(
            cloudflaredPath,
            ["tunnel", "--url", `http://127.0.0.1:${port}`],
            {
                windowsHide: true,
                stdio: ["ignore", "pipe", "pipe"]
            }
        );

        activeTunnel = tunnel;

        let output = "";
        let settled = false;

        const timeout = setTimeout(() => {
            if (settled) return;

            settled = true;
            tunnel.kill();

            if (activeTunnel === tunnel) {
                activeTunnel = null;
            }

            reject(
                new Error("Tunnel startup timed out after 45 seconds.")
            );
        }, 45000);

        function handleOutput(data) {
            const chunk = data.toString();

            process.stdout.write(chunk);
            output += chunk;

            const match = output.match(
                /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i
            );

            if (match && !settled) {
                settled = true;
                clearTimeout(timeout);

                const url = match[0];

                console.log("\n easeDemo tunnel is ready!");
                console.log(` Public URL: ${url}\n`);

                resolve({
                    url,
                    stop: stopTunnel
                });
            }

            if (output.length > 10000) {
                output = output.slice(-5000);
            }
        }

        tunnel.stdout.on("data", handleOutput);
        tunnel.stderr.on("data", handleOutput);

        tunnel.on("error", (error) => {
            clearTimeout(timeout);

            if (activeTunnel === tunnel) {
                activeTunnel = null;
            }

            if (!settled) {
                settled = true;
                reject(error);
            }
        });

        tunnel.on("close", (code) => {
            if (activeTunnel === tunnel) {
                activeTunnel = null;
            }

            clearTimeout(timeout);

            if (!settled) {
                settled = true;
                reject(
                    new Error(
                        `Cloudflare exited before creating a tunnel. Exit code: ${code}`
                    )
                );
            } else {
                console.log("\nCloudflare tunnel stopped.");
            }
        });
    });
}

function stopTunnel() {
    if (!activeTunnel) {
        console.log("No active tunnel.");
        return;
    }

    console.log("\nStopping Cloudflare tunnel...");

    activeTunnel.kill();
    activeTunnel = null;
}

module.exports = {
    startTunnel,
    stopTunnel
};

// Allow standalone testing: node tunnel.js 5173
if (require.main === module) {
    const port = Number(process.argv[2] || 5173);

    startTunnel(port)
        .then(({ url }) => {
            console.log("Share this URL:", url);
            console.log("Press Ctrl + C to stop sharing.");

            process.on("SIGINT", () => {
                stopTunnel();
                process.exit(0);
            });
        })
        .catch((error) => {
            console.error("\nTunnel startup failed:", error.message);
            process.exitCode = 1;
        });
}
