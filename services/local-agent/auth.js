
const crypto = require("crypto");
const net = require("net");

const COOKIE_NAME = "__Host-easedemo_session";

const SESSION_DURATION = 8 * 60 * 60 * 1000;

const ATTEMPT_RECORD_TTL = 10 * 60 * 1000;
const MAX_ATTEMPT_RECORDS = 10000;
const MAX_REQUEST_BODY_BYTES = 4096;
const MAX_PASSWORD_BYTES = 1024;

const MAX_CONCURRENT_HASH_JOBS = 5;
const MAX_ACTIVE_SESSIONS = 10000;

const CLEANUP_INTERVAL_MS = 60 * 1000;

const HASH_QUEUE_RETRY_MESSAGE =
    "Authentication server is busy. Please try again.";

const ATTEMPT_STORE_FULL_MESSAGE =
    "Authentication is temporarily unavailable. Please try again later.";

function createAuth(password) {
    if (
        typeof password !== "string" ||
        Buffer.byteLength(password, "utf8") < 8 ||
        Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES
    ) {
        throw new Error(
            "Share password must contain between 8 and 1024 bytes."
        );
    }

    const salt = crypto.randomBytes(16);
    const passwordHash = crypto.scryptSync(password, salt, 64);

    const sessions = new Map();
    const attempts = new Map();

    let activeHashJobs = 0;
    let destroyed = false;

    // Escape HTML before inserting dynamic text into a page.
    function escapeHtml(value) {
        return String(value).replace(/[&<>"']/g, char => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        })[char]);
    }

    // Remove expired authentication sessions and attempt records.
    function cleanup() {
        if (destroyed) return;

        const now = Date.now();

        for (const [token, expiry] of sessions) {
            if (now >= expiry) {
                sessions.delete(token);
            }
        }

        for (const [client, record] of attempts) {
            const inactive =
                now - record.lastAttemptAt > ATTEMPT_RECORD_TTL;

            const lockoutExpired =
                now >= record.blockedUntil;

            if (inactive && lockoutExpired) {
                attempts.delete(client);
            }
        }
    }

    const cleanupTimer = setInterval(
        cleanup,
        CLEANUP_INTERVAL_MS
    );

    if (typeof cleanupTimer.unref === "function") {
        cleanupTimer.unref();
    }

    // Identify clients using the actual TCP connection.
    // Do not blindly trust forwarded IP headers.
    function getClientKey(req) {
        const remoteAddress = req.socket?.remoteAddress;

        if (
            typeof remoteAddress === "string" &&
            net.isIP(remoteAddress)
        ) {
            return remoteAddress;
        }

        return "unknown";
    }

    // Retrieve or create a bounded attempt record.
    function getAttemptRecord(client) {
        cleanup();

        const existingRecord = attempts.get(client);

        if (existingRecord) {
            existingRecord.lastAttemptAt = Date.now();

            // Move the record to the newest position.
            attempts.delete(client);
            attempts.set(client, existingRecord);

            return existingRecord;
        }

        if (attempts.size >= MAX_ATTEMPT_RECORDS) {
            // Evict the oldest record that is not currently locked.
            let evicted = false;
            const now = Date.now();

            for (const [key, record] of attempts) {
                if (now >= record.blockedUntil) {
                    attempts.delete(key);
                    evicted = true;
                    break;
                }
            }

            if (!evicted) {
                return null;
            }
        }

        const record = {
            count: 0,
            blockedUntil: 0,
            lastAttemptAt: Date.now()
        };

        attempts.set(client, record);

        return record;
    }

    // Extract the authentication cookie.
    function getSessionToken(req) {
        const cookieHeader = req.headers.cookie;

        if (typeof cookieHeader !== "string") {
            return null;
        }

        const cookies = cookieHeader.split(";");

        for (const cookie of cookies) {
            const separator = cookie.indexOf("=");

            if (separator === -1) continue;

            const name = cookie.slice(0, separator).trim();

            if (name === COOKIE_NAME) {
                const value = cookie.slice(separator + 1).trim();

                return /^[a-f0-9]{64}$/i.test(value)
                    ? value
                    : null;
            }
        }

        return null;
    }

    // Check whether the request has a valid session.
    function isAuthorized(req) {
        if (destroyed) return false;

        const token = getSessionToken(req);

        if (!token) return false;

        const expiry = sessions.get(token);

        if (!expiry) return false;

        if (Date.now() >= expiry) {
            sessions.delete(token);
            return false;
        }

        return true;
    }

    // Shared security headers for authentication pages.
    function getPageHeaders() {
        return {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "Pragma": "no-cache",
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "DENY",
            "Referrer-Policy": "no-referrer",
            "Permissions-Policy":
                "camera=(), microphone=(), geolocation=()",
            "Content-Security-Policy":
                "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
        };
    }

    // Render the protected application login page.
    function sendLoginPage(res, message = "", status = 401) {
        if (
            destroyed ||
            res.headersSent ||
            res.writableEnded ||
            res.destroyed
        ) {
            return;
        }

        const safeMessage = escapeHtml(message);

        res.writeHead(status, getPageHeaders());

        res.end(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="theme-color" content="#09090f">
<title>Private Access | easeDemo</title>

<style>
* {
    box-sizing: border-box;
}

:root {
    color-scheme: dark;
    font-family: Inter, -apple-system, BlinkMacSystemFont,
        "Segoe UI", sans-serif;
}

body {
    margin: 0;
    min-height: 100vh;
    display: grid;
    place-items: center;
    padding: 24px;
    overflow-x: hidden;
    color: #f8fafc;
    background:
        radial-gradient(ellipse at 50% 0%, rgba(124, 58, 237, .17), transparent 55%),
        radial-gradient(ellipse at 100% 100%, rgba(79, 70, 229, .09), transparent 45%),
        #09090f;
}

.page {
    width: 100%;
    max-width: 440px;
    animation: page-enter .65s ease both;
}

.brand {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 11px;
    margin-bottom: 30px;
}

.brand-icon {
    width: 37px;
    height: 37px;
    display: grid;
    place-items: center;
    border: 1px solid rgba(167, 139, 250, .35);
    border-radius: 11px;
    background: rgba(139, 92, 246, .13);
    color: #c4b5fd;
    font-size: 17px;
    font-weight: 800;
}

.brand-name {
    font-size: 20px;
    font-weight: 750;
    letter-spacing: -.6px;
}

.brand-name span {
    color: #a78bfa;
}

.card {
    position: relative;
    overflow: hidden;
    padding: 38px;
    border: 1px solid rgba(148, 163, 184, .13);
    border-radius: 23px;
    background: rgba(20, 20, 32, .92);
    box-shadow:
        0 25px 80px rgba(0, 0, 0, .4),
        0 0 60px rgba(124, 58, 237, .07);
}

.card::before {
    content: "";
    position: absolute;
    top: 0;
    left: 12%;
    width: 76%;
    height: 1px;
    background: linear-gradient(
        90deg,
        transparent,
        rgba(167, 139, 250, .7),
        transparent
    );
}

.status {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    margin-bottom: 27px;
    color: #a78bfa;
    font-size: 10px;
    font-weight: 750;
    letter-spacing: 1.8px;
}

.status-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #a78bfa;
    box-shadow: 0 0 12px rgba(167, 139, 250, .8);
}

.lock-wrap {
    width: 100px;
    height: 100px;
    display: grid;
    place-items: center;
    margin: 0 auto 24px;
    border: 1px solid rgba(167, 139, 250, .2);
    border-radius: 28px;
    background: linear-gradient(
        145deg,
        rgba(139, 92, 246, .17),
        rgba(79, 70, 229, .06)
    );
    box-shadow: 0 0 40px rgba(124, 58, 237, .1);
}

.lock {
    width: 58px;
    height: 58px;
    animation: lock-float 3s ease-in-out infinite;
}

h1 {
    margin: 0;
    text-align: center;
    font-size: 27px;
    font-weight: 750;
    letter-spacing: -.8px;
}

.subtitle {
    max-width: 310px;
    margin: 12px auto 27px;
    color: #9898a9;
    text-align: center;
    font-size: 14px;
    line-height: 1.7;
}

.divider {
    height: 1px;
    margin: 26px 0;
    background: rgba(148, 163, 184, .12);
}

.form-label {
    display: block;
    margin-bottom: 10px;
    color: #d4d4df;
    font-size: 12px;
    font-weight: 650;
}

.input-wrap {
    position: relative;
}

input {
    width: 100%;
    height: 51px;
    padding: 0 15px;
    outline: none;
    border: 1px solid #343447;
    border-radius: 10px;
    background: #11111c;
    color: #f8fafc;
    font-size: 14px;
    transition: border-color .2s, box-shadow .2s;
}

input::placeholder {
    color: #646477;
}

input:focus {
    border-color: #8b5cf6;
    box-shadow: 0 0 0 3px rgba(139, 92, 246, .15);
}

button {
    width: 100%;
    height: 51px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    margin-top: 15px;
    border: 0;
    border-radius: 10px;
    background: linear-gradient(110deg, #7c3aed, #6366f1);
    color: white;
    font-size: 14px;
    font-weight: 700;
    cursor: pointer;
    box-shadow: 0 7px 22px rgba(99, 102, 241, .2);
    transition: transform .2s, box-shadow .2s, filter .2s;
}

button:hover {
    transform: translateY(-2px);
    filter: brightness(1.1);
    box-shadow: 0 10px 28px rgba(99, 102, 241, .3);
}

button:active {
    transform: translateY(0);
}

button:focus-visible {
    outline: 2px solid #c4b5fd;
    outline-offset: 3px;
}

.error {
    margin: 0 0 17px;
    padding: 11px 13px;
    border: 1px solid rgba(248, 113, 113, .22);
    border-radius: 9px;
    background: rgba(127, 29, 29, .16);
    color: #fca5a5;
    font-size: 12px;
    line-height: 1.5;
}

.error::before {
    content: "!";
    display: inline-grid;
    width: 17px;
    height: 17px;
    place-items: center;
    margin-right: 8px;
    border-radius: 50%;
    background: rgba(248, 113, 113, .16);
    font-weight: 800;
}

.footer {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    margin-top: 23px;
    color: #77778b;
    font-size: 11px;
}

.footer svg {
    flex-shrink: 0;
}

@keyframes page-enter {
    from {
        opacity: 0;
        transform: translateY(15px);
    }
    to {
        opacity: 1;
        transform: translateY(0);
    }
}

@keyframes lock-float {
    0%, 100% {
        transform: translateY(0);
    }
    50% {
        transform: translateY(-5px);
    }
}

@media (max-width: 480px) {
    body {
        padding: 18px;
    }

    .card {
        padding: 29px 23px;
        border-radius: 19px;
    }

    h1 {
        font-size: 24px;
    }
}

@media (prefers-reduced-motion: reduce) {
    *,
    *::before,
    *::after {
        animation-duration: .01ms !important;
        animation-iteration-count: 1 !important;
        transition-duration: .01ms !important;
    }
}
</style>
</head>

<body>
<main class="page">

    <div class="brand">
        <div class="brand-icon">e</div>
        <div class="brand-name">ease<span>Demo</span></div>
    </div>

    <section class="card">

        <div class="status">
            <span class="status-dot"></span>
            PRIVATE ACCESS GATEWAY
        </div>

        <div class="lock-wrap">
            <svg class="lock" viewBox="0 0 64 64" fill="none"
                xmlns="http://www.w3.org/2000/svg">

                <path
                    d="M19 29V19C19 11.82 24.82 6 32 6C39.18 6 45 11.82 45 19V29"
                    stroke="#A78BFA"
                    stroke-width="5"
                    stroke-linecap="round"
                />

                <rect
                    x="11"
                    y="27"
                    width="42"
                    height="32"
                    rx="8"
                    fill="#8B5CF6"
                    fill-opacity=".18"
                    stroke="#A78BFA"
                    stroke-width="2.5"
                />

                <circle cx="32" cy="41" r="4" fill="#C4B5FD"/>

                <path
                    d="M32 45V50"
                    stroke="#C4B5FD"
                    stroke-width="3"
                    stroke-linecap="round"
                />
            </svg>
        </div>

        <h1>This project is locked.</h1>

        <p class="subtitle">
            The owner has shared this application privately.
            Enter the access password to continue.
        </p>

        <div class="divider"></div>

        ${safeMessage ? `<div class="error" role="alert">${safeMessage}</div>` : ""}

        <form method="POST" action="/__easedemo/login">

            <label class="form-label" for="password">
                ACCESS PASSWORD
            </label>

            <div class="input-wrap">
                <input
                    id="password"
                    type="password"
                    name="password"
                    placeholder="Enter your sharing password"
                    autocomplete="current-password"
                    required
                    autofocus
                >
            </div>

            <button type="submit">
                Unlock application

                <svg width="17" height="17" viewBox="0 0 24 24"
                    fill="none" xmlns="http://www.w3.org/2000/svg">
                    <path d="M5 12H19M12 5L19 12L12 19"
                        stroke="white"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"/>
                </svg>
            </button>

        </form>

    </section>

    <div class="footer">
        <svg width="13" height="13" viewBox="0 0 24 24"
            fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect x="4" y="10" width="16" height="11" rx="2"
                stroke="#77778B" stroke-width="1.7"/>
            <path d="M8 10V7C8 4.79 9.79 3 12 3C14.21 3 16 4.79 16 7V10"
                stroke="#77778B" stroke-width="1.7"
                stroke-linecap="round"/>
        </svg>

        Secured private session · Powered by easeDemo
    </div>

</main>
</body>
</html>`);
    }

    // Show a success page after successful authentication.
    function sendUnlockPage(res, token) {
        if (
            destroyed ||
            res.headersSent ||
            res.writableEnded ||
            res.destroyed
        ) {
            return;
        }

        res.writeHead(200, {
            ...getPageHeaders(),

            "Set-Cookie":
                `${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${Math.floor(SESSION_DURATION / 1000)}`
        });

        res.end(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="theme-color" content="#09090f">
<meta http-equiv="refresh" content="1.5;url=/">

<title>Access Granted | easeDemo</title>

<style>
* {
    box-sizing: border-box;
}

body {
    min-height: 100vh;
    display: grid;
    place-items: center;
    margin: 0;
    padding: 20px;
    background:
        radial-gradient(ellipse at center, rgba(34, 197, 94, .09), transparent 50%),
        #09090f;
    color: white;
    font-family: Inter, -apple-system, BlinkMacSystemFont,
        "Segoe UI", sans-serif;
}

.card {
    text-align: center;
    animation: appear .5s ease both;
}

.lock {
    width: 115px;
    height: 115px;
    margin-bottom: 22px;
    overflow: visible;
    animation: unlock .9s ease forwards;
}

.shackle {
    transform-box: view-box;
    transform-origin: 44px 28px;
    animation: shackle-open .55s .15s ease forwards;
}

h1 {
    margin: 0 0 10px;
    font-size: 27px;
    letter-spacing: -.6px;
}

p {
    margin: 0;
    color: #a1a1aa;
    font-size: 14px;
}

@keyframes appear {
    from {
        opacity: 0;
        transform: translateY(12px);
    }
    to {
        opacity: 1;
        transform: translateY(0);
    }
}

@keyframes unlock {
    0% {
        transform: scale(1);
    }
    45% {
        transform: scale(1.12) rotate(-5deg);
    }
    100% {
        transform: scale(1);
    }
}

@keyframes shackle-open {
    to {
        transform: translate(7px, -7px) rotate(25deg);
    }
}

@media (prefers-reduced-motion: reduce) {
    .lock,
    .shackle,
    .card {
        animation: none;
    }
}
</style>
</head>

<body>
<div class="card">

    <svg class="lock" viewBox="0 0 64 64" fill="none"
        xmlns="http://www.w3.org/2000/svg">

        <path
            class="shackle"
            d="M20 28V19C20 12.4 25.4 7 32 7C38.6 7 44 12.4 44 19"
            stroke="#A78BFA"
            stroke-width="5"
            stroke-linecap="round"
        />

        <rect
            x="11"
            y="26"
            width="42"
            height="32"
            rx="8"
            fill="rgba(34,197,94,.15)"
            stroke="#22C55E"
            stroke-width="2.5"
        />

        <circle cx="32" cy="40" r="4" fill="#22C55E"/>

        <path
            d="M32 43V49"
            stroke="#22C55E"
            stroke-width="3"
            stroke-linecap="round"
        />

    </svg>

    <h1>Access granted!</h1>

    <p>Your application is unlocking...</p>

</div>
</body>
</html>`);
    }

    // Validate the login request's origin.
    function hasValidRequestOrigin(req) {
        const fetchSite = req.headers["sec-fetch-site"];

        if (
            typeof fetchSite === "string" &&
            fetchSite.toLowerCase() === "cross-site"
        ) {
            return false;
        }

        const origin = req.headers.origin;

        // Non-browser clients may omit Origin.
        if (origin === undefined) {
            return true;
        }

        if (typeof origin !== "string") {
            return false;
        }

        try {
            const parsedOrigin = new URL(origin);
            const requestHost = req.headers.host;

            return Boolean(
                requestHost &&
                parsedOrigin.host.toLowerCase() ===
                    requestHost.toLowerCase() &&
                (parsedOrigin.protocol === "https:" ||
                    parsedOrigin.protocol === "http:")
            );
        } catch {
            return false;
        }
    }

    // Handle password submission.
    function handleLogin(req, res) {
        if (destroyed) {
            res.writeHead(503);
            return res.end("Sharing session is no longer active.");
        }

        if (!hasValidRequestOrigin(req)) {
            sendLoginPage(res, "Invalid login request.", 403);
            req.resume();
            return;
        }

        const contentType = req.headers["content-type"] || "";

        if (
            typeof contentType !== "string" ||
            !contentType.toLowerCase().startsWith(
                "application/x-www-form-urlencoded"
            )
        ) {
            sendLoginPage(res, "Unsupported request format.", 415);
            req.resume();
            return;
        }

        const declaredLength = Number(req.headers["content-length"]);

        if (
            Number.isFinite(declaredLength) &&
            declaredLength > MAX_REQUEST_BODY_BYTES
        ) {
            sendLoginPage(res, "Request too large.", 413);
            req.resume();
            return;
        }

        let bodyBytes = 0;
        const chunks = [];
        let finished = false;

        function rejectRequest(status, message) {
            if (finished) return;

            finished = true;
            sendLoginPage(res, message, status);
        }

        req.on("data", chunk => {
            if (finished) return;

            bodyBytes += chunk.length;

            if (bodyBytes > MAX_REQUEST_BODY_BYTES) {
                rejectRequest(413, "Request too large.");
                req.resume();
                return;
            }

            chunks.push(chunk);
        });

        req.on("end", () => {
            if (finished || destroyed) return;

            const client = getClientKey(req);
            const record = getAttemptRecord(client);

            if (!record) {
                rejectRequest(503, ATTEMPT_STORE_FULL_MESSAGE);
                return;
            }

            // Enforce an existing lockout.
            if (Date.now() < record.blockedUntil) {
                rejectRequest(
                    429,
                    "Too many attempts. Try again later."
                );
                return;
            }

            const body = Buffer.concat(chunks).toString("utf8");
            const params = new URLSearchParams(body);
            const submittedPassword = params.get("password") || "";

            const submittedPasswordBytes =
                Buffer.byteLength(submittedPassword, "utf8");

            if (
                submittedPasswordBytes > MAX_PASSWORD_BYTES
            ) {
                record.count++;
                record.lastAttemptAt = Date.now();

                if (record.count >= 5) {
                    record.count = 0;
                    record.blockedUntil = Date.now() + 60000;
                }

                rejectRequest(401, "Incorrect password.");
                return;
            }

            // Limit simultaneous password hashing.
            if (activeHashJobs >= MAX_CONCURRENT_HASH_JOBS) {
                rejectRequest(503, HASH_QUEUE_RETRY_MESSAGE);
                return;
            }

            activeHashJobs++;

            crypto.scrypt(
                submittedPassword,
                salt,
                64,
                (error, derivedKey) => {
                    activeHashJobs--;

                    if (finished || destroyed) return;

                    if (error) {
                        rejectRequest(500, "Authentication failed.");
                        return;
                    }

                    const valid = crypto.timingSafeEqual(
                        passwordHash,
                        derivedKey
                    );

                    if (!valid) {
                        record.count++;
                        record.lastAttemptAt = Date.now();

                        if (record.count >= 5) {
                            record.count = 0;
                            record.blockedUntil = Date.now() + 60000;
                        }

                        rejectRequest(401, "Incorrect password.");
                        return;
                    }

                    // Prevent unbounded session storage.
                    cleanup();

                    if (sessions.size >= MAX_ACTIVE_SESSIONS) {
                        rejectRequest(
                            503,
                            "Authentication is temporarily unavailable."
                        );
                        return;
                    }

                    // Successful authentication resets attempts.
                    attempts.delete(client);

                    const token = crypto
                        .randomBytes(32)
                        .toString("hex");

                    sessions.set(
                        token,
                        Date.now() + SESSION_DURATION
                    );

                    finished = true;
                    sendUnlockPage(res, token);
                }
            );
        });

        req.on("aborted", () => {
            finished = true;
            chunks.length = 0;
        });

        req.on("error", () => {
            if (finished) return;

            finished = true;

            if (!res.headersSent && !res.destroyed) {
                res.writeHead(400);
                res.end();
            }
        });
    }

    // Route authentication requests.
    function handle(req, res) {
        if (destroyed) {
            res.writeHead(503);
            res.end("Sharing session is no longer active.");
            return true;
        }

        let pathname;

        try {
            pathname = new URL(
                req.url,
                "http://localhost"
            ).pathname;
        } catch {
            res.writeHead(400);
            res.end("Invalid request URL.");
            return true;
        }

        if (pathname === "/__easedemo/login") {
            if (req.method === "POST") {
                handleLogin(req, res);
            } else {
                res.writeHead(405, {
                    Allow: "POST"
                });
                res.end("Method not allowed.");
            }

            return true;
        }

        return false;
    }

    // Invalidate every authentication session and stop cleanup.
    function destroy() {
        if (destroyed) return;

        destroyed = true;

        clearInterval(cleanupTimer);

        sessions.clear();
        attempts.clear();
    }

    return {
        handle,
        isAuthorized,
        sendLoginPage,
        destroy
    };
}

module.exports = { createAuth };
