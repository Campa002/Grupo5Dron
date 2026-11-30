#!/usr/bin/env bash
# Sube y prende Grupo 5 en el servidor con Docker — Grupo 5: Control de Sistemas y Dron
#
# Uso (desde la carpeta del proyecto, con acceso por SSH al servidor):
#   bash docker/desplegar.sh usuario@servidor dominio
#   ejemplo: bash docker/desplegar.sh ubuntu@1.2.3.4 grupo5.1-2-3-4.sslip.io
#
# Antes: los dos APK de Releases en apk/. Sube por SFTP y prende el sitio por SSH, con tu llave de siempre.
# No guarda ni manda ninguna clave: las crea el servidor la primera vez y quedan solo allá (server/grupo5/.env).
set -euo pipefail

DESTINO="${1:?Falta usuario@servidor}"
DOMINIO="${2:?Falta el dominio (sin https://)}"
CARPETA="server/grupo5"

cd "$(dirname "$0")/.."
python scripts/armar-paquete-servidor.py

ssh "$DESTINO" "mkdir -p $CARPETA"
# -b corta en el primer error; BatchMode=no deja que pida la clave de la llave, si tiene
sftp -q -o BatchMode=no -b - "$DESTINO" <<FIN
cd $CARPETA
put dist/paquete-servidor.zip
put docker/Dockerfile
put docker/docker-compose.yml
put docker/instalar-en-servidor.sh
FIN
ssh "$DESTINO" "cd $CARPETA && bash instalar-en-servidor.sh '$DOMINIO'"
