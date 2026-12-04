#!/usr/bin/env bash
# Arma todo lo que va al ESP32 del aula — Grupo 5: Control de Sistemas y Dron
#
#   bash scripts/armar-esp32.sh
#
# Necesita Node y arduino-cli con el núcleo esp32 e IRremote. Deja en dist/esp32/:
#   sketch_nov17a.ino.bin   el programa (0x10000)
#   littlefs.bin            los archivos de la web (0x1A0000): se puede subir solo, sin tocar las señales aprendidas
#   esp32-completo.bin      todo junto (0x0). BORRA las señales aprendidas: es para la primera vez
# El programa lleva adentro las claves de secrets.h: los .bin no se comparten (el CI publica solo littlefs.bin).
set -euo pipefail
cd "$(dirname "$0")/.."

SKETCH=aula/firmware-esp32/sketch_nov17a
SALIDA=dist/esp32
# Sin secrets.h (el CI) se usa el de ejemplo: sirve para comprobar que compila, no para instalar
if [ ! -f "$SKETCH/secrets.h" ]; then
  echo "AVISO: falta $SKETCH/secrets.h: se compila con las claves de ejemplo"
  cp "$SKETCH/secrets.example.h" "$SKETCH/secrets.h"
  trap 'rm -f "$SKETCH/secrets.h"' EXIT
fi
node scripts/armar-web-esp32.js
rm -rf "$SALIDA"; mkdir -p "$SALIDA"
arduino-cli compile -b esp32:esp32:esp32 --warnings default --output-dir "$SALIDA" "$SKETCH"

DATOS=$(arduino-cli config get directories.data)
herramienta() { find "$DATOS/packages/esp32/tools" -type f \( -name "$1" -o -name "$1.exe" \) | head -1; }

# Dónde va y cuánto mide LittleFS lo dice la tabla de particiones del sketch
read -r INICIO TAMANO < <(awk -F, '$1=="spiffs" { gsub(/[ \r]/, ""); print $4, $5 }' "$SKETCH/partitions.csv")
"$(herramienta mklittlefs)" -c "$SKETCH/data" -s "$((TAMANO))" -b 4096 -p 256 "$SALIDA/littlefs.bin" > /dev/null

ARRANQUE=$(find "$DATOS/packages/esp32/hardware/esp32" -name boot_app0.bin | head -1)
"$(herramienta esptool)" --chip esp32 merge-bin -o "$SALIDA/esp32-completo.bin" --flash-mode dio --flash-freq 80m --flash-size 4MB \
  0x1000 "$SALIDA/sketch_nov17a.ino.bootloader.bin" 0x8000 "$SALIDA/sketch_nov17a.ino.partitions.bin" \
  0xe000 "$ARRANQUE" 0x10000 "$SALIDA/sketch_nov17a.ino.bin" "$INICIO" "$SALIDA/littlefs.bin"

# Lo que no se sube no se publica
rm -f "$SALIDA"/*.elf "$SALIDA"/*.map "$SALIDA"/*merged.bin
PROGRAMA=$(wc -c < "$SALIDA/sketch_nov17a.ino.bin")
LIMITE=$(awk -F, '$1=="app0" { gsub(/[ \r]/, ""); print $5 }' "$SKETCH/partitions.csv")
echo "Programa: $((PROGRAMA / 1024)) KB de $((LIMITE / 1024)) KB"
[ "$PROGRAMA" -le "$((LIMITE))" ]
ls -l "$SALIDA"
