"""Regenera, con el EasyAVR original, los datos que usa la versión web y las referencias de los tests."""
import hashlib
import json
import os
import random
import sys

sys.dont_write_bytecode = True
os.chdir(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from easyavr_ref import catalog as c, firmware as f, macros as m

T=f.board.firmware
# --- tablas
codes={k:v.value for k,v in f.scancodes.scancodes.items() if k in c.LABELS or k=="0"}
chars={str(k) if k!=0 else "": [f.scancodes.scancodes[v[0]].value, bool(v[1])] for k,v in f.scancodes.char_map.items()}
j=lambda o: json.dumps(o,ensure_ascii=False)
def table(o): return "{\n"+"".join(f"  {j(k)}: {j(v)},\n" for k,v in o.items())+"}"
with open("web/core/tables.js","w") as o:
    o.write("// Datos de EasyAVR 3.06.02 (GPL-2.0-or-later, (C) David Howland), extraídos de scancodes.py\n// y templates/ATmega32U4_16MHz_SIXTY.py.\n\n")
    o.write("export const SCANCODES = "+table(codes)+";\n\n// Carácter o nombre de macro -> [código, necesita Shift], en distribución US.\nexport const CHARS = "+table(chars)+";\n\n")
    o.write("// Posición de cada tabla dentro del firmware base.\nexport const OFFSETS = { layers: 0x%x, actions: 0x%x, mods: 0x%x, macros: 0x%x };\nexport const FW_ROWS = 5, FW_COLS = 15, MACRO_WORDS = 2048;\n"%(T.layers_map,T.actions_map,T.wmods_map,T.macro_map))
keys=[list(k) for k in c.KEYS]
with open("web/core/catalog.js","w") as o:
    o.write("// Teclas físicas de la GH60 rev. C (ISO, 62 teclas) y funciones asignables.\n\n// [fila, columna, x, y, ancho, alto, función por defecto], en unidades de tecla.\n// Coincide con LAYOUT_60_iso de QMK (gh60/revc) y con la disposición [ISO] de EasyAVR.\nexport const KEYS = [\n"+"".join("  "+j(k)+",\n" for k in keys)+"];\n\n// [grupo, código, etiqueta española, etiqueta US, descripción]\nexport const CATALOG = [\n"+"".join("  "+j(list(k))+",\n" for k in c.CATALOG)+"];\n")
# --- base: todo configurado salvo teclas y macros
blank=f.default_layout()
for l in blank["layers"]: l["keys"]={}
blank["layers"][0]["keys"]={p:f.key(c.NONE) for p in c.POSITIONS}
open("web/firmware/gh60-base.hex","w").write(f.generate(blank))
# --- referencias
R=random.Random(60); allc=list(c.LABELS); std=[x for x in allc if c.is_standard(x)]; hold=list(c.MODIFIERS)+list(c.FN_KEYS)
hold.sort()
def rkey():
    code=R.choice(allc+[c.NONE]+hold*2)
    modes=["normal"]
    if code in hold: modes=["normal","tap","lockable","toggle","sticky"]
    elif c.is_standard(code): modes=["normal","rapid","lockable","toggle"]
    mode=R.choice(modes); tap=None
    if mode=="tap": tap=R.choice([x for x in std if codes[x]<0x70]+[f"SCANCODE_M{i}" for i in range(1,17)])
    return f.key(code,mode,tap,R.sample(list(f.MODS),R.randint(0,3)) if mode=="normal" and c.is_standard(code) else [])
fx=[{"name":"plantilla","layout":f.default_layout()}]
texts=["¡Hola, España! ñÑçÇ","a@b.es {x} [y] \\ | #€~","$CTRL(c)$WAIT(200)$CTRL($ALT(${DEL}))","áéíóú ÀÈ ü ê ´`^¨","$$5 (50%) = 1/2 + 3*4 <>;:_-?¿'\"","línea 1\nlínea 2\t.","$ALT(130)$GUI()","${F5}${NON_US_BACKSLASH}${KP7}","$SHIFT(hola)$RALT(e)","x"*600]
for i in range(6):
    l=f.default_layout(); l["legends"]="us" if i%3==2 else "es"
    for n in range(10): l["layers"][n]["keys"]={p:rkey() for p in c.POSITIONS if n==0 or R.random()<.5}
    for k in range(16):
        if R.random()<.7:
            t=R.choice(texts)
            if l["legends"]=="us": t=t.encode("ascii","ignore").decode()
            l["macros"][k]["text"]=t
    if sum(len(x["text"]) for x in l["macros"])>1500: 
        for x in l["macros"][8:]: x["text"]=""
    fx.append({"name":f"aleatoria {i+1}","layout":l})
for x in fx:
    x["sha256"]=hashlib.sha256(f.generate(x["layout"]).encode()).hexdigest(); x["warnings"]=f.warnings(f.normalize(x["layout"]))
chs=[chr(i) for i in range(32,127) if chr(i)!="$"]+[ch for ch in m.ES if ord(ch)>126]
data={"layouts":fx,"spanish":{ch:list(f.macroparse.parse(m.translate(ch,"es"))) for ch in chs}}
json.dump(data,open("test/fixtures/reference.json","w"),ensure_ascii=False)
