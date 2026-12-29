// Modelo de la distribución y conversión a los códigos de tecla de QMK.
import { CATALOG, KEYS } from "./catalog.js";
import { KEYCODES } from "./tables.js";

export const H = "HID_KEYBOARD_SC_", S = "SCANCODE_";
export const NONE = "0", BOOT = S + "BOOT";
export const NUM_LAYERS = 5, NUM_MACROS = 16, ROWS = 5, COLS = 14;
export const KEYMAP_BYTES = NUM_LAYERS * ROWS * COLS * 2;
export const MODS = { L_Ctrl: 0x01, L_Shift: 0x02, L_Alt: 0x04, L_GUI: 0x08, R_Ctrl: 0x11, R_Shift: 0x12, R_Alt: 0x14, R_GUI: 0x18 };
const ALL_MODES = ["normal", "tap", "lockable", "toggle", "sticky", "rapid"]; // «rapid» era del firmware anterior

export const INFO = Object.fromEntries(CATALOG.map((c) => [c[1], c]));
export const posOf = (k) => k[0] + "," + k[1];
export const POSITIONS = Object.fromEntries(KEYS.map((k) => [posOf(k), k[6]]));
const has = (o, k) => Object.hasOwn(o, k);
const NAMES = Object.fromEntries(Object.entries(KEYCODES).map(([name, n]) => [n, name]));
export const isMod = (code) => has(INFO, code) && INFO[code][0] === "Modificadores";
export const isFn = (code) => /^SCANCODE_FN\d$/.test(code);
export const isMacro = (code) => /^SCANCODE_M\d+$/.test(code);
/** Función puesta con otro programa que este editor no conoce: se conserva tal cual. */
export const isRaw = (code) => /^QK_[0-9A-F]{4}$/.test(code);
export const isStandard = (code) => code.startsWith(H) && !isMod(code);
export const canTap = (code) => has(INFO, code) && KEYCODES[code] <= 0xff && !isMod(code);

export class LayoutError extends Error {}
export function key(code, mode = "normal", tap = null, mods = []) { return { code, mode, tap, mods: [...mods] }; }

export function modesFor(code) {
  if (code === S + "FN0") return ["normal"];
  if (isFn(code)) return ["normal", "tap", "lockable", "toggle", "sticky"];
  if (isMod(code)) return ["normal", "tap", "sticky"];
  return ["normal"];
}

/* ---------- códigos de QMK ---------- */
const modBit = (code) => { const n = KEYCODES[code] - 0xe0; return (n > 3 ? 0x10 : 0) | (1 << (n & 3)); };
const modCode = (bits) => { // un solo modificador, o null
  const n = { 1: 0, 2: 1, 4: 2, 8: 3 }[bits & 0x0f];
  return n === undefined ? null : NAMES[0xe0 + n + (bits & 0x10 ? 4 : 0)];
};
const modList = (bits) => Object.keys(MODS).filter((m) => (MODS[m] & 0x10) === (bits & 0x10) && MODS[m] & bits & 0x0f);
const hex = (n) => "QK_" + n.toString(16).toUpperCase().padStart(4, "0");

export function encode(k) {
  if (!k) return 0x0001; // transparente: actúa la capa de debajo
  if (k.code === NONE) return 0;
  if (isRaw(k.code)) return parseInt(k.code.slice(3), 16);
  const n = KEYCODES[k.code];
  if (isFn(k.code) && k.mode !== "normal") {
    const layer = n & 0x1f;
    return k.mode === "tap" ? 0x4000 | layer << 8 | KEYCODES[k.tap] : { lockable: 0x52c0, toggle: 0x5260, sticky: 0x5280 }[k.mode] | layer;
  }
  if (k.mode === "tap") return 0x2000 | modBit(k.code) << 8 | KEYCODES[k.tap];
  if (k.mode === "sticky") return 0x52a0 | modBit(k.code);
  return n | k.mods.reduce((a, m) => a | MODS[m], 0) << 8;
}

export function decode(n) {
  if (n === 0x0001) return null;
  const k = guess(n);
  return k && encode(k) === n ? k : key(hex(n));
}
function guess(n) {
  if (n === 0) return key(NONE);
  if (has(NAMES, n)) return key(NAMES[n]);
  const low = NAMES[n & 0xff], fn = (i) => (i >= 1 && i < NUM_LAYERS ? S + "FN" + i : null), bits = n >> 8 & 0x1f;
  if (n >= 0x0100 && n <= 0x1fff) return low && isStandard(low) ? key(low, "normal", null, modList(bits)) : null;
  if (n >= 0x2000 && n <= 0x3fff) return low && canTap(low) && modCode(bits) ? key(modCode(bits), "tap", low) : null;
  if (n >= 0x4000 && n <= 0x4fff) return low && canTap(low) && fn(n >> 8 & 0x0f) ? key(fn(n >> 8 & 0x0f), "tap", low) : null;
  for (const [from, mode] of [[0x5260, "toggle"], [0x5280, "sticky"], [0x52c0, "lockable"]]) {
    if (n >= from && n < from + 0x20) return fn(n - from) ? key(fn(n - from), mode) : null;
  }
  if (n >= 0x52a0 && n <= 0x52bf) return modCode(n & 0x1f) ? key(modCode(n & 0x1f), "sticky") : null;
  return null;
}

const offsetOf = (layer, pos) => { const [r, c] = pos.split(",").map(Number); return ((layer * ROWS + r) * COLS + c) * 2; };
/** Bytes de todas las capas. `current` conserva las posiciones que esta placa no usa. */
export function toKeymap(layout, current = new Uint8Array(KEYMAP_BYTES)) {
  const out = Uint8Array.from(current);
  layout.layers.forEach((l, n) => {
    for (const pos of Object.keys(POSITIONS)) { const v = encode(l.keys[pos]), at = offsetOf(n, pos); out[at] = v >> 8; out[at + 1] = v & 0xff; }
  });
  return out;
}
export function fromKeymap(bytes) {
  return Array.from({ length: NUM_LAYERS }, (_, n) => {
    const keys = {};
    for (const pos of Object.keys(POSITIONS)) {
      const at = offsetOf(n, pos), k = decode(bytes[at] << 8 | bytes[at + 1]);
      if (k || n === 0) keys[pos] = k || key(hex(1));
    }
    return keys;
  });
}

/* ---------- distribución ---------- */
/** Punto de partida: teclado ISO normal más una capa Fn con flechas y teclas F. Es la que trae el firmware. */
export function defaultLayout() {
  const base = Object.fromEntries(Object.entries(POSITIONS).map(([p, c]) => [p, key(c)]));
  base["2,0"] = key(S + "FN1", "tap", H + "CAPS_LOCK");
  base["4,12"] = key(S + "FN1");
  const fn = { "0,0": H + "GRAVE_ACCENT_AND_TILDE", "0,13": H + "DELETE", "1,8": H + "UP_ARROW", "2,7": H + "LEFT_ARROW",
    "2,8": H + "DOWN_ARROW", "2,9": H + "RIGHT_ARROW", "1,7": H + "HOME", "1,9": H + "END", "2,6": H + "PAGE_UP",
    "3,7": H + "PAGE_DOWN", "1,10": H + "PRINT_SCREEN", "3,8": S + "MUTE", "3,9": S + "VOL_DEC", "3,10": S + "VOL_INC",
    "3,11": S + "PLAY_PAUSE", "3,6": BOOT };
  for (let i = 1; i <= 12; i++) fn["0," + i] = H + "F" + i;
  const layers = [{ name: "Base", keys: base },
    { name: "Flechas y F", keys: Object.fromEntries(Object.entries(fn).map(([p, c]) => [p, key(c)])) }];
  for (let i = 2; i < NUM_LAYERS; i++) layers.push({ name: "Capa " + i, keys: {} });
  return { version: 1, board: "gh60-revc-iso", legends: "es", layers,
    macros: Array.from({ length: NUM_MACROS }, () => ({ name: "", text: "" })) };
}

/** Valida la estructura y devuelve una copia limpia. Acepta también las distribuciones de la versión 0.9. */
export function normalize(layout) {
  const bad = (msg) => { throw new LayoutError(msg); };
  const isObj = (o) => o !== null && typeof o === "object" && !Array.isArray(o);
  if (!isObj(layout) || layout.version !== 1) bad("El archivo no es una distribución de este editor.");
  if (layout.board !== "gh60-revc-iso") bad("La distribución es de otra placa.");
  if (!["es", "us"].includes(layout.legends)) bad("Idioma de teclas desconocido.");
  if (!Array.isArray(layout.layers) || layout.layers.length < NUM_LAYERS) bad(`Tiene que haber ${NUM_LAYERS} capas.`);
  if (!Array.isArray(layout.macros) || layout.macros.length !== NUM_MACROS) bad(`Tiene que haber ${NUM_MACROS} macros.`);
  const layers = layout.layers.map((layer, n) => {
    if (!isObj(layer) || !isObj(layer.keys)) bad(`La capa ${n} no es válida.`);
    if (n >= NUM_LAYERS && Object.keys(layer.keys).length) bad(`La distribución usa la capa ${n}, pero el teclado admite de la 0 a la ${NUM_LAYERS - 1}.`);
    const keys = {};
    for (const [pos, k] of Object.entries(layer.keys)) {
      if (!has(POSITIONS, pos) || !isObj(k)) bad(`Tecla desconocida en la capa ${n}: ${pos}`);
      const { code, mods = [] } = k;
      let { mode = "normal" } = k;
      if (code !== NONE && !(typeof code === "string" && (has(INFO, code) || isRaw(code)))) bad(`El teclado no admite una función de la capa ${n}: ${String(code).slice(0, 40)}`);
      if (!ALL_MODES.includes(mode) || !Array.isArray(mods) || mods.some((m) => !has(MODS, m))) bad(`Opciones no válidas en la capa ${n}, tecla ${pos}.`);
      if (!modesFor(code).includes(mode)) mode = "normal";
      if (mode === "tap" && !canTap(k.tap)) bad(`Falta elegir una función válida al tocar «${INFO[code][2]}».`);
      keys[pos] = key(code, mode, mode === "tap" ? k.tap : null, isStandard(code) ? oneSide(mods) : []);
    }
    if (n === 0) for (const pos of Object.keys(POSITIONS)) keys[pos] ??= key(NONE);
    return { name: String(layer.name || "Capa " + n).slice(0, 40), keys };
  }).slice(0, NUM_LAYERS);
  const macros = layout.macros.map((m) => {
    if (!isObj(m) || typeof (m.text ?? "") !== "string") bad("Hay una macro no válida.");
    const out = { name: String(m.name || "").slice(0, 40), text: m.text ?? "" };
    if (m.raw !== undefined) {
      if (!Array.isArray(m.raw) || !m.raw.every((b) => Number.isInteger(b) && b > 0 && b < 256)) bad("Hay una macro no válida.");
      out.raw = [...m.raw];
    }
    return out;
  });
  return { version: 1, board: layout.board, legends: layout.legends, layers, macros };
}
/** QMK solo combina modificadores del mismo lado; manda el último que se añade. */
export function oneSide(mods) {
  const side = mods.at(-1)?.[0];
  return Object.keys(MODS).filter((m) => m[0] === side && mods.includes(m));
}

/** Tecla que actúa realmente: en las capas Fn, lo no asignado hereda de la base. */
export const effective = (layout, layer, pos) => layout.layers[layer].keys[pos] || layout.layers[0].keys[pos];

export function warnings(layout) {
  const all = Object.keys(POSITIONS), out = [], reach = new Set([0]);
  const on = (n) => all.map((p) => effective(layout, n, p));
  for (const n of reach) for (const k of on(n)) if (isFn(k.code)) reach.add(+k.code.slice(-1));
  const live = [...reach].flatMap(on), used = new Set(live.map((k) => k.code));
  const raw = live.some((k) => isRaw(k.code));
  layout.layers.forEach((l, n) => {
    if (n && Object.keys(l.keys).length && !reach.has(n) && !raw) out.push(`No hay ninguna tecla que lleve a la capa ${n} (${l.name}).`);
  });
  const locked = new Set(live.filter((k) => isFn(k.code) && ["toggle", "lockable"].includes(k.mode)).map((k) => +k.code.slice(-1)));
  for (const n of [...locked].filter(Boolean).sort()) {
    if (!on(n).some((k) => isFn(k.code))) out.push(`La capa ${n} se puede quedar fijada y no tiene ninguna tecla Fn para salir.`);
  }
  layout.macros.forEach((m, i) => {
    if (used.has(`${S}M${i + 1}`) && !m.text && !m.raw) out.push(`La macro ${i + 1} está asignada a una tecla, pero está vacía.`);
  });
  return out;
}
