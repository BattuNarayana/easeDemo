
const { execFileSync } = require("child_process");
const path = require("path");

const EXCLUDED_PORTS = new Set([8787, 5174]);
const PROBE_TIMEOUT_MS = 2500;

// Convert a netstat listening address into a host we can probe locally.
function getProbeHost(address) {
    if (address === "0.0.0.0") return "127.0.0.1";
    if (address === "[::]" || address === "::") return "::1";

    if (address.startsWith("[") && address.endsWith("]")) {
        return address.slice(1, -1);
    }

    return address;
}

// Get listening TCP endpoints on Windows.
// Keep IPv4 and IPv6 endpoints separate, even when their ports match.
function getListeningPorts() {
    const output = execFileSync(
        "netstat",
        ["-ano", "-p", "tcp"],
        { encoding: "utf8" }
    );

    const endpoints = [];

    for (const line of output.split(/\r?\n/)) {
        const parts = line.trim().split(/\s+/);

        if (parts.length < 5 || parts[3] !== "LISTENING") {
            continue;
        }

        const localAddress = parts[1];
        const pid = Number(parts[4]);

        const match = localAddress.match(/^(.*):(\d+)$/);

        if (!match) continue;

        const address = match[1];
        const port = Number(match[2]);

        if (
            !Number.isInteger(port) ||
            !Number.isInteger(pid) ||
            EXCLUDED_PORTS.has(port) ||
            pid === 4
        ) {
            continue;
        }

        const host = getProbeHost(address);

        endpoints.push({
            port,
            pid,
            host,
            address
        });
    }

    // Remove only genuinely duplicate endpoints.
    // Do NOT merge IPv4 and IPv6 listeners.
    return [
        ...new Map(
            endpoints.map(item => [
                `${item.host}:${item.port}:${item.pid}`,
                item
            ])
        ).values()
    ];
}

// Retrieve process information in one PowerShell query.
function getProcesses() {
    const command = `
        Get-CimInstance Win32_Process |
        Select-Object ProcessId, Name, CommandLine |
        ConvertTo-Json -Compress
    `;

    const output = execFileSync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", command],
        {
            encoding: "utf8",
            maxBuffer: 10 * 1024 * 1024
        }
    ).trim();

    if (!output) return new Map();

    const data = JSON.parse(output);
    const processes = Array.isArray(data) ? data : [data];

    return new Map(
        processes.map(process => [
            Number(process.ProcessId),
            {
                name: process.Name,
                commandLine: process.CommandLine || ""
            }
        ])
    );
}

// Extract project name from the process command line.
function getProjectName(commandLine) {
    const match = commandLine.match(
        /([a-z]:\\.*?)(?:\\node_modules\\)/i
    );

    if (!match) return null;

    return path.basename(match[1]);
}

// Identify likely frontend framework.
function detectFramework(commandLine, html) {
    const combined = `${commandLine} ${html}`.toLowerCase();

    if (
        combined.includes("next dev") ||
        combined.includes(".next/") ||
        combined.includes("__next")
    ) {
        return "Next.js";
    }

    if (
        combined.includes("vite") ||
        combined.includes("/@vite/client")
    ) {
        return "Vite";
    }

    if (
        combined.includes("react-scripts") ||
        combined.includes("webpack-dev-server")
    ) {
        return "Create React App / Webpack";
    }

    if (
        combined.includes("nuxt") ||
        combined.includes("__nuxt")
    ) {
        return "Nuxt";
    }

    if (
        combined.includes("angular") ||
        combined.includes("ng-version")
    ) {
        return "Angular";
    }

    if (
        combined.includes("vue") ||
        combined.includes("data-v-app")
    ) {
        return "Vue";
    }

    return "Unknown";
}

// Build a valid URL for IPv4 or IPv6.
function buildUrl(host, port) {
    const formattedHost = host.includes(":")
        ? `[${host}]`
        : host;

    return `http://${formattedHost}:${port}`;
}

// Check whether a specific endpoint serves an HTML application.
async function checkHttp(host, port) {
    const url = buildUrl(host, port);

    try {
        const response = await fetch(url, {
            signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
            headers: {
                Accept: "text/html"
            }
        });

        const contentType =
            response.headers.get("content-type") || "";

        if (!response.ok || !contentType.includes("text/html")) {
            return null;
        }

        const html = await response.text();

        if (!/<html[\s>]/i.test(html)) {
            return null;
        }

        const titleMatch = html.match(
            /<title[^>]*>(.*?)<\/title>/i
        );

        return {
            title: titleMatch?.[1]?.trim() || "Untitled Application",
            status: response.status,
            html
        };

    } catch {
        return null;
    }
}

// Main detection function.
async function detectApplications() {
    const endpoints = getListeningPorts();
    const processes = getProcesses();

    const results = await Promise.all(
        endpoints.map(async ({ port, pid, host, address }) => {
            const process = processes.get(pid);

            if (!process) return null;

            const result = await checkHttp(host, port);

            if (!result) return null;

            const projectName = getProjectName(
                process.commandLine
            );

            return {
                name: projectName || result.title,
                title: result.title,
                port,
                pid,
                host,
                address,
                process: process.name,
                framework: detectFramework(
                    process.commandLine,
                    result.html
                ),
                status: result.status,
                url: buildUrl(host, port)
            };
        })
    );

    return results
        .filter(Boolean)
        .sort((a, b) => {
            if (a.port !== b.port) return a.port - b.port;
            return a.host.localeCompare(b.host);
        });
}

// Allow other modules to call detection.
module.exports = {
    detectApplications
};

// Run directly from terminal for testing.
if (require.main === module) {
    console.log("\n========== easeDemo ==========");
    console.log("Scanning for running applications...\n");

    detectApplications()
        .then(applications => {
            if (applications.length === 0) {
                console.log("No web applications detected.");
                return;
            }

            applications.forEach((app, index) => {
                console.log(`${index + 1}. ${app.name}`);
                console.log(`   Title:     ${app.title}`);
                console.log(`   URL:       ${app.url}`);
                console.log(`   Port:      ${app.port}`);
                console.log(`   Host:      ${app.host}`);
                console.log(`   PID:       ${app.pid}`);
                console.log(`   Process:   ${app.process}`);
                console.log(`   Framework: ${app.framework}`);
                console.log(`   Status:    ${app.status}\n`);
            });

            console.log(
                `Total applications detected: ${applications.length}`
            );
        })
        .catch(error => {
            console.error(
                "Application detection failed:",
                error.message
            );
            process.exitCode = 1;
        });
}
