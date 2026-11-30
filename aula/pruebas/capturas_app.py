"""Prueba la app del aula en un emulador (CI) contra el ESP32 simulado y saca capturas en varios tamaños.

Uso: python3 aula/pruebas/capturas_app.py <apk> <carpeta de salida>
El emulador tiene que ser una imagen sin Play Store (hace falta adb root): lo que la app manda a
192.168.4.1:80 (y a 10.9.9.9:80, la IP "del colegio") se desvía al ESP32 simulado de la PC (10.0.2.2:8092).
El hosting es el de la carpeta hosting/, con php en el puerto 8093 (la app se compila con -Phosting=http://10.0.2.2:8093).
"""
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.parse
import urllib.request

APK, SALIDA = sys.argv[1], sys.argv[2]
PAQUETE = 'com.iruniversal.app'
os.makedirs(SALIDA, exist_ok=True)
fallas = []


def adb(*args, espera=True):
    return subprocess.run(['adb', *args], capture_output=True, text=True, check=espera).stdout


def sh(cmd):
    return adb('shell', cmd, espera=False)


def nodos():
    """(texto, izquierda, arriba, derecha, abajo, se puede tocar) de lo que se ve."""
    xml = ''
    for _ in range(5):
        sh('uiautomator dump /sdcard/v.xml')
        xml = sh('cat /sdcard/v.xml')
        if '<node' in xml:
            break
        time.sleep(1)
    out = []
    for n in re.findall(r'<node [^>]*>', xml):
        t = re.search(r' text="([^"]*)"', n).group(1)
        b = re.search(r'bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"', n).groups()
        out.append((t, *map(int, b), 'clickable="true"' in n))
    return out


def ver(texto, segundos=10):
    fin = time.time() + segundos
    while time.time() < fin:
        if any(texto in n[0] for n in nodos()):
            return True
        time.sleep(0.5)
    return False


def tocar(texto):
    for _ in range(4):
        for t, x1, y1, x2, y2, _toc in nodos():
            if t == texto:
                sh(f'input tap {(x1 + x2) // 2} {(y1 + y2) // 2}')
                time.sleep(1)
                return
        sh('input swipe 160 300 160 150')  # puede estar más abajo
        time.sleep(0.5)
    comprobar(False, f'no encuentra "{texto}"')


def comprobar(bien, texto):
    print('OK   ' if bien else 'FALLA', texto, flush=True)
    if not bien:
        fallas.append(texto)


def captura(nombre):
    with open(os.path.join(SALIDA, nombre + '.png'), 'wb') as f:
        f.write(subprocess.run(['adb', 'exec-out', 'screencap', '-p'], capture_output=True).stdout)


def revisar(nombre, ancho):
    """Nada fuera de la pantalla y todo lo que se toca de 44 dp o más (densidad 160: 1 px = 1 dp)."""
    for t, x1, y1, x2, y2, tocable in nodos():
        if t and (x1 < 0 or x2 > ancho):
            comprobar(False, f'{nombre}: "{t}" se sale de la pantalla')
        if tocable and 0 < min(x2 - x1, y2 - y1) < 44:
            print('aviso', f'{nombre}: se toca en {x2 - x1}x{y2 - y1} (en {x1},{y1})')


def tamano(ancho, alto):
    sh(f'wm size {ancho}x{alto}')
    time.sleep(2.5)


adb('root')
time.sleep(3)
adb('wait-for-device')
sh('settings put system accelerometer_rotation 0; settings put system user_rotation 0')
sh('wm density 160')
simulado = subprocess.Popen(['node', os.path.join(os.path.dirname(__file__), 'esp32-simulado.js'), '8092', '2500'])
RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
WEB = os.path.join(SALIDA, '..', 'hosting-prueba')
shutil.copytree(os.path.join(RAIZ, 'hosting'), WEB, dirs_exist_ok=True)
TOKEN = 'tokendeprueba' * 3
with open(os.path.join(WEB, 'aula', 'config.php'), 'w') as f:
    f.write(f"<?php return ['token' => '{TOKEN}'];")
hosting = subprocess.Popen(['php', '-S', '0.0.0.0:8093', '-t', WEB], stderr=subprocess.DEVNULL)
IP_COLEGIO = '10.9.9.9'


def desviar(ip, poner=True):
    sh(f'iptables -t nat -{"A" if poner else "D"} OUTPUT -d {ip} -p tcp --dport 80 -j DNAT --to-destination 10.0.2.2:8092')


def abrir():
    sh(f'am force-stop {PAQUETE}')
    sh(f'am start -n {PAQUETE}/.MainActivity')


adb('install', '-r', APK)

# 1. Sin la red del ESP32
tamano(360, 740)
abrir()
comprobar(ver('Conectate al WiFi del colegio o a la red IR-UNIVERSAL', 60), 'sin el ESP32, dice qué hacer')
comprobar(ver('Reintentar', 2), 'sin el ESP32, ofrece Reintentar')
captura('app-sin-conexion-360x740')

# 2. En el WiFi del colegio: la IP la dice el hosting, y después la recuerda
sh('iptables -t nat -A POSTROUTING -j MASQUERADE')
desviar(IP_COLEGIO)
urllib.request.urlopen('http://127.0.0.1:8093/aula/ip.php', urllib.parse.urlencode({'token': TOKEN, 'ip': IP_COLEGIO}).encode())
comprobar(ver('Conectado', 60), 'en el WiFi del colegio conecta con la IP que da el hosting')
hosting.terminate()
abrir()
comprobar(ver('Conectado', 30), 'sin el hosting, conecta con la última IP que funcionó')
desviar(IP_COLEGIO, False)
abrir()
comprobar(ver('Sin conexión', 60), 'si esa IP ya no responde, lo dice')

# 3. Con el ESP32 simulado en su propia red
desviar('192.168.4.1')
comprobar(ver('Conectado', 60), 'conecta solo cuando aparece el ESP32')
comprobar(ver('Apagadas'), 'muestra las luces apagadas')
tocar('Encender')
comprobar(ver('Encendidas'), 'enciende las luces')
captura('app-luces-encendidas-360x740')
time.sleep(5)
tocar('Dispositivos')
comprobar(ver('Proyector') and ver('Aire del aula'), 'lista los dispositivos')
tocar('Agregar dispositivo')
comprobar(ver('Crear y aprender'), 'abre Nuevo dispositivo')
campos = [n for n in nodos() if n[0] in ('Nombre', 'Aire del aula') and n[2] > 200]
if campos:
    _, x1, y1, x2, y2, _toc = campos[0]
    sh(f'input tap {(x1 + x2) // 2} {(y1 + y2) // 2}')
time.sleep(1)
sh('input text Ventilador')
time.sleep(1)
captura('app-nuevo-360x740')
tocar('Crear y aprender')
comprobar(ver('apretá una vez el botón de encendido'), 'explica cómo aprender')
captura('app-aprender-360x740')
comprobar(ver('quedó guardada', 20), 'aprende')
tocar('Cerrar')
comprobar(ver('Ventilador'), 'aparece el dispositivo nuevo')

# 4. Tamaños
for ancho, alto in [(320, 640), (360, 740), (412, 915), (600, 960), (768, 1024), (1280, 800), (740, 360), (915, 412)]:
    tamano(ancho, alto)
    for seccion in ('Inicio', 'Dispositivos', 'Ajustes'):
        tocar(seccion)
        captura(f'app-{seccion.lower()}-{ancho}x{alto}')
        revisar(f'{seccion} {ancho}x{alto}', ancho)
    tocar('Dispositivos')
    tocar('Señales y opciones')
    comprobar(ver('Señales guardadas'.upper(), 4) or ver('APRENDER', 1), f'abre el detalle en {ancho}x{alto}')
    captura(f'app-detalle-{ancho}x{alto}')
    revisar(f'detalle {ancho}x{alto}', ancho)
    sh('input keyevent 4')
    time.sleep(1)

# 5. Letra del sistema agrandada
tamano(360, 740)
sh('settings put system font_scale 1.5')
time.sleep(3)
for seccion in ('Inicio', 'Dispositivos'):
    tocar(seccion)
    captura(f'app-{seccion.lower()}-letra-grande-360x740')
    revisar(f'{seccion} con letra grande', 360)
sh('settings put system font_scale 1.0')

registro = sh('logcat -d -s AndroidRuntime:E')
comprobar('FATAL' not in registro, 'sin cierres inesperados')
if 'FATAL' in registro:
    print(registro[:3000])
simulado.terminate()
print('FALLAS:', len(fallas), *fallas, sep='\n - ')
sys.exit(1 if fallas else 0)
