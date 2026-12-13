
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("easeDemo", {
    platform: process.platform,
    version: "1.0.0",

    startSharing: (host, port, password, durationMinutes) => {
        return ipcRenderer.invoke("sharing:start", {
            host,
            port,
            password,
            durationMinutes
        });
    },

    startProjectSharing: (
        projectFolder,
        password,
        durationMinutes
    ) => {
        return ipcRenderer.invoke("sharing:start-project", {
            projectFolder,
            password,
            durationMinutes
        });
    },

    getSharingStatus: () =>
        ipcRenderer.invoke("sharing:status"),

    stopSharing: () =>
        ipcRenderer.invoke("sharing:stop"),

    detectApplications: () =>
        ipcRenderer.invoke("applications:detect"),

    selectProjectFolder: () =>
        ipcRenderer.invoke("project:select-folder"),

    onSharingExpired: (callback) => {
        const listener = () => callback();

        ipcRenderer.on("sharing:expired", listener);

        return () => {
            ipcRenderer.removeListener("sharing:expired", listener);
        };
    }
});
