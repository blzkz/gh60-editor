# Editor GH60

Editor de capas, teclas y macros para teclados **GH60 rev. C** (ATmega32U4) con 62 teclas ISO. Lee las capas del
teclado y las cambia al momento, desde el navegador o con la app de escritorio. Usa [QMK](https://qmk.fm).

> [!WARNING]
> Solo sirve para la GH60 **rev. C**. No es compatible con la GH60 *Satan* ni con otras placas.
> Instalar el firmware borra el anterior, y el chip no permite hacer una copia antes.
>
> Probado en una GH60 rev. C real con la app de escritorio en Linux (SteamOS): la grabación, las letras y las flechas
> funcionan, y los cambios se conservan al reconectar el teclado. En Windows y con las macros solo se ha probado con un teclado simulado.

- 5 capas y 16 macros (unos 280 bytes en total), con las letras en español o en inglés (US).
- Teclas que hacen una cosa al tocarlas y otra al mantenerlas.
- Plantilla con flechas, F1–F12, Supr, Inicio, Fin y volumen en una capa Fn.
- Los cambios se guardan en el propio teclado, así que funcionan en cualquier equipo.
- Todo ocurre en tu equipo: no se envía nada a ningún servidor.

## Usarlo

- **Web**: <https://blzkz.github.io/gh60-editor/>. Necesita Chrome, Edge u otro navegador basado en Chromium. Firefox y Safari pueden editar y
  exportar, pero no hablar con el teclado.
- **Escritorio**: descárgalo de la [última versión](https://github.com/blzkz/gh60-editor/releases/latest).

| Sistema | Archivo |
| --- | --- |
| SteamOS y cualquier Linux | `.AppImage` |
| Debian, Ubuntu, Mint | `.deb` |
| Fedora, openSUSE | `.rpm` |
| Arch, Manjaro | `.pacman` (`sudo pacman -U archivo`) |
| Windows | `-instalador.exe` o `-portable.exe` |

Los programas no están firmados, así que Windows puede mostrar un aviso al abrirlos.

## Permisos (una sola vez)

**Linux**: los paquetes `.deb`, `.rpm` y `.pacman` ya los incluyen. Con el AppImage o la web, instala
[las reglas](setup/70-gh60-dfu.rules) y vuelve a conectar el teclado:

    curl -fsSL https://raw.githubusercontent.com/blzkz/gh60-editor/main/setup/70-gh60-dfu.rules | sudo tee /etc/udev/rules.d/70-gh60-dfu.rules && sudo udevadm control --reload

**Windows**: solo para instalar el firmware, pon el teclado en modo grabación, abre [Zadig](https://zadig.akeo.ie/),
elige `ATm32U4DFU` (03EB 2FF4) e instala `WinUSB`.

## Primera vez: instalar el firmware

1. Pulsa **Preparar teclado**.
2. Pon el teclado en modo grabación con el botón de la placa. Dejará de escribir: sigue con el ratón.
3. Pulsa **Borrar y grabar**. Al terminar se comprueba lo grabado.

Si algo falla a mitad, el teclado se queda en modo grabación: vuelve a intentarlo.

## Después

Pulsa **Conectar teclado** (la app de escritorio lo hace sola). Verás las capas que tiene guardadas y cada cambio
se guardará en él al momento. También funciona con [VIA](https://usevia.app).

Para volver al modo grabación sin abrir la carcasa, usa la tecla «Modo grabación» (Fn + B en la plantilla) o conecta
el teclado manteniendo Esc. Lo segundo también borra las capas y vuelve a la plantilla.

## Desarrollo

    npm install
    npm start     # app de escritorio
    npm test      # pruebas, sin teclado

- `web/`: la aplicación completa, sin dependencias. `web/core/` contiene las capas, las macros y el acceso al teclado.
- `desktop/`: ventana de Electron que carga `web/`.
- `firmware/keymap/`: la distribución de QMK. GitHub Actions la compila con QMK 0.35.2 y comprueba que
  `web/firmware/gh60-qmk.hex` sale exactamente de ese código.

Al subir una etiqueta `v*`, GitHub Actions compila los instaladores y crea la versión.

## Licencia y créditos

GPL 2.0 o posterior. El firmware es [QMK](https://github.com/qmk/qmk_firmware) 0.35.2 con la distribución de
`firmware/keymap/`; el código fuente de QMK se adjunta en cada versión. El protocolo de grabación sigue el de
[dfu-programmer](https://github.com/dfu-programmer/dfu-programmer), y el lenguaje de macros, el de
[EasyAVR](https://github.com/dhowland/EasyAVR), de David Howland.
