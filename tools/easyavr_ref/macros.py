"""Traduce el texto de las macros a la distribución del sistema (es / us).

El firmware escribe posiciones de tecla US. Con el sistema en español, "ñ" es la
posición de ";" y "@" es AltGr+2, así que hay que convertir antes de generar.
"""
import re

_ALTGR = {"\\": "`", "|": "1", "@": "2", "#": "3", "€": "e", "[": "[", "]": "]", "{": "'", "}": "\\"}
_DIRECT = {
    "ñ": ";", "Ñ": ":", "ç": "\\", "Ç": "|", "º": "`", "ª": "~", '"': "@", "·": "#", "&": "^",
    "/": "&", "(": "$SHIFT(8)", ")": "$SHIFT(9)", "=": "$SHIFT(0)", "'": "-", "?": "_",
    "¡": "=", "¿": "+", "+": "]", "*": "}", ";": "<", ":": ">", "-": "/", "_": "?",
    "<": "${NON_US_BACKSLASH}", ">": "$SHIFT(${NON_US_BACKSLASH})",
    # Teclas muertas: hace falta un espacio detrás para que salga el signo suelto.
    "`": "[ ", "^": "{ ", "´": "' ", "¨": '" ', "~": "$RALT(4)",
}
_DEAD = {"'": ("áéíóúÁÉÍÓÚ", "aeiouAEIOU"), "[": ("àèìòùÀÈÌÒÙ", "aeiouAEIOU"),
         '"': ("äëïöüÄËÏÖÜ", "aeiouAEIOU"), "{": ("âêîôûÂÊÎÔÛ", "aeiouAEIOU")}
ES = dict(_DIRECT)
ES.update({c: f"$RALT({k})" for c, k in _ALTGR.items()})
for dead, (accented, plain) in _DEAD.items():
    ES.update({a: dead + p for a, p in zip(accented, plain)})

_TOKEN = re.compile(r"\$\$|\$\{\w+\}|\$(?:WAIT|HINT)\(\d+\)|\$\w+\(", re.I)


def translate(text, layout):
    if layout != "es":
        return text
    out, i, depth = [], 0, 0
    while i < len(text):
        m = _TOKEN.match(text, i)
        if m:
            token = m.group(0)
            if token.endswith("("):
                depth += 1
            out.append(token)
            i = m.end()
            continue
        c = text[i]
        if c == ")" and depth:
            depth -= 1
            out.append(c)
        else:
            out.append(ES.get(c, c))
        i += 1
    return "".join(out)
