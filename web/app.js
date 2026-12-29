import { CATALOG as catalog, KEYS as keys } from "./core/catalog.js";
import { H, INFO as info, MODS as MOD_BITS, S, canTap, defaultLayout, effective as resolve, fromKeymap, isMacro, isRaw,
  isStandard as isStd, modesFor, normalize, oneSide, posOf, toKeymap, warnings } from "./core/layout.js";
import { decodeMacros, encodeMacros } from "./core/macros.js";
import { readHex } from "./core/hex.js";
import { AccessError, USB_FILTER, flash as flashChip } from "./core/dfu.js";
import { FIRMWARE_VERSION, HID_FILTER, HidAccessError, Keyboard, isKeyboard } from "./core/via.js";
import { QMK_VERSION, REPO, VERSION } from "./version.js";

const $ = (id) => document.getElementById(id);
const desktop = window.gh60Desktop; // solo existe en la app de escritorio
const platform = /Windows/.test(navigator.userAgent) ? "windows" : /Linux|X11/.test(navigator.userAgent) ? "linux" : "other";
let layout, layer = 0, selected = null;
let undoStack = [], capturing = false, testing = false, seen = new Set(), saveTimer = null;
let link = null; // teclado conectado: { kb, keymap, macros } con lo que tiene guardado
let device = null, job = { state: "idle", log: [], message: "" };

const MODES = [
  ["normal", "Normal", "Actúa mientras la mantienes pulsada."],
  ["tap", "Doble función (mantener / tocar)", "Mantenida hace su función; si la tocas y sueltas rápido, escribe otra tecla."],
  ["lockable", "Fijar con doble toque", "Normal, pero con dos toques rápidos se queda activada hasta que la pulses otra vez."],
  ["toggle", "Interruptor", "Una pulsación la activa y la siguiente la desactiva."],
  ["sticky", "Un solo uso", "Se queda activada solo para la siguiente tecla."],
];
const MODS = { L_Ctrl: "Ctrl izq", L_Shift: "Shift izq", L_Alt: "Alt", L_GUI: "Super izq",
  R_Ctrl: "Ctrl der", R_Shift: "Shift der", R_Alt: "Alt Gr", R_GUI: "Super der" };

// Posición física que informa el navegador -> función del firmware.
const CODES = { Escape: "ESCAPE", Minus: "MINUS_AND_UNDERSCORE", Equal: "EQUAL_AND_PLUS", Backspace: "BACKSPACE",
  Tab: "TAB", BracketLeft: "OPENING_BRACKET_AND_OPENING_BRACE", BracketRight: "CLOSING_BRACKET_AND_CLOSING_BRACE",
  Backslash: "NON_US_HASHMARK_AND_TILDE", CapsLock: "CAPS_LOCK", Semicolon: "SEMICOLON_AND_COLON",
  Quote: "APOSTROPHE_AND_QUOTE", Enter: "ENTER", Backquote: "GRAVE_ACCENT_AND_TILDE",
  IntlBackslash: "NON_US_BACKSLASH_AND_PIPE", Comma: "COMMA_AND_LESS_THAN_SIGN", Period: "DOT_AND_GREATER_THAN_SIGN",
  Slash: "SLASH_AND_QUESTION_MARK", Space: "SPACE", ShiftLeft: "LEFT_SHIFT", ShiftRight: "RIGHT_SHIFT",
  ControlLeft: "LEFT_CONTROL", ControlRight: "RIGHT_CONTROL", AltLeft: "LEFT_ALT", AltRight: "RIGHT_ALT",
  MetaLeft: "LEFT_GUI", MetaRight: "RIGHT_GUI", ContextMenu: "APPLICATION", ArrowLeft: "LEFT_ARROW",
  ArrowRight: "RIGHT_ARROW", ArrowUp: "UP_ARROW", ArrowDown: "DOWN_ARROW", Home: "HOME", End: "END",
  PageUp: "PAGE_UP", PageDown: "PAGE_DOWN", Insert: "INSERT", Delete: "DELETE", PrintScreen: "PRINT_SCREEN",
  ScrollLock: "SCROLL_LOCK", Pause: "PAUSE", NumLock: "NUM_LOCK" };
"1_AND_EXCLAMATION 2_AND_AT 3_AND_HASHMARK 4_AND_DOLLAR 5_AND_PERCENTAGE 6_AND_CARET 7_AND_AND_AMPERSAND 8_AND_ASTERISK 9_AND_OPENING_PARENTHESIS 0_AND_CLOSING_PARENTHESIS"
  .split(" ").forEach((n) => { CODES["Digit" + n[0]] = n; });
for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") CODES["Key" + c] = c;
for (let i = 1; i <= 24; i++) CODES["F" + i] = "F" + i;

/* ---------- almacenamiento local ---------- */
const store = {
  get(name, fallback) { try { return JSON.parse(localStorage.getItem("gh60-" + name)) ?? fallback; } catch { return fallback; } },
  set(name, value) { localStorage.setItem("gh60-" + name, JSON.stringify(value)); },
};
async function firmwareText() {
  const res = await fetch("./firmware/gh60-qmk.hex");
  if (!res.ok) throw new Error("No se ha podido cargar el firmware.");
  return res.text();
}
let toastTimer;
function toast(text) {
  $("toast").textContent = text; $("toast").hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $("toast").hidden = true; }, 6000);
}
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children); return node;
}
const clone = (x) => JSON.parse(JSON.stringify(x));
const label = (code) => code === "0" ? "Nada" : isRaw(code) ? "Especial " + code.slice(3)
  : info[code] ? info[code][layout.legends === "es" ? 2 : 3] : code;
const own = (pos) => layout.layers[layer].keys[pos];
const effective = (pos) => resolve(layout, layer, pos);

/* ---------- cambios, deshacer y guardado ---------- */
let lastEdit = "";
function change(fn, group = "") {
  if (!group || group !== lastEdit) { undoStack.push(clone(layout)); if (undoStack.length > 100) undoStack.shift(); }
  lastEdit = group;
  fn(); render(); scheduleSave();
}
function undo() {
  if (!undoStack.length) return;
  layout = undoStack.pop(); lastEdit = ""; render(); renderMacros(); scheduleSave();
}
function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(save, 400); }
function save() {
  clearTimeout(saveTimer); saveTimer = null;
  try { store.set("layout", layout); } catch { toast("No se ha podido guardar. Exporta la distribución para no perderla."); }
  if (link && !$("sync").open) push();
}
function setKey(changes) {
  const pos = selected, key = { code: "0", mode: "normal", tap: null, mods: [], ...clone(effective(pos)), ...changes };
  if (!modesFor(key.code).includes(key.mode)) key.mode = "normal";
  if (key.mode === "tap") key.tap = key.tap || H + "ESCAPE"; else key.tap = null;
  key.mods = isStd(key.code) ? oneSide(key.mods) : [];
  change(() => { layout.layers[layer].keys[pos] = key; });
}
function assign(code) { setKey({ code, mode: "normal", tap: null, mods: [] }); }

/* ---------- dibujo ---------- */
function render() {
  $("legends").value = layout.legends;
  $("undo").disabled = !undoStack.length;
  $("layers").replaceChildren(...layout.layers.map((l, i) => {
    const used = Object.keys(l.keys).length > 0;
    const b = el("button", { textContent: used ? `${i} · ${l.name}` : String(i), title: l.name, className: used ? "used" : "" });
    b.setAttribute("role", "tab"); b.setAttribute("aria-selected", i === layer);
    b.onclick = () => { layer = i; render(); };
    return b;
  }));
  if (document.activeElement !== $("layer-name")) $("layer-name").value = layout.layers[layer].name;
  $("clear-layer").hidden = layer === 0;
  $("layer-hint").textContent = layer === 0 ? "Es la capa que funciona siempre."
    : `Se activa con la tecla Fn${layer}. Las teclas en gris hacen lo mismo que en la base.`;
  const focused = document.activeElement?.dataset?.pos;
  $("board").replaceChildren(...keys.map((k) => {
    const pos = posOf(k), e = effective(pos), mine = own(pos);
    const face = el("span", { title: label(e.code) }, e.code === S + "BOOT" ? "Modo grab." : label(e.code));
    if (e.mode === "tap") face.append(el("small", { textContent: "toque: " + label(e.tap) }));
    else if (e.mode !== "normal") face.append(el("small", { textContent: MODES.find((m) => m[0] === e.mode)[1].split(" ")[0] }));
    if (e.mods.length) face.append(el("small", { textContent: "+ " + e.mods.map((m) => MODS[m]).join(" + ") }));
    const cls = ["key"];
    if (layer > 0) cls.push(mine ? "own" : "inherited");
    if (e.code === "0") cls.push("dead");
    if (testing && seen.has(pos)) cls.push("seen");
    const b = el("button", { className: cls.join(" ") }, face);
    b.dataset.pos = pos; b.setAttribute("aria-pressed", pos === selected);
    b.style.cssText = `left:${k[2] / 15 * 100}%;top:${k[3] / 5 * 100}%;width:${k[4] / 15 * 100}%;height:${k[5] / 5 * 100}%`;
    b.onclick = () => { selected = pos; stopCapture(); showTab("keys"); render(); };
    return b;
  }));
  if (focused) document.querySelector(`[data-pos="${focused}"]`)?.focus({ preventScroll: true });
  renderWarnings(); renderEditor();
}
const warningItems = () => warnings(layout).map((t) => el("li", { textContent: t }));
function renderWarnings() { $("warnings").replaceChildren(...warningItems()); }
function renderEditor() {
  $("editor").hidden = !selected; $("no-key").hidden = !!selected;
  if (!selected) return;
  const e = effective(selected), mine = own(selected), base = keys.find((k) => posOf(k) === selected)[6];
  $("key-title").textContent = `Tecla «${label(base)}» · capa ${layer}`;
  $("key-now").textContent = (mine || layer === 0 ? "Ahora: " : "Hereda de la base: ") + label(e.code)
    + (info[e.code]?.[4] ? ". " + info[e.code][4] : isRaw(e.code) ? ". La ha puesto otro programa; se conserva mientras no la cambies" : "");
  $("inherit").hidden = layer === 0; $("inherit").disabled = !mine;
  $("capture").textContent = capturing ? "Pulsa una tecla… (clic para cancelar)" : "Asignar pulsando";
  $("capture").classList.toggle("on", capturing);
  const allowed = modesFor(e.code);
  $("mode").replaceChildren(...MODES.filter((m) => allowed.includes(m[0])).map((m) => el("option", { value: m[0], textContent: m[1] })));
  $("mode").value = e.mode; $("mode").disabled = allowed.length === 1;
  $("mode-help").textContent = MODES.find((m) => m[0] === e.mode)[2];
  $("tap-row").hidden = e.mode !== "tap";
  $("tap").replaceChildren(...catalog.filter((c) => canTap(c[1]))
    .map((c) => el("option", { value: c[1], textContent: label(c[1]) })));
  $("tap").value = e.tap || "";
  $("mods").hidden = !isStd(e.code) || e.mode !== "normal";
  $("mods").replaceChildren(el("legend", { textContent: "Añadir modificadores" }), ...Object.keys(MOD_BITS).map((m) => [m, MODS[m]]).map(([m, name]) => {
    const box = el("input", { type: "checkbox", checked: e.mods.includes(m) });
    box.onchange = () => setKey({ mods: box.checked ? [...e.mods, m] : e.mods.filter((x) => x !== m) });
    return el("label", {}, box, name);
  }));
  renderCatalog();
}
const plain = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const EXTRA = { LEFT_ARROW: "flecha izquierda", RIGHT_ARROW: "flecha derecha", UP_ARROW: "flecha arriba", DOWN_ARROW: "flecha abajo",
  VOL_INC: "volumen subir", VOL_DEC: "volumen bajar", DELETE: "suprimir borrar", BACKSPACE: "borrar", ENTER: "enter",
  LEFT_GUI: "windows", RIGHT_GUI: "windows", APPLICATION: "aplicacion", HOME: "home", END: "end", PAGE_UP: "pagina arriba", PAGE_DOWN: "pagina abajo" };
function renderCatalog() {
  const q = plain($("search").value.trim()), current = effective(selected).code, groups = new Map();
  for (const c of catalog) {
    const text = plain([c[0], c[2], c[3], c[4], EXTRA[c[1].replace(H, "").replace(S, "")] || ""].join(" "));
    if (q && !q.split(/\s+/).every((w) => text.includes(w))) continue;
    if (!groups.has(c[0])) groups.set(c[0], []);
    const n = isMacro(c[1]) && layout.macros[+c[1].slice(10) - 1].name;
    const b = el("button", { textContent: label(c[1]) + (n ? ` (${n})` : ""), title: c[4], className: c[1] === current ? "current" : "" });
    b.onclick = () => assign(c[1]);
    groups.get(c[0]).push(b);
  }
  const top = $("catalog").scrollTop;
  $("catalog").replaceChildren(...[...groups].flatMap(([g, list]) => [el("h3", { textContent: g }), el("div", { className: "chips" }, ...list)]));
  if (!groups.size) $("catalog").append(el("p", { className: "muted", textContent: "No hay ninguna función con ese nombre." }));
  $("catalog").scrollTop = top;
}
function renderMacros() {
  $("macros").replaceChildren(...layout.macros.map((m, i) => {
    const name = el("input", { value: m.name, placeholder: "Nombre", maxLength: 40 }), text = el("textarea", { value: m.text, rows: 1, placeholder: m.raw ? "Hecha con otro programa. Escribe aquí para sustituirla." : "Texto que escribe" });
    name.setAttribute("aria-label", `Nombre de la macro ${i + 1}`); text.setAttribute("aria-label", `Texto de la macro ${i + 1}`);
    name.oninput = () => change(() => { layout.macros[i].name = name.value; }, "mn" + i);
    text.oninput = () => change(() => { layout.macros[i].text = text.value; delete layout.macros[i].raw; }, "mt" + i);
    return el("div", { className: "macro" }, el("strong", { textContent: "Macro " + (i + 1) }), name, text);
  }));
}
function renderHistory() {
  const list = store.get("history", []);
  $("history").replaceChildren(...(list.length ? list.map((item) => {
    const b = el("button", { textContent: "Recuperar" });
    b.onclick = () => {
      try { replaceLayout(normalize(item.layout)); toast("Distribución recuperada. Puedes deshacerlo."); }
      catch (e) { toast(e.message); }
    };
    return el("div", { className: "hist" }, el("span", { textContent: new Date(item.date).toLocaleString("es") }), b);
  }) : [el("p", { className: "muted", textContent: "Todavía no hay ninguna copia." })]));
}
function replaceLayout(next) { change(() => { layout = next; }); renderMacros(); }
function showTab(name) {
  document.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === name));
  for (const t of ["keys", "macros", "test", "files"]) $("tab-" + t).hidden = t !== name;
  if (name !== "test" && testing) toggleTest();
  if (name !== "keys") stopCapture();
}

/* ---------- captura y prueba de teclas ---------- */
function stopCapture() { if (capturing) { capturing = false; renderEditor(); } }
function toggleTest() {
  testing = !testing; seen = new Set();
  $("test-toggle").textContent = testing ? "Terminar prueba" : "Empezar prueba";
  $("test-count").textContent = testing ? "0 de 62 teclas" : ""; $("test-last").textContent = "";
  render();
}
function onKey(ev, down) {
  if (testing) {
    ev.preventDefault();
    const code = CODES[ev.code] ? H + CODES[ev.code] : null;
    const match = code && (keys.find((k) => k[6] === code));
    if (match) {
      const pos = posOf(match), node = document.querySelector(`[data-pos="${pos}"]`);
      seen.add(pos); node.classList.add("seen"); node.classList.toggle("down", down);
    }
    if (down) $("test-last").textContent = "Recibida: " + (code ? label(code) : ev.code || ev.key);
    $("test-count").textContent = `${seen.size} de 62 teclas`;
    return;
  }
  if (!down) return;
  if (capturing) {
    ev.preventDefault();
    if (ev.repeat) return;
    if (CODES[ev.code]) { capturing = false; assign(H + CODES[ev.code]); }
    else toast("Esa tecla no se puede capturar. Búscala en la lista.");
    return;
  }
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z" && !/INPUT|TEXTAREA/.test(ev.target.tagName)) { ev.preventDefault(); undo(); }
}

/* ---------- teclado conectado: leer y cambiar en vivo ---------- */
const same = (a, b) => !!a && a.length === b.length && a.every((x, i) => x === b[i]);
function backup(old) {
  const text = JSON.stringify(old), list = store.get("history", []);
  if (JSON.stringify(list[0]?.layout) === text) return;
  try { store.set("history", [{ date: Date.now(), layout: old }, ...list].slice(0, 20)); } catch { /* sin sitio: no es grave */ }
  renderHistory();
}
function fromKeyboard() {
  const keys = fromKeymap(link.keymap);
  return { ...clone(layout), layers: layout.layers.map((l, n) => ({ name: l.name, keys: keys[n] })),
    macros: decodeMacros(link.macros, layout.legends, layout.macros) };
}
function matchesKeyboard() {
  try { return same(link.keymap, toKeymap(layout, link.keymap)) && same(link.macros, encodeMacros(layout.macros, layout.legends, link.kb.macroSize)); }
  catch { return false; }
}
let pushing = false, pushError = "";
async function push() {
  if (!link || pushing) return;
  pushing = true; pushError = "";
  const target = link;
  try {
    // Si se edita mientras se escribe, se repite hasta que el teclado queda igual.
    for (let sent; link === target && sent !== JSON.stringify(layout);) {
      sent = JSON.stringify(layout); renderLink();
      await target.kb.writeKeymap(target.keymap, toKeymap(layout, target.keymap));
      await target.kb.writeMacros(target.macros, encodeMacros(layout.macros, layout.legends, target.kb.macroSize));
    }
    if (link === target) store.set("synced", layout);
  } catch (e) { pushError = e.message; }
  pushing = false; renderLink();
}
async function connect(hid) {
  if (link || !hid || connect.busy) return;
  connect.busy = true;
  const kb = new Keyboard(hid);
  try {
    await kb.open();
    link = { kb, hid, keymap: await kb.readKeymap(), macros: await kb.readMacros() }; pushError = "";
    const mine = JSON.stringify(layout), untouched = !store.get("layout", null) || mine === JSON.stringify(store.get("synced", null));
    if (matchesKeyboard()) store.set("synced", layout);
    else if (untouched) useKeyboard();
    else $("sync").showModal();
  } catch (e) {
    link = null; await kb.close(); failed = hid;
    if (e instanceof HidAccessError) { $("help-steps").replaceChildren(...hidHelp(e)); $("help").showModal(); } else toast(e.message);
  }
  connect.busy = false; renderLink();
}
let failed = null; // no se reintenta solo con un teclado que ya ha dado error
function useKeyboard() {
  backup(layout); change(() => { layout = fromKeyboard(); }); renderMacros(); store.set("synced", layout);
}
async function findKeyboard() {
  if (!navigator.hid || link || connect.busy) return;
  const hid = (await navigator.hid.getDevices()).find(isKeyboard);
  if (!hid) failed = null;
  if (hid && hid !== failed) connect(hid);
}
async function pickKeyboard() {
  if (!navigator.hid) { toast("Este navegador no puede hablar con el teclado. Usa Chrome, Edge o la app de escritorio."); return; }
  failed = null;
  try {
    if (desktop) {
      await findKeyboard();
      if (!link && !connect.busy && !failed) toast("No hay ningún teclado GH60 con el firmware nuevo. Si es la primera vez, usa «Preparar teclado».");
    } else { const [hid] = await navigator.hid.requestDevice({ filters: [HID_FILTER] }); if (hid) await connect(hid); }
  } catch (e) { toast(e.message); }
}
function unplugged(hid) {
  if (!link || (hid && hid !== link.hid)) return;
  link = null; if ($("sync").open) $("sync").close();
  renderLink();
}
function renderLink() {
  const [cls, text] = !link ? ["", "Sin teclado: los cambios se quedan en este equipo"]
    : pushError ? ["error", "Sin guardar en el teclado: " + pushError]
    : pushing ? ["boot", "Guardando en el teclado…"] : ["ok", "Teclado conectado: los cambios se guardan al momento"];
  $("device").className = "device " + cls; $("device").textContent = text;
  $("connect").hidden = !!link;
  const current = link && link.kb.version >= FIRMWARE_VERSION;
  $("flash-open").hidden = !!current; $("flash-open").textContent = link ? "Actualizar firmware" : "Preparar teclado";
}

/* ---------- instalar el firmware ---------- */
const RULES = ['SUBSYSTEM=="usb", ENV{DEVTYPE}=="usb_device", ATTR{idVendor}=="03eb", ATTR{idProduct}=="2ff4", TAG+="uaccess"',
  'KERNEL=="hidraw*", SUBSYSTEM=="hidraw", ATTRS{idVendor}=="4335", ATTRS{idProduct}=="0001", TAG+="uaccess"'];
const RULE_COMMAND = `printf '%s\\n' ${RULES.map((x) => `'${x}'`).join(" ")} | sudo tee /etc/udev/rules.d/70-gh60-dfu.rules && sudo udevadm control --reload`;
const say = (textContent, className = "") => el("p", { textContent, className });
const anchor = (href, textContent) => el("a", { href, textContent, target: "_blank", rel: "noreferrer" });

function accessHelp() {
  if (platform === "linux") return [say("El sistema no te deja escribir en el teclado. Ejecuta esto una sola vez en una terminal:"), el("pre", { textContent: RULE_COMMAND }),
    say("Después desconecta el teclado, conéctalo y vuelve a ponerlo en modo grabación.")];
  if (platform === "windows") return [el("p", {}, "Windows necesita el driver WinUSB para el modo grabación. Con el teclado en ese modo, abre ", anchor("https://zadig.akeo.ie/", "Zadig"),
    ", elige «ATm32U4DFU» (USB ID 03EB 2FF4), selecciona «WinUSB» y pulsa «Install Driver». Comprueba bien el dispositivo antes de instalar. Solo hace falta una vez.")];
  return [say("El sistema no deja abrir el teclado. Cierra otros programas que lo estén usando y vuelve a intentarlo.")];
}
function openAbout() {
  const rows = [["Versión", `${VERSION} (${desktop ? "app de escritorio" : "web"})`],
    ["Firmware incluido", `QMK ${QMK_VERSION}, revisión ${FIRMWARE_VERSION}`],
    ["Firmware del teclado", link ? `QMK, revisión ${link.kb.version}` + (link.kb.version < FIRMWARE_VERSION ? " (hay una más nueva)" : "")
      : "Sin conectar. Solo se puede consultar cuando el teclado ya tiene QMK."]];
  $("about-info").replaceChildren(...rows.flatMap(([name, value]) => [el("dt", { textContent: name }), el("dd", { textContent: value })]));
  $("about-links").replaceChildren(anchor(REPO + "/releases", "Versiones publicadas"), " · ", anchor(REPO, "Código fuente"));
  $("about").showModal();
}
function hidHelp(e) {
  if (platform === "linux") return [say("El sistema no te deja abrir el teclado. Ejecuta esto una sola vez en una terminal:"), el("pre", { textContent: RULE_COMMAND }),
    say("Después desconecta el teclado, conéctalo y pulsa «Conectar teclado».")];
  return [say(`El sistema no deja abrir el teclado (${e.message}). Cierra otros programas que lo estén usando, como VIA, y vuelve a intentarlo.`)];
}
function renderFlash() {
  const running = job.state === "running", parts = [];
  $("flash-close").disabled = running;
  $("flash-go").hidden = !navigator.usb || job.state === "done"; $("flash-go").disabled = running || !device;
  $("flash-go").textContent = job.state === "error" ? "Reintentar" : "Borrar y grabar";
  $("flash-pick").hidden = !navigator.usb || !!desktop || !!device || running || job.state === "done";
  $("flash-log").hidden = !job.log.length; $("flash-log").textContent = job.log.join("\n");
  $("flash-progress").hidden = !running; $("flash-progress").value = job.progress ?? 0;
  if (running) parts.push(say(job.message + "… No desconectes el teclado."));
  else if (job.state === "done") parts.push(say("Listo: firmware instalado y verificado. Si el teclado no escribe, desconéctalo y vuelve a conectarlo."),
    say(link ? "El teclado ya está conectado al editor." : desktop ? "El editor lo conectará solo en unos segundos." : "Ahora cierra esta ventana y pulsa «Conectar teclado»."));
  else {
    if (job.state === "error") parts.push(say(job.message), ...(job.access ? accessHelp() : [say("Si el teclado no escribe, sigue en modo grabación: no se ha estropeado y puedes volver a intentarlo.")]));
    if (!navigator.usb) parts.push(say("Este navegador no puede acceder al USB. Abre esta página en Chrome, Edge u otro navegador basado en Chromium, usa la app de escritorio, o exporta el firmware desde «Archivos» y grábalo con otra herramienta."));
    else if (device) parts.push(say("Listo para grabar. Se borrará el firmware actual, sin copia, y se instalará QMK. Tarda unos segundos. No hace falta escribir nada: basta con el ratón o la pantalla táctil."));
    else parts.push(say("Solo hace falta una vez. Después podrás ver y cambiar las capas sin volver a grabar."),
      say("Pon el teclado en modo grabación con el botón de la placa. Si ya tiene este firmware, usa tu tecla «Modo grabación» o conéctalo manteniendo Esc, que además borra sus capas." + (desktop ? " La app lo detectará sola." : " Después pulsa «Elegir teclado» y selecciona ATm32U4DFU.")),
      say("En ese modo el teclado deja de escribir. Si cambias de idea, desconéctalo y vuelve a conectarlo: no se habrá borrado nada.", "muted"));
    if (!device && platform !== "other" && navigator.usb) parts.push(el("details", {}, el("summary", { textContent: "No aparece el teclado" }), ...accessHelp()));
  }
  $("flash-steps").replaceChildren(...parts);
}
const matches = (d) => d.vendorId === USB_FILTER.vendorId && d.productId === USB_FILTER.productId;
async function findDevice() {
  if (!navigator.usb || job.state === "running") return;
  const next = (await navigator.usb.getDevices()).find(matches) || null;
  if (next !== device) { device = next; renderFlash(); }
}
async function pickDevice() {
  try { device = await navigator.usb.requestDevice({ filters: [USB_FILTER] }); if (job.state === "error") job = { state: "idle", log: [], message: "" }; }
  catch (e) { if (e.name !== "NotFoundError") toast(e.message); }
  renderFlash();
}
async function runFlash() {
  const target = device;
  job = { state: "running", log: [], message: "Preparando" }; renderFlash();
  try {
    const image = readHex(await firmwareText());
    await flashChip(target, image, (message, progress) => {
      if (message !== job.message) job.log.push("• " + message);
      Object.assign(job, { message, progress }); renderFlash();
    });
    job.state = "done";
  } catch (e) { Object.assign(job, { state: "error", message: e.message, access: e instanceof AccessError }); }
  device = null; await findDevice(); renderFlash();
}
function openFlash() {
  save();
  if (job.state !== "running") job = { state: "idle", log: [], message: "" };
  renderFlash(); $("flash").showModal();
}
function download(name, text) {
  const a = el("a", { href: URL.createObjectURL(new Blob([text])), download: name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---------- arranque ---------- */
function bind() {
  document.querySelectorAll("[data-tab]").forEach((b) => { b.onclick = () => showTab(b.dataset.tab); });
  $("legends").onchange = () => change(() => { layout.legends = $("legends").value; });
  $("undo").onclick = undo;
  $("layer-name").oninput = () => change(() => { layout.layers[layer].name = $("layer-name").value; }, "ln" + layer);
  $("clear-layer").onclick = () => change(() => { layout.layers[layer].keys = {}; });
  $("capture").onclick = () => { capturing = !capturing; renderEditor(); };
  $("inherit").onclick = () => change(() => { delete layout.layers[layer].keys[selected]; });
  $("none").onclick = () => assign("0");
  $("mode").onchange = () => setKey({ mode: $("mode").value, mods: [] });
  $("tap").onchange = () => setKey({ tap: $("tap").value });
  $("search").oninput = renderCatalog;
  $("test-toggle").onclick = () => { toggleTest(); $("test-toggle").blur(); };
  $("template").onclick = () => { replaceLayout(defaultLayout()); toast("Plantilla inicial cargada. Puedes deshacerlo."); };
  $("export").onclick = () => download("gh60-distribucion.json", JSON.stringify(layout, null, 1));
  $("export-hex").onclick = async () => { try { download("gh60-qmk.hex", await firmwareText()); } catch (e) { toast(e.message); } };
  $("import").onclick = () => $("import-file").click();
  $("import-file").onchange = async () => {
    const file = $("import-file").files[0]; $("import-file").value = "";
    if (!file) return;
    try { replaceLayout(normalize(JSON.parse(await file.text()))); toast("Distribución importada."); }
    catch (e) { toast(e instanceof SyntaxError ? "El archivo no es una distribución válida." : e.message); }
  };
  $("flash-open").onclick = openFlash;
  $("connect").onclick = pickKeyboard;
  $("about-open").onclick = openAbout; $("about-close").onclick = () => $("about").close();
  $("help-close").onclick = () => $("help").close();
  $("sync").addEventListener("cancel", (e) => e.preventDefault());
  $("sync-keyboard").onclick = () => { $("sync").close(); if (link) useKeyboard(); };
  $("sync-mine").onclick = () => { $("sync").close(); if (link) { backup(fromKeyboard()); push(); } };
  $("flash-close").onclick = () => $("flash").close();
  $("flash").addEventListener("cancel", (e) => { if (job.state === "running") e.preventDefault(); });
  $("flash-pick").onclick = pickDevice; $("flash-go").onclick = runFlash;
  navigator.usb?.addEventListener("connect", findDevice); navigator.usb?.addEventListener("disconnect", findDevice);
  navigator.hid?.addEventListener("connect", findKeyboard); navigator.hid?.addEventListener("disconnect", (e) => unplugged(e.device));
  if (desktop) setInterval(() => { findDevice(); findKeyboard(); }, 1500);
  addEventListener("keydown", (e) => onKey(e, true)); addEventListener("keyup", (e) => onKey(e, false));
  addEventListener("beforeunload", (e) => { if (saveTimer) save(); if (job.state === "running") e.preventDefault(); });
}
function start() {
  const saved = store.get("layout", null);
  try { layout = saved ? normalize(saved) : defaultLayout(); } catch (e) {
    layout = defaultLayout(); store.set("layout-damaged", saved);
    $("notice").textContent = `No se pudo leer la distribución guardada (${e.message}) y se ha cargado la plantilla.`; $("notice").hidden = false;
  }
  const user = /^([\w-]+)\.github\.io$/.exec(location.hostname);
  if (user) { $("get-app").href = `https://github.com/${user[1]}/${location.pathname.split("/")[1]}/releases/latest`; $("get-app").hidden = false; }
  bind(); render(); renderMacros(); renderHistory(); renderFlash(); renderLink(); findDevice(); findKeyboard();
}
start();
