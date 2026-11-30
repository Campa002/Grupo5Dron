#!/usr/bin/env bash
# Sube los APK al hosting, reemplazando los anteriores — Grupo 5: Control de Sistemas y Dron
#
#   bash scripts/subir-apk.sh archivo.apk [archivo.apk ...]
#
# Usa (en el CI son secretos de GitHub, nunca van en el repo):
#   HOSTING_SUBIDA    carpeta de destino con su protocolo: ftps://, ftp:// o sftp://servidor[:puerto]/ruta/descargas/
#   HOSTING_USUARIO   HOSTING_CLAVE
#   HOSTING_HUELLA    solo con sftp: huella SHA256 de la clave del servidor (la que muestra ssh-keyscan | ssh-keygen -lf -)
# Con ftp:// se exige cifrado igual (FTPS explícito): la contraseña nunca viaja a la vista.
set -euo pipefail
if [ -z "${HOSTING_SUBIDA:-}" ]; then
  echo "::notice::Sin el secreto HOSTING_SUBIDA: los APK no se suben al hosting (quedan en Releases)."
  exit 0
fi
OPCIONES=()
case "$HOSTING_SUBIDA" in
  sftp://*) OPCIONES+=(--hostpubsha256 "$(sed 's/^SHA256://' <<< "${HOSTING_HUELLA:?Falta el secreto HOSTING_HUELLA}")") ;;
  ftp://*|ftps://*) OPCIONES+=(--ssl-reqd --ftp-create-dirs) ;;
  *) echo "HOSTING_SUBIDA tiene que empezar con ftps://, ftp:// o sftp://"; exit 1 ;;
esac
: "${HOSTING_USUARIO:?Falta el secreto HOSTING_USUARIO}" "${HOSTING_CLAVE:?Falta el secreto HOSTING_CLAVE}"
escapar() { sed 's/[\\"]/\\&/g' <<< "$1"; }
for APK in "$@"; do
  # El usuario y la clave entran por la entrada estándar: no aparecen en la lista de procesos
  printf 'user = "%s:%s"\n' "$(escapar "$HOSTING_USUARIO")" "$(escapar "$HOSTING_CLAVE")" |
    curl -K - --silent --show-error --fail --retry 2 --connect-timeout 30 "${OPCIONES[@]}" -T "$APK" "${HOSTING_SUBIDA%/}/"
  echo "Subido: $(basename "$APK")"
done
