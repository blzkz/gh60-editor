import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import * as fw from "../web/core/firmware.js";
import { parse, translate } from "../web/core/macros.js";
import { KEYS } from "../web/core/catalog.js";
import { Bootloader, DfuError, flash } from "../web/core/dfu.js";
import { FakeChip } from "./fake-chip.js";

const text = (path) => readFile(new URL(path, import.meta.url), "utf8");
const base = fw.readHex(await text("../web/firmware/gh60-base.hex"));
// Generado con EasyAVR 3.06.02 original; los caracteres españoles, contrastados con xkbcli.
const reference = JSON.parse(await text("fixtures/reference.json"));

test("el firmware es idéntico al de EasyAVR", () => {
  for (const { name, layout, sha256 } of reference.layouts) {
    const hex = fw.writeHex(fw.generate(layout, base));
    assert.equal(createHash("sha256").update(hex).digest("hex"), sha256, name);
  }
});
test("mismos avisos que la referencia", () => {
  for (const { name, layout, warnings } of reference.layouts) assert.deepEqual(fw.warnings(fw.normalize(layout)), warnings, name);
});
test("la plantilla coincide con la referencia y no tiene avisos", () => {
  assert.deepEqual(fw.normalize(fw.defaultLayout()), fw.normalize(reference.layouts[0].layout));
  assert.deepEqual(fw.warnings(fw.defaultLayout()), []);
  assert.equal(KEYS.length, 62);
});
test("macros en español", () => {
  for (const [char, strokes] of Object.entries(reference.spanish)) assert.deepEqual(parse(translate(char, "es")), strokes, char);
  assert.equal(translate("$CTRL(c)$WAIT(200)a/b${ENTER}$$(x)", "es"), "$CTRL(c)$WAIT(200)a&b${ENTER}$$$SHIFT(8)x$SHIFT(9)");
});
test("macros con errores", () => {
  for (const t of ["$CTRL(a", "$NADA(a)", "${NADA}", "5 $", "$WAIT(300)", "漢", "${constructor}"]) assert.throws(() => parse(t), t);
});
test("rechaza distribuciones no válidas", () => {
  const edits = [(l) => { l.board = "satan"; }, (l) => { l.layers.pop(); }, (l) => { l.layers[0].keys["9,9"] = fw.key(fw.H + "A"); },
    (l) => { l.layers[0].keys["1,1"] = fw.key("toString"); }, (l) => { l.layers[0].keys["1,1"] = fw.key(fw.H + "A", "tap", fw.H + "B"); },
    (l) => { l.layers[0].keys["2,0"] = fw.key(fw.S + "FN1", "tap", fw.H + "F24"); }, (l) => { l.macros[0].text = "$CTRL(a"; }, (l) => { l.macros[0].text = "a".repeat(3000); }];
  for (const edit of edits) { const l = fw.defaultLayout(); edit(l); assert.throws(() => fw.generate(l, base), fw.LayoutError); }
});
test("detecta un .hex dañado", async () => {
  const hex = await text("../web/firmware/gh60-base.hex");
  assert.throws(() => fw.readHex(hex.replace("0", "1")));
  assert.throws(() => fw.readHex(hex.slice(0, 5000)));
});

const image = fw.generate(fw.defaultLayout(), base);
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
