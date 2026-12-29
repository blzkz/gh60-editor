// Ventana de escritorio: la misma web, con acceso directo al teclado en modo grabación.
import { app, BrowserWindow, Menu, net, protocol, session, shell } from "electron";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url)), WEB = path.join(HERE, "..", "web");
const ORIGIN = "app://gh60", smoke = process.argv.includes("--smoke");
// El cargador de arranque (USB) y el teclado con QMK (HID).
const DEVICES = { usb: [0x03eb, 0x2ff4], hid: [0x4335, 0x0001] };
const isKeyboard = (type, d) => DEVICES[type]?.[0] === d.vendorId && DEVICES[type][1] === d.productId;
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
    const { readHex } = await import("./core/hex.js");
    const image = readHex(await (await fetch("./firmware/gh60-qmk.hex")).text());
    return { keys: document.querySelectorAll(".key").length, usb: (await navigator.usb.getDevices()).length,
      hid: (await navigator.hid.getDevices()).length, desktop: window.gh60Desktop === true, bytes: image.length };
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
    // Solo se permite USB y HID, solo para esta interfaz y solo para el teclado.
    const ses = session.defaultSession;
    ses.setPermissionCheckHandler((_wc, permission, origin) => ["usb", "hid"].includes(permission) && isOurs(origin));
    ses.setPermissionRequestHandler((_wc, _permission, done) => done(false));
    ses.setDevicePermissionHandler((d) => isOurs(d.origin) && isKeyboard(d.deviceType, d.device));
    const win = createWindow();
    if (smoke) await runSmoke(win).then(() => app.exit(0), (e) => { console.error(e); app.exit(1); });
  });
}
