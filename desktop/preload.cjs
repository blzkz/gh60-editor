const { contextBridge } = require("electron");
contextBridge.exposeInMainWorld("gh60Desktop", true);
