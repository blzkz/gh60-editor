// Imita un teclado con QMK/VIA (quantum/via.c) con la interfaz de WebHID.
import { KEYMAP_BYTES, defaultLayout, toKeymap } from "../web/core/layout.js";

export class FakeKeyboard extends EventTarget {
  vendorId = 0x4335; productId = 0x0001; opened = false; writes = 0;
  collections = [{ usagePage: 0xff60, usage: 0x61 }];
  constructor({ layers = 5, macroSize = 283, silent = false, denied = false } = {}) {
    super();
    Object.assign(this, { layers, silent, denied });
    this.keymap = toKeymap(defaultLayout());
    this.macros = new Uint8Array(macroSize);
  }
  async open() { if (this.denied) throw new Error("Failed to open the device."); this.opened = true; }
  async close() { this.opened = false; }
  async sendReport(id, data) {
    if (id !== 0 || data.length !== 32) throw new Error("informe mal formado");
    if (!this.opened) throw new Error("cerrado");
    const r = Uint8Array.from(data), at = r[1] << 8 | r[2], n = r[3];
    const get = (mem) => { if (n > 28) throw new Error("demasiado"); r.set(mem.slice(at, at + n), 4); };
    const set = (mem) => { if (n > 28) throw new Error("demasiado"); mem.set(r.slice(4, 4 + Math.min(n, mem.length - at)), at); this.writes++; };
    if (r[0] === 0x01) { r[1] = 0; r[2] = 12; }
    else if (r[0] === 0x02 && r[1] === 0x04) r.set([0, 0, 0, 1], 2);
    else if (r[0] === 0x0c) r[1] = 16;
    else if (r[0] === 0x0d) { r[1] = this.macros.length >> 8; r[2] = this.macros.length & 0xff; }
    else if (r[0] === 0x0e) get(this.macros);
    else if (r[0] === 0x0f) set(this.macros);
    else if (r[0] === 0x11) r[1] = this.layers;
    else if (r[0] === 0x12) get(this.keymap);
    else if (r[0] === 0x13) set(this.keymap);
    else r[0] = 0xff;
    if (this.silent) return;
    setTimeout(() => this.dispatchEvent(Object.assign(new Event("inputreport"), { data: new DataView(r.buffer) })), 0);
  }
}
export { KEYMAP_BYTES };

/** Escribe una macro como lo hace send_string() en QMK: devuelve las pulsaciones [tecla, modificadores]. */
export function play(bytes, ascii) {
  const out = [];
  let mods = 0;
  for (let i = 0; i < bytes.length && bytes[i]; i++) {
    if (bytes[i] !== 1) { const [code, shift] = ascii[String.fromCharCode(bytes[i])]; out.push([code, mods | (shift ? 2 : 0)]); continue; }
    const op = bytes[++i];
    if (op === 4) { let n = ""; while (bytes[++i] !== 124) n += String.fromCharCode(bytes[i]); out.push(["espera", +n]); continue; }
    const code = bytes[++i], bit = code >= 0xe0 ? 1 << code - 0xe0 : 0;
    if (op === 1) out.push([code, mods]); else if (op === 2) mods |= bit; else mods &= ~bit;
  }
  if (mods) throw new Error("se queda un modificador pulsado");
  return out;
}
