
const { app, BrowserWindow, ipcMain, dialog } = require("electron");
const path = require("path");
const { pathToFileURL } = require("url");

const {
    startSession,
    startViteProjectSession
} = require("local-agent/session");

const { detectApplications } = require("local-agent");

let mainWindow = null;

let activeSession = null;
let activeSessionInfo = null;

let sessionState = "idle";
let sessionStartPromise = null;
let sessionStopPromise = null;
let sessionExpiryTimer = null;

let isQuitting = false;

const ALLOWED_SESSION_DURATIONS = [5, 10, 30, 60, 120, 240];

const DEV_SERVER_URL = "http://127.0.0.1:5174/";
const SESSION_EXPIRY_EVENT = "sharing:expired";

function clearSessionExpiryTimer() {
    if (sessionExpiryTimer) {
        clearTimeout(sessionExpiryTimer);
        sessionExpiryTimer = null;
    }
}

function getErrorMessage(error) {
    return error instanceof Error
        ? error.message
        : String(error);
}

function isTrustedSender(event) {
    try {
        const frame = event.senderFrame;

        if (!frame || frame !== event.sender.mainFrame) {
            return false;
        }

        const senderUrl = new URL(frame.url);

        if (app.isPackaged) {
            const expectedUrl = pathToFileURL(
                path.resolve(__dirname, "../dist/index.html")
            ).href;

            return senderUrl.href === expectedUrl;
        }

        return (
            senderUrl.origin === "http://127.0.0.1:5174" &&
            senderUrl.pathname === "/" &&
            senderUrl.username === "" &&
            senderUrl.password === ""
        );
    } catch {
        return false;
    }
}

function assertTrustedSender(event) {
    if (!isTrustedSender(event)) {
        throw new Error("Unauthorized request.");
    }
}

function validatePassword(password) {
    if (
        typeof password !== "string" ||
        password.length < 8 ||
        password.length > 1024
    ) {
        throw new Error(
            "Password must contain at least 8 characters."
        );
    }
}

function validateDuration(durationMinutes) {
    if (!ALLOWED_SESSION_DURATIONS.includes(durationMinutes)) {
        throw new Error("Invalid session duration.");
    }
}

function validatePort(port) {
    if (
        !Number.isInteger(port) ||
        port < 1 ||
        port > 65535 ||
        port === 8787
    ) {
        throw new Error("Please enter a valid application port.");
    }
}

function validateHost(host) {
    if (
        host !== null &&
        host !== "127.0.0.1" &&
        host !== "::1"
    ) {
        throw new Error("Invalid application host.");
    }
}

function sendSessionExpiredEvent() {
    if (
        mainWindow &&
        !mainWindow.isDestroyed() &&
        !mainWindow.webContents.isDestroyed()
    ) {
        mainWindow.webContents.send(SESSION_EXPIRY_EVENT);
    }
}

function scheduleSessionExpiry(session, expiresAt) {
    clearSessionExpiryTimer();

    const remainingTime = Math.max(
        0,
        Date.parse(expiresAt) - Date.now()
    );

    sessionExpiryTimer = setTimeout(async () => {
        if (activeSession !== session) {
            return;
        }

        console.log(
            "[easeDemo] Session expiry reached. Stopping session..."
        );

        try {
            await stopActiveSession({ notifyExpired: true });

            console.log(
                "[easeDemo] Expired session stopped successfully."
            );
        } catch (error) {
            console.error(
                "[easeDemo] Session expiry shutdown failed:",
                getErrorMessage(error)
            );
        }
    }, remainingTime);
}

async function startManagedSession(startFunction, durationMinutes) {
    if (isQuitting) {
        throw new Error("easeDemo is shutting down.");
    }

    if (sessionState !== "idle") {
        throw new Error("A sharing session is already running or starting.");
    }

    sessionState = "starting";

    const startPromise = (async () => {
        try {
            const session = await startFunction();

            if (!session || typeof session.stop !== "function") {
                throw new Error("Session startup returned an invalid session.");
            }

            const startedAt = session.startedAt;

            const startedAtTimestamp = Date.parse(startedAt);

            if (!Number.isFinite(startedAtTimestamp)) {
                throw new Error("Session returned an invalid start time.");
            }

            const expiresAt = new Date(
                startedAtTimestamp + durationMinutes * 60 * 1000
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

            sessionState = "active";

            console.log(
                "[easeDemo] Session started:",
                activeSessionInfo
            );

            scheduleSessionExpiry(session, expiresAt);

            return {
                success: true,
                ...activeSessionInfo
            };
        } catch (error) {
            clearSessionExpiryTimer();

            activeSession = null;
            activeSessionInfo = null;

            sessionState = "idle";

            throw new Error(getErrorMessage(error));
        }
    })();

    sessionStartPromise = startPromise;

    try {
        return await startPromise;
    } finally {
        if (sessionStartPromise === startPromise) {
            sessionStartPromise = null;
        }
    }
}

async function stopActiveSession({ notifyExpired = false } = {}) {
    if (sessionStopPromise) {
        return sessionStopPromise;
    }

    if (sessionStartPromise) {
        await sessionStartPromise;
    }

    if (!activeSession) {
        clearSessionExpiryTimer();

        activeSessionInfo = null;
        sessionState = "idle";

        return { success: true };
    }

    const session = activeSession;

    clearSessionExpiryTimer();

    sessionState = "stopping";

    const stopPromise = (async () => {
        try {
            await session.stop();

            if (activeSession === session) {
                activeSession = null;
                activeSessionInfo = null;
                sessionState = "idle";
            }

            console.log("[easeDemo] Session stopped successfully.");

            if (notifyExpired) {
                sendSessionExpiredEvent();
            }

            return { success: true };
        } catch (error) {
            // Keep the session reference so the user can retry shutdown.
            if (activeSession === session) {
                sessionState = "active";
            }

            console.error(
                "[easeDemo] Session shutdown failed:",
                getErrorMessage(error)
            );

            throw new Error(getErrorMessage(error));
        } finally {
            if (sessionStopPromise === stopPromise) {
                sessionStopPromise = null;
            }
        }
    })();

    sessionStopPromise = stopPromise;

    return stopPromise;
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

    mainWindow.on("closed", () => {
        mainWindow = null;
    });

    if (app.isPackaged) {
        mainWindow.loadFile(
            path.join(__dirname, "../dist/index.html")
        );
    } else {
        mainWindow.loadURL(DEV_SERVER_URL);
    }
}

// --------------------------------------------------
// START SHARING
// --------------------------------------------------

ipcMain.handle("sharing:start", async (event, data) => {
    assertTrustedSender(event);

    const {
        host = null,
        port,
        password,
        durationMinutes = 60
    } = data || {};

    validateHost(host);
    validatePort(port);
    validatePassword(password);
    validateDuration(durationMinutes);

    return startManagedSession(
        () => startSession(host, port, password),
        durationMinutes
    );
});

// --------------------------------------------------
// START VITE PROJECT SHARING
// --------------------------------------------------

ipcMain.handle("sharing:start-project", async (event, data) => {
    assertTrustedSender(event);

    const {
        projectFolder,
        password,
        durationMinutes = 60
    } = data || {};

    if (
        typeof projectFolder !== "string" ||
        !projectFolder.trim()
    ) {
        throw new Error("Please select a Vite project folder.");
    }

    validatePassword(password);
    validateDuration(durationMinutes);

    return startManagedSession(
        () => startViteProjectSession(projectFolder, password),
        durationMinutes
    );
});

// --------------------------------------------------
// SESSION STATUS
// --------------------------------------------------

ipcMain.handle("sharing:status", async (event) => {
    assertTrustedSender(event);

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

// --------------------------------------------------
// STOP SHARING
// --------------------------------------------------

ipcMain.handle("sharing:stop", async (event) => {
    assertTrustedSender(event);

    return stopActiveSession();
});

// --------------------------------------------------
// APPLICATION DETECTION
// --------------------------------------------------

ipcMain.handle("applications:detect", async (event) => {
    assertTrustedSender(event);

    try {
        return await detectApplications();
    } catch (error) {
        throw new Error(
            `Application detection failed: ${getErrorMessage(error)}`
        );
    }
});

// --------------------------------------------------
// PROJECT FOLDER SELECTION
// --------------------------------------------------

ipcMain.handle("project:select-folder", async (event) => {
    assertTrustedSender(event);

    const options = {
        title: "Select Vite Project Folder",
        properties: ["openDirectory"],
        buttonLabel: "Select Project"
    };

    const result = mainWindow && !mainWindow.isDestroyed()
        ? await dialog.showOpenDialog(mainWindow, options)
        : await dialog.showOpenDialog(options);

    if (result.canceled || result.filePaths.length === 0) {
        return null;
    }

    return result.filePaths[0];
});

// --------------------------------------------------
// APPLICATION LIFECYCLE
// --------------------------------------------------

app.whenReady().then(() => {
    createWindow();

    app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
}).catch((error) => {
    console.error(
        "[easeDemo] Application startup failed:",
        getErrorMessage(error)
    );

    app.quit();
});

app.on("before-quit", (event) => {
    if (isQuitting) {
        return;
    }

    event.preventDefault();

    isQuitting = true;

    clearSessionExpiryTimer();

    (async () => {
        try {
            // Wait for an in-progress startup before attempting shutdown.
            if (sessionStartPromise) {
                try {
                    await sessionStartPromise;
                } catch {
                    // Startup failed; there may be nothing to stop.
                }
            }

            await stopActiveSession();

        } catch (error) {
            console.error(
                "[easeDemo] Application shutdown encountered an error:",
                getErrorMessage(error)
            );
        } finally {
            app.quit();
        }
    })();
});

app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
        app.quit();
    }
});
