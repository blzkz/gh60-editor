// Imita el cargador DFU de un ATmega32U4 con la interfaz de WebUSB.
export class FakeChip {
  vendorId = 0x03eb; productId = 0x2ff4; opened = false; configuration = {};
  constructor({ failVersion = false, corrupt = 0 } = {}) {
    this.flash = new Uint8Array(0x8000).fill(0x55).fill(0xb0, 0x7000);
    Object.assign(this, { failVersion, corrupt, locked: true, state: 2, error: 0, busy: 0, reply: null, commands: [] });
  }
  async open() { this.opened = true; }
  async close() { this.opened = false; }
  async selectConfiguration() {}
  async claimInterface(n) { if (n !== 0) throw new Error("interfaz"); }
  fail(code) { this.error = code; this.state = 10; }
  note(name) { if (this.commands.at(-1) !== name) this.commands.push(name); }

  async controlTransferOut(s, data = new Uint8Array()) {
    if (s.requestType !== "class" || s.recipient !== "interface" || s.index !== 0) throw new Error("petición mal formada");
    if (s.request === 4 || s.request === 6) { this.error = 0; this.state = 2; } else if (s.request === 1) this.download(data);
    return { status: "ok", bytesWritten: data.length };
  }
  download(d) {
    const op = d.length ? `${d[0]},${d[1]}` : "", start = d[2] << 8 | d[3], end = d[4] << 8 | d[5];
    this.reply = null; this.state = 5;
    if (op === "5,0") { if (this.failVersion) return this.fail(1); this.note("version"); this.reply = [0]; }
    else if (op === "4,0" && d[2] === 0xff) { this.note("erase"); this.flash.fill(0xff, 0, 0x7000); this.locked = false; this.busy = 2; }
    else if (op === "4,3") this.launching = true;
    else if (op === "" && this.launching) this.note("launch");
    else if (this.locked) this.fail(3);
    else if (op === "6,3") { /* página de 64 KB */ }
    else if (op === "3,0") { this.note("read"); this.reply = this.flash.slice(start, end + 1); }
    else if (op === "1,0") {
      this.note("write");
      const n = end - start + 1;
      if (d.length !== 32 + n + 16 || String.fromCharCode(...d.slice(-11, -8)) !== "DFU" || d.at(-12) !== 16 || end >= 0x7000) return this.fail(8);
      for (let i = 0; i < n; i++) { if (this.flash[start + i] !== 0xff) return this.fail(6); this.flash[start + i] = d[32 + i]; }
      if (this.corrupt && start === 0) { this.corrupt--; this.flash[9] ^= 1; }
    } else this.fail(15);
  }
  async controlTransferIn(s, length) {
    let bytes;
    if (s.request === 3) {
      bytes = this.busy ? (this.busy--, [9, 0, 0, 0, 4, 0]) : [this.error, 0, 0, 0, this.state, 0];
    } else if (s.request === 2 && this.reply) { bytes = this.reply; this.reply = null; } else return { status: "stall", data: new DataView(new ArrayBuffer(0)) };
    return { status: "ok", data: new DataView(Uint8Array.from(bytes).buffer, 0, Math.min(length, bytes.length)) };
  }
}
