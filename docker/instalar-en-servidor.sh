#!/usr/bin/env bash
# Corre EN el servidor (lo llama docker/desplegar.sh). Instala o actualiza Grupo 5 con Docker.
set -euo pipefail
DOMINIO="${1:?Falta el dominio}"
cd "$(dirname "$0")"

# 1. Claves al azar, solo la primera vez. Quedan en este servidor y en ningún otro lado.
if [ ! -f .env ]; then
    # El umask va entre paréntesis: solo .env queda privado (los archivos del sitio los tiene que leer Apache)
    (
        umask 077
        echo "DB_PASSWORD=$(openssl rand -hex 24)"
        echo "JWT_SECRETO=$(openssl rand -hex 32)"
        echo "ESP32_TOKEN=$(openssl rand -hex 32)"
        echo "URL_BASE=https://$DOMINIO"
        echo "CORS_ORIGENES=https://$DOMINIO,https://localhost"
    ) > .env
    chmod 600 .env
    echo "Se creó .env con claves nuevas."
fi

# 2. Archivos del sitio (se reemplaza el contenido sin cambiar la carpeta: el contenedor la tiene montada).
#    La API vieja del aula (api, includes y config) queda como está: no viene en el paquete.
rm -rf sitio.nuevo && mkdir -p sitio.nuevo sitio
python3 -m zipfile -e paquete-servidor.zip sitio.nuevo
chmod -R u=rwX,go=rX sitio.nuevo
rsync -a --delete --exclude=/api --exclude=/includes --exclude=/config sitio.nuevo/ sitio/
rm -rf sitio.nuevo

# 3. Prender (o actualizar) el contenedor web
docker compose up -d --build web

# 4. Comprobar desde adentro. aula: 503 sin aviso del ESP32, 302 con aviso
sleep 2
MAL=0
probar() {
    local dio
    dio="$(docker exec grupo5-web curl -s -o /dev/null -w '%{http_code}' -H 'X-Forwarded-Proto: https' "${@:3}")" || true
    echo "$1: $dio"
    [[ "$dio" =~ ^($2)$ ]] || { echo "   ERROR: tenía que dar $2"; MAL=1; }
}
probar "portada" 200 http://localhost/
probar "dron" 200 http://localhost/dron/
probar "descargas" 200 http://localhost/descargas/
probar "APK del dron" 200 http://localhost/descargas/grupo5-dron.apk
probar "APK del aula" 200 http://localhost/descargas/grupo5-aula.apk
probar "aula" '302|503' http://localhost/aula/
probar "aviso con token malo" 403 -d token=x http://localhost/aula/ip.php
[ "$MAL" = 0 ] || exit 1
echo "Listo: https://$DOMINIO/descargas/"
