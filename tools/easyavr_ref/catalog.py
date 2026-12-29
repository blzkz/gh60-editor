"""Teclas físicas de la GH60 rev. C (ISO, 62 teclas) y catálogo de funciones asignables."""

H = "HID_KEYBOARD_SC_"
S = "SCANCODE_"

# (fila, columna, x, y, ancho, alto, función por defecto). Unidades de tecla (1u).
# Coincide con LAYOUT_60_iso de QMK (gh60/revc) y con la disposición [ISO] de EasyAVR.
_ROW0 = ["ESCAPE", "1_AND_EXCLAMATION", "2_AND_AT", "3_AND_HASHMARK", "4_AND_DOLLAR",
         "5_AND_PERCENTAGE", "6_AND_CARET", "7_AND_AND_AMPERSAND", "8_AND_ASTERISK",
         "9_AND_OPENING_PARENTHESIS", "0_AND_CLOSING_PARENTHESIS", "MINUS_AND_UNDERSCORE",
         "EQUAL_AND_PLUS"]
_ROW1 = list("QWERTYUIOP") + ["OPENING_BRACKET_AND_OPENING_BRACE",
                              "CLOSING_BRACKET_AND_CLOSING_BRACE"]
_ROW2 = list("ASDFGHJKL") + ["SEMICOLON_AND_COLON", "APOSTROPHE_AND_QUOTE",
                             "NON_US_HASHMARK_AND_TILDE"]
_ROW3 = ["NON_US_BACKSLASH_AND_PIPE"] + list("ZXCVBNM") + [
    "COMMA_AND_LESS_THAN_SIGN", "DOT_AND_GREATER_THAN_SIGN", "SLASH_AND_QUESTION_MARK"]

KEYS = (
    [(0, c, c, 0, 1, 1, H + n) for c, n in enumerate(_ROW0)]
    + [(0, 13, 13, 0, 2, 1, H + "BACKSPACE"), (1, 0, 0, 1, 1.5, 1, H + "TAB")]
    + [(1, c, c + 0.5, 1, 1, 1, H + n) for c, n in enumerate(_ROW1, 1)]
    + [(2, 0, 0, 2, 1.75, 1, H + "CAPS_LOCK")]
    + [(2, c, c + 0.75, 2, 1, 1, H + n) for c, n in enumerate(_ROW2, 1)]
    + [(2, 13, 13.75, 1, 1.25, 2, H + "ENTER"), (3, 0, 0, 3, 1.25, 1, H + "LEFT_SHIFT")]
    + [(3, c, c + 0.25, 3, 1, 1, H + n) for c, n in enumerate(_ROW3, 1)]
    + [(3, 13, 12.25, 3, 2.75, 1, H + "RIGHT_SHIFT"),
       (4, 0, 0, 4, 1.25, 1, H + "LEFT_CONTROL"), (4, 1, 1.25, 4, 1.25, 1, H + "LEFT_GUI"),
       (4, 2, 2.5, 4, 1.25, 1, H + "LEFT_ALT"), (4, 5, 3.75, 4, 6.25, 1, H + "SPACE"),
       (4, 10, 10, 4, 1.25, 1, H + "RIGHT_ALT"), (4, 11, 11.25, 4, 1.25, 1, H + "RIGHT_GUI"),
       (4, 12, 12.5, 4, 1.25, 1, H + "APPLICATION"),
       (4, 13, 13.75, 4, 1.25, 1, H + "RIGHT_CONTROL")]
)
POSITIONS = {f"{k[0]},{k[1]}": k[6] for k in KEYS}

NONE = "0"
BOOT = S + "BOOT"


def _build():
    """Lista de (grupo, código, etiqueta española, etiqueta US, descripción)."""
    out = []

    def add(group, code, es, us=None, desc=""):
        out.append((group, code, es, us if us is not None else es, desc))

    g = "Letras y números"
    for c in "ABCDEFGHIJKLMNOPQRSTUVWXYZ":
        add(g, H + c, c)
    digits = [("1_AND_EXCLAMATION", "1 !", "1 !"), ("2_AND_AT", '2 "', "2 @"),
              ("3_AND_HASHMARK", "3 ·", "3 #"), ("4_AND_DOLLAR", "4 $", "4 $"),
              ("5_AND_PERCENTAGE", "5 %", "5 %"), ("6_AND_CARET", "6 &", "6 ^"),
              ("7_AND_AND_AMPERSAND", "7 /", "7 &"), ("8_AND_ASTERISK", "8 (", "8 *"),
              ("9_AND_OPENING_PARENTHESIS", "9 )", "9 ("),
              ("0_AND_CLOSING_PARENTHESIS", "0 =", "0 )")]
    for n, es, us in digits:
        add(g, H + n, es, us)

    g = "Símbolos"
    for n, es, us in [
            ("GRAVE_ACCENT_AND_TILDE", "º ª", "` ~"), ("MINUS_AND_UNDERSCORE", "' ?", "- _"),
            ("EQUAL_AND_PLUS", "¡ ¿", "= +"),
            ("OPENING_BRACKET_AND_OPENING_BRACE", "` ^", "[ {"),
            ("CLOSING_BRACKET_AND_CLOSING_BRACE", "+ *", "] }"),
            ("SEMICOLON_AND_COLON", "Ñ", "; :"), ("APOSTROPHE_AND_QUOTE", "´ ¨", "' \""),
            ("NON_US_HASHMARK_AND_TILDE", "Ç", "\\ |"),
            ("BACKSLASH_AND_PIPE", "Ç (ANSI)", "\\ | (ANSI)"),
            ("NON_US_BACKSLASH_AND_PIPE", "< >", "< > (ISO)"),
            ("COMMA_AND_LESS_THAN_SIGN", ", ;", ", <"),
            ("DOT_AND_GREATER_THAN_SIGN", ". :", ". >"),
            ("SLASH_AND_QUESTION_MARK", "- _", "/ ?")]:
        add(g, H + n, es, us)

    g = "Edición y navegación"
    for n, lab in [("LEFT_ARROW", "←"), ("DOWN_ARROW", "↓"), ("UP_ARROW", "↑"),
                   ("RIGHT_ARROW", "→"), ("HOME", "Inicio"), ("END", "Fin"),
                   ("PAGE_UP", "Re Pág"), ("PAGE_DOWN", "Av Pág"), ("INSERT", "Insert"),
                   ("DELETE", "Supr"), ("ESCAPE", "Esc"), ("TAB", "Tab"),
                   ("BACKSPACE", "Retroceso"), ("ENTER", "Intro"), ("SPACE", "Espacio"),
                   ("CAPS_LOCK", "Bloq Mayús"), ("PRINT_SCREEN", "Impr Pant"),
                   ("SCROLL_LOCK", "Bloq Despl"), ("PAUSE", "Pausa"), ("APPLICATION", "Menú")]:
        add(g, H + n, lab)
    add(g, S + "ESCGRAVE", "Esc / º", "Esc / `", "Esc normal; con Shift, la tecla de º ª (en US, ~)")

    g = "Teclas F"
    for i in range(1, 25):
        add(g, f"{H}F{i}", f"F{i}")

    g = "Modificadores"
    for n, lab in [("LEFT_SHIFT", "Shift izq"), ("LEFT_CONTROL", "Ctrl izq"),
                   ("LEFT_GUI", "Super izq"), ("LEFT_ALT", "Alt"), ("RIGHT_ALT", "Alt Gr"),
                   ("RIGHT_GUI", "Super der"), ("RIGHT_CONTROL", "Ctrl der"),
                   ("RIGHT_SHIFT", "Shift der")]:
        add(g, H + n, lab)

    g = "Capas"
    for i in range(1, 10):
        add(g, f"{S}FN{i}", f"Fn{i}", desc=f"Activa la capa {i}")
    add(g, S + "FN0", "Fn0", desc="Vuelve a la capa base")

    g = "Multimedia"
    for n, lab in [("MUTE", "Silencio"), ("VOL_DEC", "Vol −"), ("VOL_INC", "Vol +"),
                   ("PREV_TRACK", "⏮︎ Anterior"), ("PLAY_PAUSE", "⏯︎ Play"),
                   ("NEXT_TRACK", "⏭︎ Siguiente"), ("STOP", "⏹︎ Parar"),
                   ("BRIGHT_DEC", "Brillo −"), ("BRIGHT_INC", "Brillo +"),
                   ("BROWSER", "Navegador"), ("BACK", "Web atrás"), ("FORWARD", "Web adelante"),
                   ("REFRESH", "Recargar"), ("SEARCH", "Buscar"), ("MAIL", "Correo"),
                   ("CALC", "Calculadora"), ("MYCOMP", "Mi equipo"), ("FAVES", "Favoritos"),
                   ("SLEEP", "Suspender"), ("POWER", "Apagar"), ("WAKE", "Despertar")]:
        add(g, S + n, lab)

    g = "Ratón"
    for n, lab in [("MOUSEXL", "Ratón ←"), ("MOUSEYD", "Ratón ↓"), ("MOUSEYU", "Ratón ↑"),
                   ("MOUSEXR", "Ratón →"), ("MOUSE1", "Clic izq"), ("MOUSE2", "Clic der"),
                   ("MOUSE3", "Clic central"), ("MOUSE4", "Botón 4"), ("MOUSE5", "Botón 5")]:
        add(g, S + n, lab)

    g = "Teclado numérico"
    for n, lab in [("NUM_LOCK", "Bloq Num"), ("KEYPAD_SLASH", "Num /"),
                   ("KEYPAD_ASTERISK", "Num *"), ("KEYPAD_MINUS", "Num −"),
                   ("KEYPAD_PLUS", "Num +"), ("KEYPAD_ENTER", "Num Intro"),
                   ("KEYPAD_DOT_AND_DELETE", "Num ."), ("KEYPAD_0_AND_INSERT", "Num 0"),
                   ("KEYPAD_1_AND_END", "Num 1"), ("KEYPAD_2_AND_DOWN_ARROW", "Num 2"),
                   ("KEYPAD_3_AND_PAGE_DOWN", "Num 3"), ("KEYPAD_4_AND_LEFT_ARROW", "Num 4"),
                   ("KEYPAD_5", "Num 5"), ("KEYPAD_6_AND_RIGHT_ARROW", "Num 6"),
                   ("KEYPAD_7_AND_HOME", "Num 7"), ("KEYPAD_8_AND_UP_ARROW", "Num 8"),
                   ("KEYPAD_9_AND_PAGE_UP", "Num 9")]:
        add(g, H + n, lab)

    g = "Macros"
    for i in range(1, 17):
        add(g, f"{S}M{i}", f"Macro {i}")
    add(g, S + "MRAM_RECORD", "Grabar macro", desc="Empieza o termina de grabar una macro temporal")
    add(g, S + "MRAM_PLAY", "Repetir macro", desc="Reproduce la macro temporal")

    g = "Teclado"
    add(g, BOOT, "Modo grabación", desc="Prepara el teclado para grabar un firmware nuevo")
    add(g, S + "WINLOCK", "Bloq Super", desc="Desactiva la tecla Super/Windows")
    add(g, S + "KEYLOCK", "Bloq teclado", desc="Deja de enviar teclas hasta pulsarla otra vez")
    add(g, S + "CONFIG", "Menú interno", desc="Escribe un menú de ajustes en el editor de texto abierto")
    add(g, S + "KEEPAWAKE", "Mantener activo", desc="Mueve el ratón para que el equipo no se suspenda")
    return out


CATALOG = _build()
LABELS = {c[1]: c[2] for c in CATALOG}
MODIFIERS = {c[1] for c in CATALOG if c[0] == "Modificadores"}
FN_KEYS = {f"{S}FN{i}": i for i in range(10)}


def is_standard(code):
    """Tecla HID normal, que admite repetición rápida o ser la función de toque."""
    return code.startswith(H) and code not in MODIFIERS
