// Lee y cambia las capas del teclado en marcha, por HID, con el protocolo VIA de QMK (quantum/via.c).
import { KEYMAP_BYTES, NUM_LAYERS, NUM_MACROS } from "./layout.js";

export const HID_FILTER = { vendorId: 0x4335, productId: 0x0001, usagePage: 0xff60, usage: 0x61 };
export const FIRMWARE_VERSION = 1;
const REPORT = 32, CHUNK = 28, UNHANDLED = 0xff;
const GET_PROTOCOL = 0x01, GET_VALUE = 0x02, MACRO_COUNT = 0x0c, MACRO_SIZE = 0x0d, MACRO_GET = 0x0e, MACRO_SET = 0x0f,
  LAYER_COUNT = 0x11, KEYMAP_GET = 0x12, KEYMAP_SET = 0x13, FIRMWARE = 0x04;
const word = (n) => [n >> 8 & 0xff, n & 0xff];

export class ViaError extends Error {}
/** El sistema no deja abrir el teclado. */
export class HidAccessError extends ViaError {}
export const isKeyboard = (d) => d.vendorId === HID_FILTER.vendorId && d.productId === HID_FILTER.productId
  && d.collections.some((c) => c.usagePage === HID_FILTER.usagePage && c.usage === HID_FILTER.usage);

export class Keyboard {
  constructor(device, timeout = 3000) { this.device = device; this.timeout = timeout; this.queue = Promise.resolve(); }

  async open() {
    try { if (!this.device.opened) await this.device.open(); } catch (e) { throw new HidAccessError(e.message); }
    if (await this.word(GET_PROTOCOL) < 9) throw new ViaError("El firmware del teclado usa un protocolo demasiado antiguo.");
    const layers = (await this.command([LAYER_COUNT]))[1], macros = (await this.command([MACRO_COUNT]))[1];
    if (layers !== NUM_LAYERS || macros !== NUM_MACROS) throw new ViaError("El teclado tiene otro firmware QMK. Instala el de este editor para poder usarlo aquí.");
    const v = await this.command([GET_VALUE, FIRMWARE]);
    this.version = (v[2] << 24 | v[3] << 16 | v[4] << 8 | v[5]) >>> 0;
    this.macroSize = await this.word(MACRO_SIZE);
  }
  async close() { try { await this.device.close(); } catch { /* ya no está conectado */ } }

  /** Envía una orden y espera su respuesta. Van de una en una: el teclado no las numera. */
  command(bytes) {
    const run = () => new Promise((resolve, reject) => {
      const done = (fn, value) => { clearTimeout(timer); this.device.removeEventListener("inputreport", listen); fn(value); };
      const timer = setTimeout(() => done(reject, new ViaError("El teclado no responde.")), this.timeout);
      const listen = (e) => {
        const r = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);
        if (r[0] === UNHANDLED) done(reject, new ViaError("El teclado no conoce esa orden."));
        // La respuesta repite la orden; así se descartan las que hayan llegado tarde.
        else if (bytes.slice(0, 4).every((b, i) => b === r[i] || i >= echo)) done(resolve, r);
      };
      const echo = [KEYMAP_GET, KEYMAP_SET, MACRO_GET, MACRO_SET].includes(bytes[0]) ? 4 : bytes[0] === GET_VALUE ? 2 : 1;
      this.device.addEventListener("inputreport", listen);
      const report = new Uint8Array(REPORT);
      report.set(bytes);
      this.device.sendReport(0, report).catch((e) => done(reject, new ViaError(e.message)));
    });
    const result = this.queue.then(run);
    this.queue = result.catch(() => {});
    return result;
  }
  async word(command) { const r = await this.command([command]); return r[1] << 8 | r[2]; }

  async read(command, size) {
    const out = new Uint8Array(size);
    for (let at = 0; at < size; at += CHUNK) {
      const n = Math.min(CHUNK, size - at);
      out.set((await this.command([command, ...word(at), n])).subarray(4, 4 + n), at);
    }
    return out;
  }
  readKeymap() { return this.read(KEYMAP_GET, KEYMAP_BYTES); }
  readMacros() { return this.read(MACRO_GET, this.macroSize); }

  /** Escribe solo lo que cambia respecto a `current` y comprueba que ha quedado bien. */
  async write(set, get, current, next) {
    for (let at = 0; at < next.length; at += CHUNK) {
      const chunk = next.subarray(at, at + CHUNK);
      if (chunk.every((b, i) => b === current[at + i])) continue;
      await this.command([set, ...word(at), chunk.length, ...chunk]);
      const back = (await this.command([get, ...word(at), chunk.length])).subarray(4, 4 + chunk.length);
      if (!chunk.every((b, i) => b === back[i])) throw new ViaError("El teclado no ha guardado bien el cambio.");
      current.set(chunk, at);
    }
  }
  writeKeymap(current, next) { return this.write(KEYMAP_SET, KEYMAP_GET, current, next); }
  async writeMacros(current, next) {
    if (next.every((b, i) => b === current[i])) return;
    // El último byte distinto de cero impide que una macro se ejecute a medio escribir.
    const last = next.length - 1;
    await this.command([MACRO_SET, ...word(last), 1, 0xff]);
    current[last] = 0xff;
    const body = Uint8Array.from(next); body[last] = 0xff;
    await this.write(MACRO_SET, MACRO_GET, current, body);
    await this.command([MACRO_SET, ...word(last), 1, 0]);
    current[last] = 0;
  }
}
