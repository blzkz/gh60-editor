"""Genera el firmware EasyAVR para la GH60 rev. C a partir de una distribución."""
import importlib
import io
import os
import sys
import types

from . import catalog as cat
from .macros import translate

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
VENDOR = os.path.join(ROOT, "vendor", "easyavr")
FLASH_LIMIT = 0x7000  # por encima está el cargador de arranque del ATmega32U4
NUM_LAYERS, NUM_MACROS = 10, 16

MODES = {"normal": 0x00, "toggle": 0x01, "lockable": 0x02, "sticky": 0x04, "rapid": 0x08,
         "tap": 0x80}
MODS = {"L_Ctrl": 0x01, "L_Shift": 0x02, "L_Alt": 0x04, "L_GUI": 0x08,
        "R_Ctrl": 0x10, "R_Shift": 0x20, "R_Alt": 0x40, "R_GUI": 0x80}


class LayoutError(Exception):
    """La distribución no se puede convertir en firmware."""


class _FakeWx(types.ModuleType):
    # EasyAVR solo usa wx para su ventana; aquí basta con que existan las constantes.
    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        return name


def _load_easyavr():
    if VENDOR not in sys.path:
        sys.path.insert(0, VENDOR)
    fakes = {"wx": _FakeWx("wx"), "pkg_resources": types.ModuleType("pkg_resources")}
    fakes["pkg_resources"].resource_filename = (
        lambda pkg, path: os.path.join(VENDOR, "easykeymap", path))
    saved = {n: sys.modules.get(n) for n in fakes}
    sys.modules.update(fakes)
    try:
        return tuple(importlib.import_module("easykeymap." + n) for n in
                     ("build", "userdata", "boards.gh60", "intelhex", "scancodes", "macroparse"))
    finally:
        for name, mod in saved.items():
            if mod is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = mod


build, userdata, board, intelhex, scancodes, macroparse = _load_easyavr()


def key(code, mode="normal", tap=None, mods=()):
    return {"code": code, "mode": mode, "tap": tap, "mods": list(mods)}


def default_layout():
    """Punto de partida: teclado ISO normal más una capa Fn con flechas y teclas F."""
    base = {pos: key(code) for pos, code in cat.POSITIONS.items()}
    base["2,0"] = key(cat.S + "FN1", "tap", cat.H + "CAPS_LOCK")
    base["4,12"] = key(cat.S + "FN1")
    fn = {"0,0": cat.H + "GRAVE_ACCENT_AND_TILDE", "0,13": cat.H + "DELETE",
          "1,8": cat.H + "UP_ARROW", "2,7": cat.H + "LEFT_ARROW", "2,8": cat.H + "DOWN_ARROW",
          "2,9": cat.H + "RIGHT_ARROW", "1,7": cat.H + "HOME", "1,9": cat.H + "END",
          "2,6": cat.H + "PAGE_UP", "3,7": cat.H + "PAGE_DOWN", "1,10": cat.H + "PRINT_SCREEN",
          "3,8": cat.S + "MUTE", "3,9": cat.S + "VOL_DEC", "3,10": cat.S + "VOL_INC",
          "3,11": cat.S + "PLAY_PAUSE", "3,6": cat.BOOT}
    fn.update({f"0,{i}": f"{cat.H}F{i}" for i in range(1, 13)})
    layers = [{"name": "Base", "keys": base},
              {"name": "Flechas y F", "keys": {p: key(c) for p, c in fn.items()}}]
    layers += [{"name": f"Capa {i}", "keys": {}} for i in range(2, NUM_LAYERS)]
    return {"version": 1, "board": "gh60-revc-iso", "legends": "es", "layers": layers,
            "macros": [{"name": "", "text": ""} for _ in range(NUM_MACROS)]}


def normalize(layout):
    """Valida la estructura recibida y devuelve una copia limpia."""
    def bad(msg):
        raise LayoutError(msg)
    if not isinstance(layout, dict) or layout.get("version") != 1:
        bad("El archivo no es una distribución de este editor.")
    if layout.get("board") != "gh60-revc-iso":
        bad("La distribución es de otra placa.")
    if layout.get("legends") not in ("es", "us"):
        bad("Idioma de teclas desconocido.")
    layers, macros = layout.get("layers"), layout.get("macros")
    if not isinstance(layers, list) or len(layers) != NUM_LAYERS:
        bad(f"Tiene que haber {NUM_LAYERS} capas.")
    if not isinstance(macros, list) or len(macros) != NUM_MACROS:
        bad(f"Tiene que haber {NUM_MACROS} macros.")
    out = {"version": 1, "board": layout["board"], "legends": layout["legends"],
           "layers": [], "macros": []}
    for n, layer in enumerate(layers):
        if not isinstance(layer, dict) or not isinstance(layer.get("keys"), dict):
            bad(f"La capa {n} no es válida.")
        keys = {}
        for pos, k in layer["keys"].items():
            if pos not in cat.POSITIONS or not isinstance(k, dict):
                bad(f"Tecla desconocida en la capa {n}: {pos}")
            code, mode, tap = k.get("code"), k.get("mode", "normal"), k.get("tap")
            mods = k.get("mods") or []
            if code != cat.NONE and code not in cat.LABELS:
                bad(f"Función desconocida en la capa {n}: {code}")
            if mode not in MODES or not isinstance(mods, list) or any(m not in MODS for m in mods):
                bad(f"Opciones no válidas en la capa {n}, tecla {pos}.")
            name = cat.LABELS.get(code, "Nada")
            holdable = code in cat.MODIFIERS or code in cat.FN_KEYS
            if mode in ("tap", "sticky") and not holdable:
                bad(f"«{name}» no admite ese modo: solo sirve con modificadores y teclas Fn.")
            if mode == "rapid" and not cat.is_standard(code):
                bad(f"«{name}» no admite la repetición rápida.")
            if mode in ("toggle", "lockable") and not (holdable or cat.is_standard(code)):
                bad(f"«{name}» no se puede dejar fijada.")
            if mode == "tap":
                if tap not in cat.LABELS or not (cat.is_standard(tap) or tap.startswith(cat.S + "M")
                                                 and tap[len(cat.S) + 1:].isdigit()):
                    bad(f"Falta elegir qué hace «{name}» al tocarla.")
                # El firmware guarda el toque en 7 bits y reserva 0x70-0x7F para macros.
                if cat.is_standard(tap) and scancodes.scancodes[tap].value >= 0x70:
                    bad(f"«{cat.LABELS[tap]}» no puede usarse como función de toque.")
            else:
                tap = None
            keys[pos] = key(code, mode, tap, mods)
        if n == 0:
            keys = {p: keys.get(p, key(cat.NONE)) for p in cat.POSITIONS}
        out["layers"].append({"name": str(layer.get("name") or f"Capa {n}")[:40], "keys": keys})
    for m in macros:
        if not isinstance(m, dict) or not isinstance(m.get("text", ""), str):
            bad("Hay una macro no válida.")
        out["macros"].append({"name": str(m.get("name") or "")[:40], "text": m.get("text", "")})
    return out


def effective(layout, layer, pos):
    """Tecla que actúa realmente: en las capas Fn, lo no asignado hereda de la base."""
    return layout["layers"][layer]["keys"].get(pos) or layout["layers"][0]["keys"][pos]


def reachable_layers(layout):
    seen, todo = {0}, [0]
    while todo:
        layer = todo.pop()
        for pos in cat.POSITIONS:
            target = cat.FN_KEYS.get(effective(layout, layer, pos)["code"])
            if target is not None and target not in seen:
                seen.add(target)
                todo.append(target)
    return seen


def warnings(layout):
    out, reach = [], reachable_layers(layout)
    used = {effective(layout, n, p)["code"] for n in reach for p in cat.POSITIONS}
    used |= {effective(layout, n, p)["tap"] for n in reach for p in cat.POSITIONS}
    if cat.BOOT not in used:
        out.append("Ninguna tecla lleva a «Modo grabación». Para volver a grabar tendrás que "
                   "abrir la carcasa y usar el botón de la placa.")
    for n in range(1, NUM_LAYERS):
        if layout["layers"][n]["keys"] and n not in reach:
            out.append(f"No hay ninguna tecla que lleve a la capa {n} "
                       f"({layout['layers'][n]['name']}).")
    locked = {cat.FN_KEYS[k["code"]] for n in reach for p in cat.POSITIONS
              for k in [effective(layout, n, p)]
              if k["code"] in cat.FN_KEYS and k["mode"] in ("toggle", "lockable")}
    for n in sorted(locked - {0}):
        if not any(effective(layout, n, p)["code"] in cat.FN_KEYS for p in cat.POSITIONS):
            out.append(f"La capa {n} se puede quedar fijada y no tiene ninguna tecla Fn para salir.")
    for i, m in enumerate(layout["macros"], 1):
        if f"{cat.S}M{i}" in used and not m["text"]:
            out.append(f"La macro {i} está asignada a una tecla, pero está vacía.")
    base = {k["code"] for k in layout["layers"][0]["keys"].values()}
    if cat.H + "ENTER" not in base:
        out.append("La capa base no tiene Intro. Mantenerlo al conectar el teclado restaura sus ajustes.")
    return out


def _user_data(layout):
    data = userdata.UserData({board.unique_id: board}).new(board.unique_id, None)
    for n in range(NUM_LAYERS):
        rows = [[userdata.Map(cat.NONE, 0, cat.NONE, 0)] * board.num_cols
                for _ in range(board.num_rows)]
        for pos in cat.POSITIONS:
            r, c = map(int, pos.split(","))
            k = effective(layout, n, pos)
            rows[r][c] = userdata.Map(k["code"], MODES[k["mode"]], k["tap"] or cat.NONE,
                                      sum({MODS[m] for m in k["mods"]}))
        data.keymap[n] = rows
    data.macros = [translate(m["text"], layout["legends"]) for m in layout["macros"]]
    return data


def generate(layout):
    """Devuelve el firmware completo en formato Intel HEX."""
    layout = normalize(layout)
    data = _user_data(layout)
    for i, text in enumerate(data.macros, 1):
        try:
            macroparse.parse(text, external_data={"hints": [""] * NUM_LAYERS})
        except macroparse.MacroException as err:
            raise LayoutError(f"La macro {i} tiene un error: {err}") from None
    with open(os.path.join(VENDOR, "easykeymap", "builds", board.firmware.hex_file_name)) as f:
        image = intelhex.read(f)
    size_before = [(a, len(b)) for a, b in image]
    try:
        build.overlay(data, image, {"hints": [""] * NUM_LAYERS})
    except macroparse.MacroException:
        raise LayoutError("Las macros ocupan demasiado. Acorta alguna.") from None
    if [(a, len(b)) for a, b in image] != size_before or len(image) != 1 \
            or image[0][0] != 0 or len(image[0][1]) > FLASH_LIMIT:
        raise LayoutError("El firmware generado no tiene el tamaño esperado; no se va a usar.")
    out = io.StringIO()
    intelhex.write(out, image)
    return out.getvalue()
