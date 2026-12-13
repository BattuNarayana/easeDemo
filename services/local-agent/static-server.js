
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const HOST = "127.0.0.1";
const SHUTDOWN_TIMEOUT = 5000;

const MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".xml": "application/xml; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".avif": "image/avif",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
    ".eot": "application/vnd.ms-fontobject",
    ".pdf": "application/pdf",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".webmanifest": "application/manifest+json",
    ".wasm": "application/wasm",
    ".map": "application/json"
};

function sendError(res, status, message) {
    if (res.destroyed || res.writableEnded) return;

    if (res.headersSent) {
        res.destroy();
        return;
    }

    const body = `${message}\n`;

    res.writeHead(status, {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Length": Buffer.byteLength(body),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"
    });

    res.end(body);
}

function isPathInside(root, target) {
    const relative = path.relative(root, target);

    return (
        relative === "" ||
        (
            relative !== ".." &&
            !relative.startsWith(`..${path.sep}`) &&
            !path.isAbsolute(relative)
        )
    );
}

async function resolveFile(rootDirectory, pathname) {
    let decodedPath;

    try {
        decodedPath = decodeURIComponent(pathname);
    } catch {
        return null;
    }

    if (
        decodedPath.includes("\0") ||
        decodedPath.includes("\\")
    ) {
        return null;
    }

    const normalizedPath = decodedPath.startsWith("/")
        ? decodedPath.slice(1)
        : decodedPath;

    let requestedPath = path.resolve(
        rootDirectory,
        normalizedPath
    );

    if (!isPathInside(rootDirectory, requestedPath)) {
        return null;
    }

    try {
        let realPath = await fs.promises.realpath(requestedPath);

        if (!isPathInside(rootDirectory, realPath)) {
            return null;
        }

        let stats = await fs.promises.stat(realPath);

        if (stats.isDirectory()) {
            requestedPath = path.join(realPath, "index.html");

            realPath = await fs.promises.realpath(requestedPath);

            if (!isPathInside(rootDirectory, realPath)) {
                return null;
            }

            stats = await fs.promises.stat(realPath);
        }

        if (!stats.isFile()) {
            return null;
        }

        return {
            filePath: realPath,
            stats
        };
    } catch {
        return null;
    }
}

function getCacheControl(filePath, rootDirectory) {
    const relativePath = path.relative(
        rootDirectory,
        filePath
    ).split(path.sep).join("/");

    const extension = path.extname(filePath).toLowerCase();

    if (
        relativePath === "index.html" ||
        extension === ".html" ||
        extension === ".htm"
    ) {
        return "no-cache";
    }

    // Vite production assets normally use content hashes
    // in their filenames, e.g. index-D8x7aP2m.js.
    const fileName = path.basename(filePath);

    const hasContentHash =
        /-[A-Za-z0-9_-]{8,}\.[^./]+$/.test(fileName);

    if (
        relativePath.startsWith("assets/") &&
        hasContentHash
    ) {
        return "public, max-age=31536000, immutable";
    }

    return "no-cache";
}

function createETag(stats) {
    const hashInput = `${stats.size}-${stats.mtimeMs}`;

    const hash = crypto
        .createHash("sha1")
        .update(hashInput)
        .digest("base64url");

    return `"${hash}"`;
}

function isNotModified(req, etag, lastModified) {
    const ifNoneMatch = req.headers["if-none-match"];

    if (ifNoneMatch) {
        return ifNoneMatch
            .split(",")
            .some(value => {
                const candidate = value.trim();

                return (
                    candidate === "*" ||
                    candidate === etag ||
                    candidate === `W/${etag}`
                );
            });
    }

    const ifModifiedSince = req.headers["if-modified-since"];

    if (!ifModifiedSince) {
        return false;
    }

    const requestTime = Date.parse(ifModifiedSince);

    if (Number.isNaN(requestTime)) {
        return false;
    }

    const fileTime = Math.floor(
        new Date(lastModified).getTime() / 1000
    ) * 1000;

    return fileTime <= requestTime;
}

async function startStaticServer(directory) {
    if (
        typeof directory !== "string" ||
        directory.trim().length === 0
    ) {
        throw new Error("A valid build directory is required.");
    }

    let rootDirectory;

    try {
        rootDirectory = await fs.promises.realpath(directory);
    } catch {
        throw new Error(
            `Build directory does not exist: ${directory}`
        );
    }

    const rootStats = await fs.promises.stat(rootDirectory);

    if (!rootStats.isDirectory()) {
        throw new Error(
            "The supplied build path is not a directory."
        );
    }

    const indexPath = path.join(rootDirectory, "index.html");

    try {
        const indexStats = await fs.promises.stat(indexPath);

        if (!indexStats.isFile()) {
            throw new Error();
        }
    } catch {
        throw new Error(
            "Build directory does not contain an index.html file."
        );
    }

    const sockets = new Set();

    let stopping = false;
    let stopPromise = null;

    const server = http.createServer(async (req, res) => {
        if (stopping) {
            sendError(
                res,
                503,
                "Static server is shutting down."
            );
            return;
        }

        if (req.method !== "GET" && req.method !== "HEAD") {
            res.writeHead(405, {
                "Allow": "GET, HEAD",
                "Content-Type": "text/plain; charset=utf-8",
                "Cache-Control": "no-store"
            });

            res.end("Method not allowed.\n");
            return;
        }

        let pathname;

        try {
            const requestUrl = new URL(
                req.url,
                "http://localhost"
            );

            pathname = requestUrl.pathname;
        } catch {
            sendError(res, 400, "Invalid request URL.");
            return;
        }

        let resolved = await resolveFile(
            rootDirectory,
            pathname
        );

        // SPA routing fallback.
        if (!resolved) {
            let decodedPath;

            try {
                decodedPath = decodeURIComponent(pathname);
            } catch {
                sendError(res, 400, "Invalid request path.");
                return;
            }

            if (
                decodedPath.includes("\0") ||
                decodedPath.includes("\\")
            ) {
                sendError(res, 400, "Invalid request path.");
                return;
            }

            const finalSegment = path.posix.basename(
                decodedPath
            );

            const hasExtension =
                path.posix.extname(finalSegment).length > 0;

            if (!hasExtension) {
                resolved = await resolveFile(
                    rootDirectory,
                    "/index.html"
                );
            }
        }

        if (!resolved) {
            sendError(res, 404, "File not found.");
            return;
        }

        if (stopping || res.destroyed) {
            if (!res.destroyed) {
                sendError(
                    res,
                    503,
                    "Static server is shutting down."
                );
            }

            return;
        }

        const { filePath, stats } = resolved;

        const extension = path.extname(filePath).toLowerCase();

        const contentType =
            MIME_TYPES[extension] ||
            "application/octet-stream";

        const etag = createETag(stats);

        const lastModified = stats.mtime.toUTCString();

        const headers = {
            "Content-Type": contentType,
            "Content-Length": stats.size,
            "Cache-Control": getCacheControl(
                filePath,
                rootDirectory
            ),
            "ETag": etag,
            "Last-Modified": lastModified,
            "X-Content-Type-Options": "nosniff"
        };

        if (isNotModified(req, etag, lastModified)) {
            res.writeHead(304, {
                "Cache-Control": headers["Cache-Control"],
                "ETag": etag,
                "Last-Modified": lastModified
            });

            res.end();
            return;
        }

        if (req.method === "HEAD") {
            res.writeHead(200, headers);
            res.end();
            return;
        }

        const stream = fs.createReadStream(filePath);

        stream.on("error", error => {
            console.error(
                "[easeDemo] Static file read error:",
                error.message
            );

            if (!res.headersSent && !res.destroyed) {
                sendError(
                    res,
                    500,
                    "Unable to read requested file."
                );
            } else if (!res.destroyed) {
                res.destroy();
            }
        });

        res.on("close", () => {
            if (!res.writableEnded) {
                stream.destroy();
            }
        });

        res.writeHead(200, headers);
        stream.pipe(res);
    });

    server.on("connection", socket => {
        sockets.add(socket);

        socket.once("close", () => {
            sockets.delete(socket);
        });
    });

    server.on("clientError", (error, socket) => {
        if (!socket.destroyed) {
            socket.end(
                "HTTP/1.1 400 Bad Request\r\n" +
                "Connection: close\r\n\r\n"
            );
        }
    });

    await new Promise((resolve, reject) => {
        const onError = error => {
            server.removeListener("listening", onListening);

            reject(
                new Error(
                    `Could not start static server: ${error.message}`
                )
            );
        };

        const onListening = () => {
            server.removeListener("error", onError);
            resolve();
        };

        server.once("error", onError);
        server.once("listening", onListening);

        server.listen(0, HOST);
    });

    const address = server.address();

    if (!address || typeof address === "string") {
        await new Promise(resolve => server.close(resolve));

        throw new Error(
            "Static server failed to obtain a valid port."
        );
    }

    const port = address.port;

    console.log(
        `[easeDemo] Static server running at http://${HOST}:${port}`
    );

    console.log(
        `[easeDemo] Serving build directory: ${rootDirectory}`
    );

    return {
        host: HOST,
        port,

        stop() {
            if (stopPromise) {
                return stopPromise;
            }

            stopping = true;

            stopPromise = new Promise((resolve, reject) => {
                let completed = false;
                let shutdownTimer;

                function finish(error) {
                    if (completed) return;

                    completed = true;

                    if (shutdownTimer) {
                        clearTimeout(shutdownTimer);
                    }

                    if (error) {
                        reject(error);
                    } else {
                        resolve();
                    }
                }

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
                    if (error.code === "ERR_SERVER_NOT_RUNNING") {
                        finish();
                    } else {
                        finish(error);
                    }
                }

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

                    if (!completed) {
                        finish(
                            new Error(
                                "Static server shutdown timed out."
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
    };
}

module.exports = {
    startStaticServer
};
