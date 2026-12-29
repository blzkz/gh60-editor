// Modelo de la distribución y generación del firmware para la GH60 rev. C.
import { CATALOG, KEYS } from "./catalog.js";
import { FW_COLS, FW_ROWS, MACRO_WORDS, OFFSETS, SCANCODES } from "./tables.js";
import { MacroError, parse, translate } from "./macros.js";

export const H = "HID_KEYBOARD_SC_", S = "SCANCODE_";
export const NONE = "0", BOOT = S + "BOOT";
export const NUM_LAYERS = 10, NUM_MACROS = 16;
export const FLASH_LIMIT = 0x7000; // por encima está el cargador de arranque del ATmega32U4
export const MODES = { normal: 0x00, toggle: 0x01, lockable: 0x02, sticky: 0x04, rapid: 0x08, tap: 0x80 };
export const MODS = { L_Ctrl: 0x01, L_Shift: 0x02, L_Alt: 0x04, L_GUI: 0x08, R_Ctrl: 0x10, R_Shift: 0x20, R_Alt: 0x40, R_GUI: 0x80 };

export const INFO = Object.fromEntries(CATALOG.map((c) => [c[1], c]));
export const posOf = (k) => k[0] + "," + k[1];
export const POSITIONS = Object.fromEntries(KEYS.map((k) => [posOf(k), k[6]]));
const has = (o, k) => Object.hasOwn(o, k);
export const isMod = (code) => has(INFO, code) && INFO[code][0] === "Modificadores";
export const isFn = (code) => /^SCANCODE_FN\d$/.test(code);
export const isMacro = (code) => /^SCANCODE_M\d+$/.test(code);
export const isStandard = (code) => code.startsWith(H) && !isMod(code);
// El firmware guarda el toque en 7 bits y reserva 0x70-0x7F para las macros.
export const canTap = (code) => has(INFO, code) && (isMacro(code) || (isStandard(code) && SCANCODES[code] < 0x70));

export class LayoutError extends Error {}

export function key(code, mode = "normal", tap = null, mods = []) { return { code, mode, tap, mods: [...mods] }; }

export function modesFor(code) {
  if (isMod(code) || isFn(code)) return ["normal", "tap", "lockable", "toggle", "sticky"];
  if (isStandard(code)) return ["normal", "rapid", "lockable", "toggle"];
  return ["normal"];
}

/** Punto de partida: teclado ISO normal más una capa Fn con flechas y teclas F. */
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

/** Valida la estructura y devuelve una copia limpia. */
export function normalize(layout) {
  const bad = (msg) => { throw new LayoutError(msg); };
  const isObj = (o) => o !== null && typeof o === "object" && !Array.isArray(o);
  if (!isObj(layout) || layout.version !== 1) bad("El archivo no es una distribución de este editor.");
  if (layout.board !== "gh60-revc-iso") bad("La distribución es de otra placa.");
  if (!["es", "us"].includes(layout.legends)) bad("Idioma de teclas desconocido.");
  if (!Array.isArray(layout.layers) || layout.layers.length !== NUM_LAYERS) bad(`Tiene que haber ${NUM_LAYERS} capas.`);
  if (!Array.isArray(layout.macros) || layout.macros.length !== NUM_MACROS) bad(`Tiene que haber ${NUM_MACROS} macros.`);
  const layers = layout.layers.map((layer, n) => {
    if (!isObj(layer) || !isObj(layer.keys)) bad(`La capa ${n} no es válida.`);
    const keys = {};
    for (const [pos, k] of Object.entries(layer.keys)) {
      if (!has(POSITIONS, pos) || !isObj(k)) bad(`Tecla desconocida en la capa ${n}: ${pos}`);
      const { code, mode = "normal", mods = [] } = k;
      if (code !== NONE && !(typeof code === "string" && has(INFO, code))) bad(`Función desconocida en la capa ${n}: ${code}`);
      if (!has(MODES, mode) || !Array.isArray(mods) || mods.some((m) => !has(MODS, m))) bad(`Opciones no válidas en la capa ${n}, tecla ${pos}.`);
      const name = code === NONE ? "Nada" : INFO[code][2];
      if (!modesFor(code).includes(mode)) bad(`«${name}» no admite ese modo.`);
      if (mode === "tap" && !canTap(k.tap)) bad(`Falta elegir una función válida al tocar «${name}».`);
      keys[pos] = key(code, mode, mode === "tap" ? k.tap : null, mods);
    }
    if (n === 0) for (const pos of Object.keys(POSITIONS)) keys[pos] ??= key(NONE);
    return { name: String(layer.name || "Capa " + n).slice(0, 40), keys };
  });
  const macros = layout.macros.map((m) => {
    if (!isObj(m) || typeof (m.text ?? "") !== "string") bad("Hay una macro no válida.");
    return { name: String(m.name || "").slice(0, 40), text: m.text ?? "" };
  });
  return { version: 1, board: layout.board, legends: layout.legends, layers, macros };
}

/** Tecla que actúa realmente: en las capas Fn, lo no asignado hereda de la base.
 *  (En EasyAVR una tecla vacía no hace nada, así que la herencia se resuelve aquí.) */
export const effective = (layout, layer, pos) => layout.layers[layer].keys[pos] || layout.layers[0].keys[pos];

export function warnings(layout) {
  const all = Object.keys(POSITIONS), out = [], reach = new Set([0]);
  const on = (n) => all.map((p) => effective(layout, n, p));
  for (const n of reach) for (const k of on(n)) if (isFn(k.code)) reach.add(+k.code.slice(-1));
  const live = [...reach].flatMap(on), used = new Set(live.flatMap((k) => [k.code, k.tap]));
  if (!used.has(BOOT)) out.push("Ninguna tecla lleva a «Modo grabación». Para volver a grabar tendrás que abrir la carcasa y usar el botón de la placa.");
  layout.layers.forEach((l, n) => {
    if (n && Object.keys(l.keys).length && !reach.has(n)) out.push(`No hay ninguna tecla que lleve a la capa ${n} (${l.name}).`);
  });
  const locked = new Set(live.filter((k) => isFn(k.code) && ["toggle", "lockable"].includes(k.mode)).map((k) => +k.code.slice(-1)));
  for (const n of [...locked].filter(Boolean).sort()) {
    if (!on(n).some((k) => isFn(k.code))) out.push(`La capa ${n} se puede quedar fijada y no tiene ninguna tecla Fn para salir.`);
  }
  layout.macros.forEach((m, i) => {
    if (used.has(`${S}M${i + 1}`) && !m.text) out.push(`La macro ${i + 1} está asignada a una tecla, pero está vacía.`);
  });
  if (!on(0).some((k) => k.code === H + "ENTER")) out.push("La capa base no tiene Intro. Mantenerlo al conectar el teclado restaura sus ajustes.");
  return out;
}

/* ---------- Intel HEX ---------- */
export function readHex(text) {
  const bytes = [];
  let ended = false;
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const row = /^:((?:[0-9A-F]{2})+)$/i.exec(line)?.[1].match(/../g).map((h) => parseInt(h, 16));
    if (!row || ended || row.length !== row[0] + 5 || row.reduce((a, b) => a + b) & 0xff) throw new LayoutError("El archivo .hex está dañado.");
    if (row[3] === 1) { ended = true; continue; }
    if (row[3] !== 0 || (row[1] << 8 | row[2]) !== bytes.length) throw new LayoutError("El archivo .hex no tiene el formato esperado.");
    bytes.push(...row.slice(4, -1));
  }
  if (!ended) throw new LayoutError("El archivo .hex está incompleto.");
  return Uint8Array.from(bytes);
}
export function writeHex(image) {
  let out = "";
  for (let a = 0; a < image.length; a += 16) {
    const row = [Math.min(16, image.length - a), a >> 8, a & 0xff, 0, ...image.subarray(a, a + 16)];
    row.push(-row.reduce((x, y) => x + y) & 0xff);
    out += ":" + row.map((b) => b.toString(16).toUpperCase().padStart(2, "0")).join("") + "\n";
  }
  return out + ":00000001FF\n";
}

/** Devuelve los bytes del firmware. `base` es el firmware EasyAVR ya configurado para esta placa. */
export function generate(input, base) {
  const layout = normalize(input), image = Uint8Array.from(base);
  if (image.length > FLASH_LIMIT || image.length < OFFSETS.macros + MACRO_WORDS * 2) throw new LayoutError("El firmware base no tiene el tamaño esperado.");
  for (let n = 0; n < NUM_LAYERS; n++) {
    for (const pos of Object.keys(POSITIONS)) {
      const [row, col] = pos.split(",").map(Number), at = (n * FW_ROWS + row) * FW_COLS + col, k = effective(layout, n, pos);
      let action = MODES[k.mode];
      if (k.mode === "tap") action |= SCANCODES[k.tap] > 0x70 ? 0x70 | (SCANCODES[k.tap] & 0x0f) : SCANCODES[k.tap];
      image[OFFSETS.layers + at] = SCANCODES[k.code];
      image[OFFSETS.actions + at] = action;
      image[OFFSETS.mods + at] = k.mods.reduce((a, m) => a | MODS[m], 0);
    }
  }
  writeMacros(image, layout);
  return image;
}

function writeMacros(image, layout) {
  const data = layout.macros.map((m, i) => {
    try { return parse(translate(m.text, layout.legends)); } catch (e) {
      if (e instanceof MacroError) throw new LayoutError(`Error en la macro ${i + 1}: ${e.message}.`);
      throw e;
    }
  });
  const table = image.subarray(OFFSETS.macros, OFFSETS.macros + MACRO_WORDS * 2), last = MACRO_WORDS - 1;
  let next = NUM_MACROS; // primero va el índice y después los textos, cada uno terminado en cero
  data.forEach((strokes, i) => {
    const start = strokes.length ? next : last;
    table[i * 2] = start & 0xff; table[i * 2 + 1] = start >> 8;
    if (!strokes.length) return;
    next += strokes.length / 2 + 1;
    if (next >= MACRO_WORDS) throw new LayoutError("Las macros ocupan demasiado. Acorta alguna.");
    table.set([...strokes, 0, 0], start * 2);
  });
  table.set([0, 0], last * 2);
}
