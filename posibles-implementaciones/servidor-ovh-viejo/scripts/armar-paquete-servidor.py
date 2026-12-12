#!/usr/bin/env python3
"""
Arma el paquete para subir al servidor — Grupo 5: Control de Sistemas y Dron

Uso (desde cualquier carpeta):
    python scripts/armar-paquete-servidor.py

Deja en dist/ (ignorada por git):
    dist/paquete-servidor/      la carpeta tal cual queda en el servidor
    dist/paquete-servidor.zip   lo mismo, comprimido: lo sube docker/desplegar.sh

Estructura del paquete (rutas relativas: sirve en la raíz del dominio o en una subcarpeta):
    index.html   portada (la misma del ESP32)
    aula/        dirección fija del aula: recibe la IP del ESP32 y lleva a ella
    descargas/   página con los APK, que salen de la carpeta apk/ del repo (se bajan de Releases)
    dron/        web del dron (simulador)

No entran: tests, docs, firmware, carcasa, scripts ni secretos. La API vieja del aula no va en el paquete
y en el servidor no se toca (docker/instalar-en-servidor.sh).
"""
import os
import shutil
import sys
import zipfile

if sys.stdout.encoding != 'utf-8':
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
DIST = os.path.join(RAIZ, 'dist')
PAQUETE = os.path.join(DIST, 'paquete-servidor')

# destino en el servidor -> carpeta del repo
CARPETAS = {
    '': 'hosting',  # aula/, descargas/ y el .htaccess de la raíz
    '.': os.path.join('aula', 'portada'),
    'dron': os.path.join('backend', 'public'),
}
APKS = ['grupo5-aula.apk', 'grupo5-dron.apk']
# Nunca van al servidor: la configuración real se crea allá, a mano
PROHIBIDOS = {'config.php', 'config.h'}
EXTENSIONES_PROHIBIDAS = ('.keystore', '.jks', '.b64', '.log', '.sql', '.md')


def copiar(origen, destino):
    for carpeta, _, archivos in os.walk(origen):
        rel = os.path.relpath(carpeta, origen)
        os.makedirs(os.path.join(destino, rel), exist_ok=True)
        for nombre in archivos:
            if nombre in PROHIBIDOS or nombre.lower().endswith(EXTENSIONES_PROHIBIDAS):
                continue
            shutil.copy2(os.path.join(carpeta, nombre), os.path.join(destino, rel, nombre))


def main():
    if os.path.isdir(DIST):
        shutil.rmtree(DIST)
    os.makedirs(PAQUETE)

    for destino, origen in CARPETAS.items():
        ruta = os.path.join(RAIZ, origen)
        if not os.path.isdir(ruta):
            sys.exit(f'ERROR: falta la carpeta {origen}')
        copiar(ruta, os.path.join(PAQUETE, destino))

    # APK: se bajan de Releases a apk/ (no van al repo). Sin los dos no se arma: el paquete reemplaza a los del servidor
    for apk in APKS:
        origen = os.path.join(RAIZ, 'apk', apk)
        if not os.path.isfile(origen):
            sys.exit(f'ERROR: falta apk/{apk}. Bajalo de https://github.com/Campa002/Grupo5Dron/releases/latest')
        shutil.copy2(origen, os.path.join(PAQUETE, 'descargas', apk))

    # Control: ningún secreto ni archivo de más
    for carpeta, _, archivos in os.walk(PAQUETE):
        for nombre in archivos:
            if nombre in PROHIBIDOS or nombre.lower().endswith(EXTENSIONES_PROHIBIDAS):
                sys.exit(f'ERROR: {os.path.join(carpeta, nombre)} no puede ir al servidor')

    ruta_zip = os.path.join(DIST, 'paquete-servidor.zip')
    cantidad = 0
    with zipfile.ZipFile(ruta_zip, 'w', zipfile.ZIP_DEFLATED) as z:
        for carpeta, _, archivos in os.walk(PAQUETE):
            for nombre in archivos:
                completa = os.path.join(carpeta, nombre)
                z.write(completa, os.path.relpath(completa, PAQUETE).replace(os.sep, '/'))
                cantidad += 1

    mb = os.path.getsize(ruta_zip) / 1048576
    print(f'Listo: dist/paquete-servidor.zip ({cantidad} archivos, {mb:.1f} MB)')
    print('Pasos para subirlo: docs/despliegue-hosting.md')


if __name__ == '__main__':
    main()
