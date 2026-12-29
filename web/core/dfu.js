// Graba el ATmega32U4 a través de su cargador Atmel DFU, usando WebUSB.
// Protocolo: documento 7618 de Atmel; secuencia equivalente a la de dfu-programmer 1.1.0.
import { FLASH_LIMIT } from "./firmware.js";

export const USB_FILTER = { vendorId: 0x03eb, productId: 0x2ff4 };
const DNLOAD = 1, UPLOAD = 2, GETSTATUS = 3, CLRSTATUS = 4, ABORT = 6;
const OK = 0, ERR_NOTDONE = 9, DNBUSY = 4, IDLE = 2, PAGE = 128, BLOCK = 0x400;
const word = (n) => [n >> 8 & 0xff, n & 0xff];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class DfuError extends Error {}
/** El sistema no deja abrir el dispositivo (permiso udev en Linux, driver en Windows). */
export class AccessError extends DfuError {}

function limit(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no(new DfuError("El teclado no responde.")), ms); })])
    .finally(() => clearTimeout(timer));
}

export class Bootloader {
  constructor(device) { this.device = device; this.block = 0; }

  async open() {
    if (this.device.vendorId !== USB_FILTER.vendorId || this.device.productId !== USB_FILTER.productId) throw new DfuError("Ese dispositivo no es el teclado en modo grabación.");
    try {
      if (!this.device.opened) await this.device.open();
      if (!this.device.configuration) await this.device.selectConfiguration(1);
      await this.device.claimInterface(0);
    } catch (e) { throw new AccessError(e.message); }
    await this.idle();
  }
  async close() { try { await this.device.close(); } catch { /* ya no está conectado */ } }

  setup(request, value) { return { requestType: "class", recipient: "interface", request, value: value & 0xffff, index: 0 }; }
  async out(request, data = [], value = 0, ms = 20000) {
    const bytes = Uint8Array.from(data);
    const r = await limit(this.device.controlTransferOut(this.setup(request, value), ...(bytes.length ? [bytes] : [])), ms);
    if (r.status !== "ok" || r.bytesWritten !== bytes.length) throw new DfuError("El chip ha rechazado la orden.");
  }
  async in(request, length, value = 0) {
    const r = await limit(this.device.controlTransferIn(this.setup(request, value), length), 20000);
    if (r.status !== "ok" || r.data.byteLength !== length) throw new DfuError("El chip no ha enviado los datos pedidos.");
    return new Uint8Array(r.data.buffer, r.data.byteOffset, length);
  }
  async status() { const s = await this.in(GETSTATUS, 6); return { status: s[0], state: s[4] }; }
  async idle() {
    for (let i = 0; i < 6; i++) {
      const s = await this.status();
      if (s.status === OK && s.state === IDLE) return;
      await this.out(s.status !== OK || s.state === 10 ? CLRSTATUS : ABORT);
    }
    throw new DfuError("El chip no queda en reposo.");
  }
  async command(data) {
    await this.out(DNLOAD, data, this.block++);
    const s = await this.status();
    if (s.status !== OK) { await this.idle(); throw new DfuError(`El chip ha devuelto el error ${s.status}.`); }
  }

  async version() { await this.command([5, 0, 0]); return (await this.in(UPLOAD, 1, this.block++))[0]; }

  async read(length, progress = () => {}) {
    const out = new Uint8Array(length);
    await this.command([6, 3, 0, 0]);
    for (let a = 0; a < length; a += BLOCK) {
      const end = Math.min(a + BLOCK, length) - 1;
      await this.out(DNLOAD, [3, 0, ...word(a), ...word(end)], this.block++);
      out.set(await this.in(UPLOAD, end - a + 1, this.block++), a);
      progress((end + 1) / length);
    }
    return out;
  }

  async erase() {
    await this.out(DNLOAD, [4, 0, 0xff], this.block++);
    for (const until = Date.now() + 20000; Date.now() < until;) {
      const s = await this.status();
      if (s.status === OK) return;
      if (s.status !== ERR_NOTDONE || s.state !== DNBUSY) { await this.idle(); throw new DfuError(`El borrado ha fallado (error ${s.status}).`); }
      await sleep(100);
    }
    throw new DfuError("El borrado tarda demasiado.");
  }

  async write(image, progress = () => {}) {
    if (!image.length || image.length > FLASH_LIMIT) throw new DfuError("El firmware invadiría el cargador de arranque.");
    const data = new Uint8Array(Math.ceil(image.length / PAGE) * PAGE).fill(0xff);
    data.set(image);
    await this.command([6, 3, 0, 0]);
    for (let a = 0; a < data.length; a += BLOCK) {
      const chunk = data.subarray(a, a + BLOCK), head = new Uint8Array(32);
      head.set([1, 0, ...word(a), ...word(a + chunk.length - 1)]);
      const suffix = [0, 0, 0, 0, 16, 0x44, 0x46, 0x55, 1, 0x10, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
      await this.command([...head, ...chunk, ...suffix]);
      progress((a + chunk.length) / data.length);
    }
  }

  /** Reinicia el chip hacia el firmware normal. Se corta la conexión, así que los fallos son normales. */
  async launch() {
    try { await this.out(DNLOAD, [4, 3, 0], this.block++, 3000); await this.out(DNLOAD, [], this.block++, 3000); } catch { /* reiniciando */ }
  }
}

/** Proceso completo. No borra nada hasta comprobar que el chip responde. */
export async function flash(device, image, log) {
  if (!image.length || image.length > FLASH_LIMIT) throw new DfuError("El firmware no tiene un tamaño válido.");
  const boot = new Bootloader(device);
  try {
    log("Comprobando la conexión");
    await boot.open();
    log(`Cargador de arranque versión 0x${(await boot.version()).toString(16)}`);
    for (let attempt = 1; ; attempt++) {
      try {
        log("Borrando"); await boot.erase();
        log("Grabando"); await boot.write(image, (p) => log("Grabando", p));
        log("Verificando");
        const back = await boot.read(image.length, (p) => log("Verificando", p));
        const at = image.findIndex((b, i) => b !== back[i]);
        if (at >= 0) throw new DfuError(`Lo grabado no coincide en 0x${at.toString(16)}.`);
        break;
      } catch (e) {
        if (attempt === 2 || !device.opened) throw e;
        log(`${e.message} Se repite desde el borrado`);
        await boot.idle();
      }
    }
    log("Arrancando el teclado");
    await boot.launch();
  } finally { await boot.close(); }
}
