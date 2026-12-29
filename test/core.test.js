import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as la from "../web/core/layout.js";
import { MacroError, decodeMacros, encodeMacro, encodeMacros, parse, translate } from "../web/core/macros.js";
import { KEYS } from "../web/core/catalog.js";
import { CHARS, KEYCODES } from "../web/core/tables.js";
import { readHex } from "../web/core/hex.js";
import { Bootloader, DfuError, flash } from "../web/core/dfu.js";
import { HidAccessError, Keyboard, ViaError, isKeyboard } from "../web/core/via.js";
import { QMK_VERSION, VERSION } from "../web/version.js";
import { FakeChip } from "./fake-chip.js";
import { FakeKeyboard, play } from "./fake-keyboard.js";

const text = (path) => readFile(new URL(path, import.meta.url), "utf8");
const image = readHex(await text("../web/firmware/gh60-qmk.hex"));
const { spanish } = JSON.parse(await text("fixtures/spanish.json"));
const { H, S, key } = la, BLANK = Array.from({ length: 16 }, () => ({ name: "", text: "" }));

test("la versión que se muestra es la del paquete", async () => {
  assert.equal(JSON.parse(await text("../package.json")).version, VERSION);
  assert.ok((await text("../.github/workflows/firmware.yml")).includes(`QMK_VERSION: ${QMK_VERSION}\n`));
});

/* ---------- distribución y códigos de QMK ---------- */
test("el firmware compilado lleva dentro la misma plantilla que la app", () => {
  // QMK guarda las capas 0 y 1 seguidas, en palabras de 16 bits, primero el byte bajo.
  const bytes = la.toKeymap(la.defaultLayout()).slice(0, 280), swapped = bytes.map((_, i) => bytes[i ^ 1]);
  const at = image.findIndex((_, i) => swapped.every((b, j) => b === image[i + j]));
  assert.ok(at > 0, "no se encuentra");
});
test("los 65536 códigos de QMK sobreviven a leerlos y escribirlos", () => {
  for (let n = 0; n < 0x10000; n++) if (la.encode(la.decode(n)) !== n) assert.equal(la.encode(la.decode(n)), n);
});
test("códigos de las funciones combinadas", () => {
  const cases = [[key(S + "FN1", "tap", H + "CAPS_LOCK"), 0x4139], [key(S + "FN2"), 0x5222], [key(S + "FN3", "toggle"), 0x5263],
    [key(S + "FN4", "sticky"), 0x5284], [key(S + "FN1", "lockable"), 0x52c1], [key(H + "LEFT_CONTROL", "tap", H + "ESCAPE"), 0x2129],
    [key(H + "RIGHT_ALT", "sticky"), 0x52b4], [key(H + "C", "normal", null, ["L_Ctrl", "L_Shift"]), 0x0306],
    [key(H + "4_AND_DOLLAR", "normal", null, ["R_Alt"]), 0x1421], [key(la.BOOT), 0x7c00], [key(S + "M16"), 0x770f], [null, 1], [key("0"), 0]];
  for (const [k, n] of cases) { assert.equal(la.encode(k), n); assert.deepEqual(la.decode(n), k); }
});
test("leer lo escrito devuelve las mismas capas", () => {
  const l = la.defaultLayout();
  l.layers[4].keys["4,13"] = key("QK_5C10"); l.layers[0].keys["1,1"] = key("0");
  const read = la.fromKeymap(la.toKeymap(l));
  l.layers.forEach((x, n) => assert.deepEqual(Object.entries(read[n]).sort(), Object.entries(x.keys).sort()));
  const other = new Uint8Array(la.KEYMAP_BYTES).fill(7), kept = la.toKeymap(l, other);
  assert.equal(kept[(4 * 14 + 3) * 2], 7); // posición sin tecla en esta placa
});
test("la plantilla es válida y no tiene avisos", () => {
  assert.deepEqual(la.normalize(la.defaultLayout()), la.defaultLayout());
  assert.deepEqual(la.warnings(la.defaultLayout()), []);
  assert.equal(KEYS.length, 62);
});
test("acepta distribuciones de la versión 0.9 y adapta lo que ya no existe", () => {
  const l = la.defaultLayout();
  while (l.layers.length < 10) l.layers.push({ name: "x", keys: {} });
  l.layers[0].keys["1,1"] = key(H + "A", "rapid"); l.layers[0].keys["1,2"] = key(H + "B", "normal", null, ["L_Ctrl", "R_Alt"]);
  const n = la.normalize(l);
  assert.equal(n.layers.length, 5); assert.equal(n.layers[0].keys["1,1"].mode, "normal"); assert.deepEqual(n.layers[0].keys["1,2"].mods, ["R_Alt"]);
  l.layers[7].keys["1,1"] = key(H + "A"); assert.throws(() => la.normalize(l), la.LayoutError);
});
test("rechaza distribuciones no válidas", () => {
  const edits = [(l) => { l.board = "satan"; }, (l) => { l.layers.pop(); }, (l) => { l.layers[0].keys["9,9"] = key(H + "A"); },
    (l) => { l.layers[0].keys["1,1"] = key("toString"); }, (l) => { l.layers[0].keys["2,0"] = key(S + "FN1", "tap", S + "M1"); },
    (l) => { l.layers[0].keys["2,0"] = key(S + "FN9"); }, (l) => { l.macros[0].raw = [0, 300]; }];
  for (const edit of edits) { const l = la.defaultLayout(); edit(l); assert.throws(() => la.normalize(l), la.LayoutError); }
});

/* ---------- macros ---------- */
const TEXTS = ["¡Hola, España! ñÑçÇ", "a@b.es {x} [y] \\ | #€~", "$CTRL(c)$WAIT(200)$CTRL($ALT(${DEL}))", "áéíóú ÀÈ ü ê ´`^¨",
  "$$5 (50%) = 1/2 + 3*4 <>;:_-?¿'\"", "línea 1\nlínea 2\t.", "$ALT(130)$GUI()", "${F5}${NON_US_BACKSLASH}${KP7}", "$SHIFT(hola)$RALT(e)", "${MUTE}$WAIT(1500)"];
test("macros en español", () => {
  for (const [char, strokes] of Object.entries(spanish)) assert.deepEqual(parse(translate(char, "es")), strokes, char);
});
test("QMK escribe exactamente las pulsaciones pedidas", () => {
  for (const legends of ["es", "us"]) for (const t of [...TEXTS, ...(legends === "es" ? Object.keys(spanish) : [])]) {
    if (legends === "us" && /[^\x00-\x7f]/.test(t)) continue;
    const s = parse(translate(t, legends)), want = Array.from({ length: s.length / 2 }, (_, i) => (s[i * 2] === 1 ? ["espera", s[i * 2 + 1]] : [s[i * 2], s[i * 2 + 1]]));
    const got = play(encodeMacro({ text: t }, legends), CHARS);
    assert.deepEqual(got, want.filter((x) => x[0] !== 0), t);
  }
});
test("las macros leídas del teclado vuelven a ser texto", () => {
  for (const t of [...TEXTS, ...Object.keys(spanish).filter((c) => c !== "$")]) {
    const bytes = encodeMacros([{ text: t }, ...BLANK.slice(1)], "es", 283), [m] = decodeMacros(bytes, "es", BLANK);
    assert.ok(!m.raw, t); assert.deepEqual(encodeMacros([m, ...BLANK.slice(1)], "es", 283), bytes, t);
  }
  assert.equal(decodeMacros(encodeMacros([{ text: TEXTS[0] }, ...BLANK.slice(1)], "es", 283), "es", BLANK)[0].text, TEXTS[0]);
  assert.equal(decodeMacros(encodeMacros([{ text: TEXTS[2] }, ...BLANK.slice(1)], "es", 283), "es", BLANK)[0].text, TEXTS[2]);
});
test("una macro hecha con otro programa se conserva intacta", () => {
  const raw = [1, 2, 0x04, 1, 3, 0x04, 0x41], bytes = Uint8Array.from({ length: 283 }, (_, i) => raw[i] ?? 0), read = decodeMacros(bytes, "es", BLANK);
  assert.deepEqual(read[0].raw, raw); assert.deepEqual(encodeMacros(read, "es", 283), bytes);
});
test("macros con errores", () => {
  for (const t of ["$CTRL(a", "$NADA(a)", "${NADA}", "5 $", "$WAIT(10000)", "漢", "${constructor}"]) assert.throws(() => parse(t), MacroError);
  assert.throws(() => encodeMacros([{ text: "a".repeat(300) }, ...BLANK.slice(1)], "es", 283), /caben 283/);
});

/* ---------- teclado en marcha ---------- */
test("lee el teclado y escribe solo lo que cambia", async () => {
  const hid = new FakeKeyboard(), kb = new Keyboard(hid);
  await kb.open();
  assert.equal(kb.version, 1); assert.equal(kb.macroSize, 283);
  const keymap = await kb.readKeymap(), macros = await kb.readMacros(), l = la.defaultLayout();
  assert.deepEqual(keymap, la.toKeymap(l));
  l.layers[1].keys["2,1"] = key(H + "F5"); l.macros[0].text = "¡Hola!";
  await kb.writeKeymap(keymap, la.toKeymap(l, keymap));
  assert.equal(hid.writes, 1); assert.deepEqual(hid.keymap, la.toKeymap(l)); assert.deepEqual(keymap, hid.keymap);
  await kb.writeMacros(macros, encodeMacros(l.macros, "es", 283));
  assert.deepEqual(hid.macros, encodeMacros(l.macros, "es", 283)); assert.equal(hid.macros[282], 0); assert.deepEqual(macros, hid.macros);
});
test("varias órdenes a la vez no se mezclan", async () => {
  const kb = new Keyboard(new FakeKeyboard()); await kb.open();
  const [a, b] = await Promise.all([kb.readKeymap(), kb.readKeymap()]);
  assert.deepEqual(a, b);
});
test("rechaza teclados con otro firmware, sin permiso o que no responden", async () => {
  await assert.rejects(new Keyboard(new FakeKeyboard({ layers: 4 })).open(), ViaError);
  await assert.rejects(new Keyboard(new FakeKeyboard({ denied: true })).open(), HidAccessError);
  await assert.rejects(new Keyboard(new FakeKeyboard({ silent: true }), 50).open(), /no responde/);
  assert.ok(!isKeyboard(Object.assign(new FakeKeyboard(), { vendorId: 0x03eb })));
});

/* ---------- instalar el firmware ---------- */
test("detecta un .hex dañado", async () => {
  const hex = await text("../web/firmware/gh60-qmk.hex");
  assert.throws(() => readHex(hex.replace("0", "1")));
  assert.throws(() => readHex(hex.slice(0, 5000)));
  assert.ok(image.length > 10000 && image.length <= 0x7000);
});
test("graba, verifica y arranca", async () => {
  const chip = new FakeChip();
  await flash(chip, image, () => {});
  assert.deepEqual(chip.flash.slice(0, image.length), image);
  assert.ok(chip.flash.slice(0x7000).every((b) => b === 0xb0), "el cargador de arranque no se toca");
  assert.deepEqual(chip.commands, ["version", "erase", "write", "read", "launch"]);
  assert.equal(chip.opened, false);
});
test("el chip protegido no se puede leer antes de borrar, y se recupera", async () => {
  const chip = new FakeChip(), boot = new Bootloader(chip);
  await boot.open();
  await assert.rejects(boot.read(1024), DfuError);
  await boot.idle();
  assert.equal(await boot.version(), 0);
});
test("no borra si el chip no responde a la versión", async () => {
  const chip = new FakeChip({ failVersion: true });
  await assert.rejects(flash(chip, image, () => {}));
  assert.ok(!chip.commands.includes("erase"));
});
test("reintenta una vez si la verificación falla", async () => {
  const once = new FakeChip({ corrupt: 1 });
  await flash(once, image, () => {});
  assert.equal(once.commands.filter((c) => c === "erase").length, 2);
  const always = new FakeChip({ corrupt: 9 });
  await assert.rejects(flash(always, image, () => {}), /no coincide/);
  assert.ok(!always.commands.includes("launch"));
});
test("nunca escribe sobre el cargador de arranque", async () => {
  const chip = new FakeChip();
  await assert.rejects(flash(chip, new Uint8Array(0x7001), () => {}));
  assert.deepEqual(chip.commands, []);
});
test("rechaza otros dispositivos USB", async () => {
  await assert.rejects(new Bootloader(Object.assign(new FakeChip(), { productId: 0x20ff })).open(), DfuError);
});
