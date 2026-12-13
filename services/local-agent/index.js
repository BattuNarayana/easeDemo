
const { execFileSync } = require("child_process");
const path = require("path");

const EXCLUDED_PORTS = new Set([8787]);

const PROBE_TIMEOUT_MS = 2500;
const MAX_HTML_BYTES = 1024 * 1024;
const MAX_CONCURRENT_PROBES = 10;
const PROCESS_MAX_BUFFER = 20 * 1024 * 1024;

// --------------------------------------------------
// NETWORK ENDPOINT DISCOVERY
// --------------------------------------------------

function getProbeHost(address) {
    if (address === "0.0.0.0") return "127.0.0.1";

    if (address === "[::]" || address === "::") {
        return "::1";
    }

    if (address.startsWith("[") && address.endsWith("]")) {
        return address.slice(1, -1);
    }

    return address;
}

function getListeningPorts() {
    const output = execFileSync(
        "netstat",
        ["-ano", "-p", "tcp"],
        {
            encoding: "utf8",
            maxBuffer: PROCESS_MAX_BUFFER,
            windowsHide: true
        }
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
            port < 1 ||
            port > 65535 ||
            !Number.isInteger(pid) ||
            pid <= 0 ||
            EXCLUDED_PORTS.has(port) ||
            pid === 4
        ) {
            continue;
        }

        endpoints.push({
            port,
            pid,
            host: getProbeHost(address),
            address
        });
    }

    return [
        ...new Map(
            endpoints.map(endpoint => [
                `${endpoint.host}:${endpoint.port}:${endpoint.pid}`,
                endpoint
            ])
        ).values()
    ];
}

// --------------------------------------------------
// PROCESS INFORMATION
// --------------------------------------------------

function getProcesses() {
    const command = `
        $ErrorActionPreference = 'Stop'

        Get-CimInstance Win32_Process |
        Select-Object ProcessId, Name, CommandLine |
        ConvertTo-Json -Compress
    `;

    const output = execFileSync(
        "powershell.exe",
        [
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            command
        ],
        {
            encoding: "utf8",
            maxBuffer: PROCESS_MAX_BUFFER,
            windowsHide: true,
            timeout: 15000
        }
    ).trim();

    if (!output) {
        return new Map();
    }

    const data = JSON.parse(output);
    const processes = Array.isArray(data) ? data : [data];

    return new Map(
        processes.map(process => [
            Number(process.ProcessId),
            {
                name: process.Name || "Unknown",
                commandLine: process.CommandLine || ""
            }
        ])
    );
}

function getProjectName(commandLine) {
    const match = commandLine.match(
        /([a-z]:\\.*?)(?:\\node_modules\\)/i
    );

    if (!match) return null;

    return path.basename(match[1].replace(/[\\]+$/, ""));
}

// Avoid detecting easeDemo's own development renderer as a user project.
// Port 5174 is NOT globally excluded.
function isEaseDemoDevServer(endpoint, processInfo) {
    if (endpoint.port !== 5174) {
        return false;
    }

    const commandLine = processInfo.commandLine.toLowerCase();
    const processName = processInfo.name.toLowerCase();

    return (
        processName === "node.exe" &&
        commandLine.includes("apps\\desktop") &&
        commandLine.includes("vite")
    );
}

// --------------------------------------------------
// FRAMEWORK DETECTION
// --------------------------------------------------

function detectFramework(commandLine, html) {
    const command = commandLine.toLowerCase();
    const markup = html.toLowerCase();

    if (
        command.includes("next dev") ||
        command.includes("next-server") ||
        markup.includes("__next")
    ) {
        return "Next.js";
    }

    if (
        command.includes("vite") ||
        markup.includes("/@vite/client")
    ) {
        return "Vite";
    }

    if (
        command.includes("react-scripts") ||
        command.includes("webpack-dev-server")
    ) {
        return "Create React App / Webpack";
    }

    if (
        command.includes("nuxt") ||
        markup.includes("__nuxt")
    ) {
        return "Nuxt";
    }

    if (
        command.includes("angular") ||
        markup.includes("ng-version")
    ) {
        return "Angular";
    }

    if (
        command.includes("vue") ||
        markup.includes("data-v-app")
    ) {
        return "Vue";
    }

    return "Unknown";
}

// --------------------------------------------------
// URL HANDLING
// --------------------------------------------------

function buildUrl(host, port) {
    let formattedHost = host;

    if (host.includes(":")) {
        // URL requires IPv6 addresses to be enclosed in brackets.
        // Encode zone identifiers if present.
        formattedHost = host.replace(/%/g, "%25");
        formattedHost = `[${formattedHost}]`;
    }

    return `http://${formattedHost}:${port}`;
}

// --------------------------------------------------
// BOUNDED HTTP RESPONSE READING
// --------------------------------------------------

async function readLimitedResponse(response) {
    if (!response.body) {
        return null;
    }

    const reader = response.body.getReader();
    const chunks = [];

    let totalBytes = 0;

    try {
        while (true) {
            const { done, value } = await reader.read();

            if (done) break;

            totalBytes += value.byteLength;

            if (totalBytes > MAX_HTML_BYTES) {
                await reader.cancel();
                return null;
            }

            chunks.push(value);
        }

        const combined = new Uint8Array(totalBytes);

        let offset = 0;

        for (const chunk of chunks) {
            combined.set(chunk, offset);
            offset += chunk.byteLength;
        }

        return new TextDecoder().decode(combined);
    } catch {
        try {
            await reader.cancel();
        } catch {
            // The response may already be closed.
        }

        return null;
    } finally {
        reader.releaseLock();
    }
}

// --------------------------------------------------
// HTTP APPLICATION PROBE
// --------------------------------------------------

async function checkHttp(host, port) {
    const url = buildUrl(host, port);
    const controller = new AbortController();

    const timeout = setTimeout(() => {
        controller.abort();
    }, PROBE_TIMEOUT_MS);

    try {
        const response = await fetch(url, {
            signal: controller.signal,
            redirect: "manual",
            headers: {
                Accept: "text/html"
            }
        });

        const contentType =
            response.headers.get("content-type") || "";

        if (
            !response.ok ||
            response.status >= 300 ||
            !contentType.toLowerCase().includes("text/html")
        ) {
            await response.body?.cancel();
            return null;
        }

        const html = await readLimitedResponse(response);

        if (!html || !/<html[\s>]/i.test(html)) {
            return null;
        }

        const titleMatch = html.match(
            /<title[^>]*>([\s\S]*?)<\/title>/i
        );

        return {
            title: titleMatch?.[1]?.replace(/\s+/g, " ").trim()
                || "Untitled Application",
            status: response.status,
            html
        };
    } catch {
        return null;
    } finally {
        clearTimeout(timeout);
    }
}

// --------------------------------------------------
// CONCURRENCY CONTROL
// --------------------------------------------------

async function mapWithConcurrency(items, limit, mapper) {
    const results = new Array(items.length);
    let nextIndex = 0;

    async function worker() {
        while (true) {
            const index = nextIndex++;

            if (index >= items.length) {
                return;
            }

            try {
                results[index] = await mapper(items[index]);
            } catch {
                results[index] = null;
            }
        }
    }

    const workerCount = Math.min(limit, items.length);

    await Promise.all(
        Array.from({ length: workerCount }, () => worker())
    );

    return results;
}

// --------------------------------------------------
// MAIN DETECTION FUNCTION
// --------------------------------------------------

async function detectApplications() {
    const endpoints = getListeningPorts();
    const processes = getProcesses();

    const results = await mapWithConcurrency(
        endpoints,
        MAX_CONCURRENT_PROBES,
        async ({ port, pid, host, address }) => {
            const processInfo = processes.get(pid);

            if (!processInfo) {
                return null;
            }

            if (
                isEaseDemoDevServer(
                    { port, pid, host, address },
                    processInfo
                )
            ) {
                return null;
            }

            const result = await checkHttp(host, port);

            if (!result) {
                return null;
            }

            const projectName = getProjectName(
                processInfo.commandLine
            );

            return {
                name: projectName || result.title,
                title: result.title,
                port,
                pid,
                host,
                address,
                process: processInfo.name,
                framework: detectFramework(
                    processInfo.commandLine,
                    result.html
                ),
                status: result.status,
                url: buildUrl(host, port)
            };
        }
    );

    return results
        .filter(Boolean)
        .sort((a, b) => {
            if (a.port !== b.port) {
                return a.port - b.port;
            }

            return a.host.localeCompare(b.host);
        });
}

// --------------------------------------------------
// EXPORTS
// --------------------------------------------------

module.exports = {
    detectApplications
};

// --------------------------------------------------
// DIRECT TERMINAL TEST
// --------------------------------------------------

if (require.main === module) {
    console.log("\n========== easeDemo ==========");
    console.log("Scanning for running applications...\n");

    detectApplications()
        .then(applications => {
            if (applications.length === 0) {
                console.log("No web applications detected.");
                return;
            }

            applications.forEach((application, index) => {
                console.log(`${index + 1}. ${application.name}`);
                console.log(`   Title:     ${application.title}`);
                console.log(`   URL:       ${application.url}`);
                console.log(`   Port:      ${application.port}`);
                console.log(`   Host:      ${application.host}`);
                console.log(`   PID:       ${application.pid}`);
                console.log(`   Process:   ${application.process}`);
                console.log(`   Framework: ${application.framework}`);
                console.log(`   Status:    ${application.status}\n`);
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
