/**
 * Arma los archivos que se suben al ESP32 (LittleFS) — Grupo 5: Control de Sistemas y Dron
 *
 * Uso: node scripts/armar-web-esp32.js
 * Deja en aula/firmware-esp32/sketch_nov17a/data/ la portada (aula/portada) y la web del dron en dron/,
 * comprimidas con gzip. La web del aula va adentro del sketch (pagina_aula.h).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const raiz = path.resolve(__dirname, '..');
const data = path.join(raiz, 'aula', 'firmware-esp32', 'sketch_nov17a', 'data');
execFileSync(process.execPath, [path.join(__dirname, 'build-apk.js'), 'esp32'], { stdio: 'inherit' });

fs.rmSync(data, { recursive: true, force: true });
let total = 0, cantidad = 0;
function meter(origen, destino) {
    for (const e of fs.readdirSync(origen, { withFileTypes: true })) {
        const o = path.join(origen, e.name), d = path.join(destino, e.name);
        if (e.isDirectory()) { meter(o, d); continue; }
        const original = fs.readFileSync(o), gz = zlib.gzipSync(original, { level: 9 });
        const conviene = gz.length < original.length * 0.95; // las imágenes y las letras ya vienen comprimidas
        fs.mkdirSync(destino, { recursive: true });
        fs.writeFileSync(conviene ? d + '.gz' : d, conviene ? gz : original);
        total += conviene ? gz.length : original.length;
        cantidad++;
    }
}
meter(path.join(raiz, 'aula', 'portada'), data);
meter(path.join(raiz, 'dist', 'esp32-dron'), path.join(data, 'dron'));
console.log(`${path.relative(raiz, data)}: ${cantidad} archivos, ${Math.round(total / 1024)} KB`);
