// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once

// Las capas y las macros comparten 1 KB de EEPROM: 5 capas dejan unos 280 bytes para macros.
#define DYNAMIC_KEYMAP_LAYER_COUNT 5
#define DYNAMIC_KEYMAP_MACRO_COUNT 16

// La app usa este número para saber qué firmware tiene delante. Si cambia el reparto de la EEPROM,
// hay que cambiar también VIA_EEPROM_MAGIC_ADDR o restaurar los ajustes al grabar.
#define VIA_FIRMWARE_VERSION 1

// Una tecla de doble función pasa a «mantenida» en cuanto se pulsa otra, sin esperar.
#define HOLD_ON_OTHER_KEY_PRESS
#define TAPPING_TERM 200
#define TAPPING_TOGGLE 2
