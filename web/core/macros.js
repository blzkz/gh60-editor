// Convierte el texto de las macros en pulsaciones del firmware EasyAVR.
import { CHARS } from "./tables.js";

export class MacroError extends Error {}

/* ---------- distribución española (Linux / Windows) ----------
 * El firmware escribe posiciones de tecla US. Con el sistema en español, "ñ" es la
 * posición de ";" y "@" es AltGr+2, así que se traduce antes de generar. */
const ALTGR = { "\\": "`", "|": "1", "@": "2", "#": "3", "€": "e", "[": "[", "]": "]", "{": "'", "}": "\\" };
const ES = {
  "ñ": ";", "Ñ": ":", "ç": "\\", "Ç": "|", "º": "`", "ª": "~", '"': "@", "·": "#", "&": "^",
  "/": "&", "(": "$SHIFT(8)", ")": "$SHIFT(9)", "=": "$SHIFT(0)", "'": "-", "?": "_",
  "¡": "=", "¿": "+", "+": "]", "*": "}", ";": "<", ":": ">", "-": "/", "_": "?",
  "<": "${NON_US_BACKSLASH}", ">": "$SHIFT(${NON_US_BACKSLASH})", "~": "$RALT(4)",
  // Teclas muertas: hace falta un espacio detrás para que salga el signo suelto.
  "`": "[ ", "^": "{ ", "´": "' ", "¨": '" ',
};
for (const [c, k] of Object.entries(ALTGR)) ES[c] = `$RALT(${k})`;
for (const [dead, accented] of [["'", "áéíóúÁÉÍÓÚ"], ["[", "àèìòùÀÈÌÒÙ"], ['"', "äëïöüÄËÏÖÜ"], ["{", "âêîôûÂÊÎÔÛ"]]) {
  [...accented].forEach((c, i) => { ES[c] = dead + "aeiouAEIOU"[i]; });
}
const TOKEN = /\$\$|\$\{\w+\}|\$WAIT\(\d+\)|\$\w+\(/iy;

export function translate(text, legends) {
  if (legends !== "es") return text;
  let out = "", depth = 0;
  for (let i = 0; i < text.length;) {
    TOKEN.lastIndex = i;
    const m = TOKEN.exec(text);
    if (m) {
      if (m[0].endsWith("(")) depth++;
      out += m[0]; i += m[0].length;
      continue;
    }
    const c = String.fromCodePoint(text.codePointAt(i));
    if (c === ")" && depth) { depth--; out += c; } else out += ES[c] ?? c;
    i += c.length;
  }
  return out;
}

/* ---------- lenguaje de macros de EasyAVR ---------- */
const MODS = { CTRL: 1, LCTRL: 1, SHIFT: 2, LSHIFT: 2, ALT: 4, OPTION: 4, LALT: 4, GUI: 8, WIN: 8, COMMAND: 8,
  META: 8, LGUI: 8, LWIN: 8, RCTRL: 16, RSHIFT: 32, ALTGR: 64, RALT: 64, RGUI: 128, RWIN: 128 };
const KEYPAD = { "/": "KPSLA", "*": "KPAST", "-": "KPMIN", "+": "KPPLS", "\n": "KPENT", ".": "KPDOT" };
for (const d of "0123456789") KEYPAD[d] = "KP" + d;
const has = (o, k) => Object.hasOwn(o, k);

// Los códigos Alt de Windows, como $ALT(130), van con el teclado numérico.
function isAltCode(text, mods) {
  const alt = mods === MODS.LALT || mods === MODS.RALT;
  if (/^\+[0-9a-f]{1,4}$/i.test(text) || /^0?[0-9]{2,3}$/.test(text)) return alt;
  return /^[1-9]$/.test(text) && mods === MODS.LALT;
}

function emit(mods, name) {
  if (!has(CHARS, name)) throw new MacroError(`no se puede escribir «${name}»`);
  const [code, shift] = CHARS[name];
  return [code, shift && !(mods & (MODS.LSHIFT | MODS.RSHIFT)) ? mods | MODS.SHIFT : mods];
}

export function parse(text, mods = 0) {
  const data = [], keypad = isAltCode(text, mods), chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    let c = chars[i];
    if (c !== "$") {
      if (keypad && has(KEYPAD, c)) c = KEYPAD[c];
      data.push(...emit(mods, c));
      continue;
    }
    if (chars[i + 1] === "$") { data.push(...emit(mods, "$")); i++; continue; }
    const m = /^\$(?:\{(\w+)\}|(\w+)\()/.exec(chars.slice(i, i + 40).join(""));
    if (!m) throw new MacroError("hay un «$» suelto; para escribir ese signo pon «$$»");
    i += m[0].length;
    if (m[1]) { data.push(...emit(mods, m[1].toUpperCase())); i--; continue; }
    const name = m[2].toUpperCase();
    let inner = "", depth = 1;
    for (; i < chars.length; i++) {
      if (chars[i] === "(") depth++;
      if (chars[i] === ")" && --depth === 0) break;
      inner += chars[i];
    }
    if (depth) throw new MacroError(`falta cerrar el paréntesis de «$${name}(»`);
    if (name === "WAIT") {
      if (!/^\d+$/.test(inner) || +inner > 255) throw new MacroError("$WAIT necesita un número entre 0 y 255");
      data.push(1, +inner);
    } else if (has(MODS, name)) data.push(...parse(inner, mods | MODS[name]));
    else throw new MacroError(`no existe la orden «$${name}()»`);
  }
  if (mods && !data.length) data.push(0, mods);
  return data;
}
