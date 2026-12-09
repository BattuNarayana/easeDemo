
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

    getSharingStatus: () =>
        ipcRenderer.invoke("sharing:status"),

    stopSharing: () =>
        ipcRenderer.invoke("sharing:stop"),

    detectApplications: () =>
        ipcRenderer.invoke("applications:detect"),

    onSharingExpired: (callback) => {
        const listener = () => callback();

        ipcRenderer.on("sharing:expired", listener);

        return () => {
            ipcRenderer.removeListener("sharing:expired", listener);
        };
    }
});
