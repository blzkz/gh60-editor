// Ventana de escritorio: la misma web, con acceso directo al teclado en modo grabación.
import { app, BrowserWindow, Menu, net, protocol, session, shell } from "electron";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url)), WEB = path.join(HERE, "..", "web");
const ORIGIN = "app://gh60", smoke = process.argv.includes("--smoke");
const isKeyboard = (d) => d.vendorId === 0x03eb && d.productId === 0x2ff4;
const isOurs = (url) => typeof url === "string" && (url === ORIGIN || url.startsWith(ORIGIN + "/"));

protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

function serve(request) {
  const url = new URL(request.url), file = path.join(WEB, decodeURIComponent(url.pathname));
  if (url.host !== "gh60" || !file.startsWith(WEB + path.sep)) return new Response("No encontrado", { status: 404 });
  return net.fetch(pathToFileURL(file).toString());
}

function createWindow() {
  const win = new BrowserWindow({ width: 1180, height: 900, minWidth: 720, minHeight: 520, show: !smoke,
    icon: path.join(WEB, "icon.png"),
    webPreferences: { preload: path.join(HERE, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => { if (!isOurs(url)) event.preventDefault(); });
  win.loadURL(ORIGIN + "/index.html");
  return win;
}

// Comprobación automática del paquete: carga la interfaz, genera un firmware y sale.
async function runSmoke(win) {
  await new Promise((ok, no) => {
    win.webContents.once("did-finish-load", ok);
    win.webContents.once("did-fail-load", (_e, code, text) => no(new Error(`${code} ${text}`)));
  });
  const result = await win.webContents.executeJavaScript(`(async () => {
    const fw = await import("./core/firmware.js");
    const base = fw.readHex(await (await fetch("./firmware/gh60-base.hex")).text());
    return { keys: document.querySelectorAll(".key").length, usb: (await navigator.usb.getDevices()).length,
      desktop: window.gh60Desktop === true, bytes: fw.generate(fw.defaultLayout(), base).length };
  })()`);
  console.log("SMOKE " + JSON.stringify(result));
  if (result.keys !== 62 || !result.desktop || result.bytes < 10000) throw new Error("La interfaz no ha cargado bien.");
}

if (!smoke && !app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { const [win] = BrowserWindow.getAllWindows(); if (win) { win.restore(); win.focus(); } });
  app.on("window-all-closed", () => app.quit());
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    protocol.handle("app", serve);
    // Solo se permite el USB, solo para esta interfaz y solo para el teclado en modo grabación.
    const ses = session.defaultSession;
    ses.setPermissionCheckHandler((_wc, permission, origin) => permission === "usb" && isOurs(origin));
    ses.setPermissionRequestHandler((_wc, _permission, done) => done(false));
    ses.setDevicePermissionHandler((d) => d.deviceType === "usb" && isOurs(d.origin) && isKeyboard(d.device));
    const win = createWindow();
    if (smoke) await runSmoke(win).then(() => app.exit(0), (e) => { console.error(e); app.exit(1); });
  });
}
