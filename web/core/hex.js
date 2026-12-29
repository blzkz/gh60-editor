// Lee el firmware en formato Intel HEX.
export const FLASH_LIMIT = 0x7000; // por encima está el cargador de arranque del ATmega32U4

export function readHex(text) {
  const image = new Uint8Array(FLASH_LIMIT).fill(0xff);
  let size = 0, ended = false;
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const row = /^:((?:[0-9A-F]{2})+)$/i.exec(line)?.[1].match(/../g).map((h) => parseInt(h, 16));
    if (!row || ended || row.length !== row[0] + 5 || row.reduce((a, b) => a + b) & 0xff) throw new Error("El archivo .hex está dañado.");
    const type = row[3], at = row[1] << 8 | row[2];
    if (type === 1) { ended = true; continue; }
    if (type === 3 || type === 5) continue; // dirección de inicio: no se graba
    if (type !== 0 || at + row[0] > FLASH_LIMIT) throw new Error("El firmware no es para este chip.");
    image.set(row.slice(4, -1), at);
    size = Math.max(size, at + row[0]);
  }
  if (!ended || !size) throw new Error("El archivo .hex está incompleto.");
  return image.slice(0, size);
}
