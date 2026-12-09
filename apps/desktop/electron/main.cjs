
const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("path");

const { startSession } = require("local-agent/session");
const { detectApplications } = require("local-agent");

let mainWindow;
let activeSession = null;
let activeSessionInfo = null;
let isQuitting = false;
let sessionExpiryTimer = null;

const ALLOWED_SESSION_DURATIONS = [5, 10, 30, 60, 120, 240];

function clearSessionExpiryTimer() {
    if (sessionExpiryTimer) {
        clearTimeout(sessionExpiryTimer);
        sessionExpiryTimer = null;
    }
}
function isTrustedSender(event) {
    const senderUrl = event.senderFrame?.url;

    if (!senderUrl) return false;

    if (app.isPackaged) {
        return senderUrl.startsWith("file://");
    }

    return senderUrl.startsWith("http://127.0.0.1:5174/");
}

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        minWidth: 900,
        minHeight: 600,
        title: "easeDemo",
        backgroundColor: "#0B0D12",
        webPreferences: {
            preload: path.join(__dirname, "preload.cjs"),
            contextIsolation: true,
            nodeIntegration: false
        }
    });

    if (app.isPackaged) {
        mainWindow.loadFile(
            path.join(__dirname, "../dist/index.html")
        );
    } else {
        mainWindow.loadURL("http://127.0.0.1:5174");
    }
}

ipcMain.handle("sharing:start", async (event, data) => {
    if (!isTrustedSender(event)) {
        throw new Error("Unauthorized request.");
    }

    if (activeSession) {
        throw new Error("A sharing session is already running.");
    }

    const {
        host = null,
        port,
        password,
        durationMinutes = 60
    } = data || {};

    if (
        host !== null &&
        host !== "127.0.0.1" &&
        host !== "::1"
    ) {
        throw new Error("Invalid application host.");
    }

    if (
        !Number.isInteger(port) ||
        port < 1 ||
        port > 65535 ||
        port === 8787
    ) {
        throw new Error("Please enter a valid application port.");
    }

    if (
        typeof password !== "string" ||
        password.length < 8 ||
        password.length > 1024
    ) {
        throw new Error("Password must contain at least 8 characters.");
    }

    if (!ALLOWED_SESSION_DURATIONS.includes(durationMinutes)) {
        throw new Error("Invalid session duration.");
    }

    try {
        const session = await startSession(host, port, password);

        const startedAt = session.startedAt;
        const expiresAt = new Date(
            Date.parse(startedAt) + durationMinutes * 60 * 1000
        ).toISOString();

        activeSession = session;

        activeSessionInfo = {
            url: session.url,
            host: session.host,
            port: session.port,
            startedAt,
            durationMinutes,
            expiresAt
        };
        console.log("[easeDemo] Session metadata:", activeSessionInfo);
        sessionExpiryTimer = setTimeout(async () => {
    const expiredSession = activeSession;

    if (!expiredSession) {
        console.log("[easeDemo] Expiry timer fired, but no active session exists.");
        return;
    }

    console.log("[easeDemo] Session expiry reached. Stopping tunnel...");

    try {
        await expiredSession.stop();

        console.log("[easeDemo] Session stopped successfully.");

        if (activeSession === expiredSession) {
            activeSession = null;
            activeSessionInfo = null;
            sessionExpiryTimer = null;

            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send("sharing:expired");
            }
        }
    } catch (error) {
        console.error(
            "[easeDemo] Session expiry shutdown failed:",
            error
        );
    }
}, durationMinutes * 60 * 1000);

        // if (sessionExpiryTimer.unref) {
        //     sessionExpiryTimer.unref();
        // }

        return {
            success: true,
            ...activeSessionInfo
        };
    } catch (error) {
        clearSessionExpiryTimer();
        activeSession = null;
        activeSessionInfo = null;
        throw new Error(error.message);
    }
});

ipcMain.handle("sharing:status", async (event) => {
    if (!isTrustedSender(event)) {
        throw new Error("Unauthorized request.");
    }

    return activeSessionInfo
        ? {
            active: true,
            ...activeSessionInfo
        }
        : {
            active: false,
            session: null
        };
});

ipcMain.handle("sharing:stop", async (event) => {
    if (!isTrustedSender(event)) {
        throw new Error("Unauthorized request.");
    }

    clearSessionExpiryTimer();

    if (!activeSession) {
        activeSessionInfo = null;
        return { success: true };
    }

    const session = activeSession;

    try {
        await session.stop();
        return { success: true };
    } finally {
        activeSession = null;
        activeSessionInfo = null;
    }
});

ipcMain.handle("applications:detect", async (event) => {
    if (!isTrustedSender(event)) {
        throw new Error("Unauthorized request.");
    }

    try {
        return await detectApplications();
    } catch (error) {
        throw new Error(`Application detection failed: ${error.message}`);
    }
});

app.whenReady().then(() => {
    createWindow();

    app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

app.on("before-quit", (event) => {
    if (isQuitting) return;

    if (activeSession) {
        event.preventDefault();
        isQuitting = true;

        clearSessionExpiryTimer();

        const session = activeSession;
        activeSession = null;
        activeSessionInfo = null;

        session.stop()
            .catch((error) => {
                console.error(
                    "Session shutdown failed:",
                    error.message
                );
            })
            .finally(() => {
                app.quit();
            });
    }
});

app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
        app.quit();
    }
});
