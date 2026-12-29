// Convierte el texto de las macros en pulsaciones, y estas en el formato de macros de QMK/VIA (y al revés).
import { CHARS } from "./tables.js";

export class MacroError extends Error {}

/* ---------- distribución española (Linux / Windows) ----------
 * El teclado envía posiciones de tecla US. Con el sistema en español, "ñ" es la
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

/* ---------- lenguaje de macros ----------
 * El resultado es una lista de parejas: [tecla, modificadores] o [1, milisegundos] para las esperas. */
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
      if (!/^\d+$/.test(inner) || +inner > 9999) throw new MacroError("$WAIT necesita un número entre 0 y 9999 milisegundos");
      data.push(1, +inner);
    } else if (has(MODS, name)) data.push(...parse(inner, mods | MODS[name]));
    else throw new MacroError(`no existe la orden «$${name}()»`);
  }
  if (mods && !data.length) data.push(0, mods);
  return data;
}

/* ---------- formato de QMK ----------
 * Texto ASCII tal cual; para lo demás, 1 + (1 pulsar y soltar, 2 mantener, 3 soltar) + tecla, o 1 4 "200|" para esperar. */
const ASCII = {};
for (const [c, [code, shift]] of Object.entries(CHARS)) if (c.length === 1) ASCII[code + (shift ? "s" : "")] ??= c;
const NAMED = {};
for (const [name, [code, shift]] of Object.entries(CHARS)) if (name.length > 1 && !shift) NAMED[code] ??= name;

export function encodeMacro(macro, legends) {
  if (macro.raw) return [...macro.raw];
  const strokes = parse(translate(macro.text, legends)), out = [];
  let held = 0;
  const hold = (mods) => {
    for (let i = 0; i < 8; i++) if (held & ~mods & 1 << i) out.push(1, 3, 0xe0 + i);
    for (let i = 0; i < 8; i++) if (mods & ~held & 1 << i) out.push(1, 2, 0xe0 + i);
    held = mods;
  };
  for (let i = 0; i < strokes.length; i += 2) {
    const [code, mods] = [strokes[i], strokes[i + 1]];
    if (code === 1) { hold(0); out.push(1, 4, ...[...`${mods}|`].map((c) => c.charCodeAt(0))); continue; }
    const c = mods === 0 ? ASCII[code] : mods === MODS.LSHIFT ? ASCII[code + "s"] : null;
    if (c) { hold(0); out.push(c.charCodeAt(0)); continue; }
    hold(mods);
    if (code) out.push(1, 1, code); else hold(0);
  }
  hold(0);
  return out;
}

export function encodeMacros(macros, legends, size) {
  const out = macros.flatMap((m, i) => {
    try { return [...encodeMacro(m, legends), 0]; } catch (e) {
      if (e instanceof MacroError) throw new MacroError(`Error en la macro ${i + 1}: ${e.message}.`);
      throw e;
    }
  });
  if (out.length > size) throw new MacroError(`Las macros ocupan ${out.length} bytes y en el teclado caben ${size}. Acorta alguna.`);
  return Uint8Array.from({ length: size }, (_, i) => out[i] ?? 0);
}

/** Separa la memoria de macros. `known` son las de este equipo: si dicen lo mismo, se conserva su texto. */
export function decodeMacros(bytes, legends, known) {
  const parts = [[]];
  for (const b of bytes) if (b) parts.at(-1).push(b); else parts.push([]);
  return known.map((mine, i) => {
    const raw = parts[i] || [], same = (m) => { try { return String(encodeMacro(m, legends)) === String(raw); } catch { return false; } };
    if (same(mine)) return mine;
    const text = toText(raw, legends);
    return text !== null && same({ text }) ? { name: mine.name, text } : { name: mine.name, text: "", raw };
  });
}

function toStrokes(raw) {
  const out = [];
  let mods = 0, used = true;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] !== 1) {
      const e = CHARS[String.fromCharCode(raw[i])];
      if (!e) return null;
      out.push([e[0], mods | (e[1] ? MODS.SHIFT : 0)]); used = true;
      continue;
    }
    const op = raw[++i];
    if (op === 4) {
      const end = raw.indexOf(124, i), n = String.fromCharCode(...raw.slice(i + 1, end));
      if (end < 0 || !/^\d+$/.test(n)) return null;
      out.push([1, +n]); i = end;
      continue;
    }
    const code = raw[++i], bit = code >= 0xe0 && code <= 0xe7 ? 1 << code - 0xe0 : 0;
    if (op === 1 && !bit) { out.push([code, mods]); used = true; }
    else if (op === 2 && bit) { mods |= bit; used = false; }
    else if (op === 3 && bit) { if (!used) { out.push([0, mods]); used = true; } mods &= ~bit; }
    else return null;
  }
  return out;
}

const dictionaries = {};
function dictionary(legends) { // pulsaciones -> carácter, las secuencias largas primero (teclas muertas)
  return dictionaries[legends] ??= [...new Set([..." !\"#%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~\n\t",
    ...(legends === "es" ? Object.keys(ES) : [])])]
    .map((c) => { const p = parse(translate(c, legends)); return [c, Array.from({ length: p.length / 2 }, (_, i) => `${p[i * 2]},${p[i * 2 + 1]}`)]; })
    .concat([["$$", [`${CHARS.$[0]},2`]]]).sort((a, b) => b[1].length - a[1].length);
}
function toText(raw, legends) {
  const strokes = toStrokes(raw);
  if (!strokes) return null;
  const build = (list) => {
    let out = "";
    for (let i = 0; i < list.length;) {
      const [code, mods] = list[i];
      if (code === 1) { out += `$WAIT(${mods})`; i++; continue; }
      const hit = dictionary(legends).find(([, seq]) => seq.every((s, j) => String(list[i + j]) === s));
      if (hit) { out += hit[0]; i += hit[1].length; continue; }
      if (!mods) {
        if (code && !NAMED[code]) return null;
        out += code ? `\${${NAMED[code]}}` : ""; i++;
        continue;
      }
      const [name, bit] = [["CTRL", 1], ["ALT", 4], ["GUI", 8], ["RCTRL", 16], ["RALT", 64], ["RGUI", 128], ["RSHIFT", 32], ["SHIFT", 2]].find((m) => mods & m[1]);
      let j = i;
      while (j < list.length && list[j][0] !== 1 && list[j][1] & bit) j++;
      const inner = build(list.slice(i, j).map(([c, m]) => [c, m & ~bit]));
      if (inner === null) return null;
      out += `$${name}(${inner})`; i = j;
    }
    return out;
  };
  return build(strokes);
}
