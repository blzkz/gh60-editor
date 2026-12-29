# Editor GH60

Editor de capas, teclas y macros para teclados **GH60 rev. C** (ATmega32U4) con 62 teclas ISO. Genera el
firmware y lo graba por USB, desde el navegador o con la app de escritorio.

> [!WARNING]
> Solo sirve para la GH60 **rev. C**. No es compatible con la GH60 *Satan* ni con otras placas.
> Grabar borra el firmware anterior y normalmente no se puede hacer una copia antes.
>
> Versión preliminar: la grabación se ha probado con un chip simulado, pero todavía no con un teclado real.

- 10 capas y 16 macros, con las letras en español o en inglés (US).
- Teclas que hacen una cosa al tocarlas y otra al mantenerlas.
- Plantilla con flechas, F1–F12, Supr, Inicio, Fin y volumen en una capa Fn.
- Todo ocurre en tu equipo: no se envía nada a ningún servidor.

## Usarlo

- **Web**: <https://blzkz.github.io/gh60-editor/>. Necesita Chrome, Edge u otro navegador basado en Chromium. Firefox y Safari pueden editar y
  exportar, pero no grabar.
- **Escritorio**: descárgalo de la [última versión](https://github.com/blzkz/gh60-editor/releases/latest).

| Sistema | Archivo |
| --- | --- |
| SteamOS y cualquier Linux | `.AppImage` |
| Debian, Ubuntu, Mint | `.deb` |
| Fedora, openSUSE | `.rpm` |
| Arch, Manjaro | `.pacman` (`sudo pacman -U archivo`) |
| Windows | `-instalador.exe` o `-portable.exe` |

Los programas no están firmados, así que Windows puede mostrar un aviso al abrirlos.

## Permiso para grabar (una sola vez)

**Linux**: los paquetes `.deb`, `.rpm` y `.pacman` ya lo incluyen. Con el AppImage o la web:

    echo 'SUBSYSTEM=="usb", ENV{DEVTYPE}=="usb_device", ATTR{idVendor}=="03eb", ATTR{idProduct}=="2ff4", TAG+="uaccess"' | sudo tee /etc/udev/rules.d/70-gh60-dfu.rules && sudo udevadm control --reload

**Windows**: pon el teclado en modo grabación, abre [Zadig](https://zadig.akeo.ie/), elige `ATm32U4DFU`
(03EB 2FF4) e instala `WinUSB`.

## Grabar

1. Pulsa **Grabar en el teclado**.
2. Pon el teclado en modo grabación: botón de la placa, o la tecla «Modo grabación» (Fn + B en la plantilla)
   cuando ya uses este firmware.
3. Pulsa **Borrar y grabar**. Al terminar se comprueba lo grabado.

Si algo falla a mitad, el teclado se queda en modo grabación: vuelve a intentarlo. Si se comporta de forma
rara, conéctalo manteniendo Intro para restaurar sus ajustes internos.

## Desarrollo

    npm install
    npm start     # app de escritorio
    npm test      # pruebas, sin teclado

- `web/`: la aplicación completa, sin dependencias. `web/core/` genera el firmware y habla con el chip.
- `desktop/`: ventana de Electron que carga `web/`.
- `tools/reference.py`: regenera los datos y las referencias de las pruebas con el EasyAVR original. Las
  pruebas exigen que el resultado sea idéntico byte a byte.

Al subir una etiqueta `v*`, GitHub Actions compila los instaladores y crea la versión.

## Licencia y créditos

GPL 2.0 o posterior. El firmware es [EasyAVR](https://github.com/dhowland/EasyAVR) 3.06.02, de David Howland;
su código fuente está en ese repositorio (etiqueta `v3.06.02`) y se adjunta en cada versión. El protocolo de
grabación sigue el de [dfu-programmer](https://github.com/dfu-programmer/dfu-programmer).
