/**
 * Pruebas del menú y de la versión (11/12):
 *  - "Probar seguimiento" (#/seguimiento, la cámara del celular) está en el menú normal, después de Cabina, y en
 *    el Inicio como botón secundario; Prueba Tello, Sensores y Configuración siguen solo con el modo técnico.
 *  - La versión: vacía en el repo ("Versión local"); al compilar, scripts/build-apk.js la escribe con la rama,
 *    el commit corto y la fecha.
 *
 * Ejecutar: node --test tests/
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const raiz = path.resolve(__dirname, '..');
const leer = rel => fs.readFileSync(path.join(raiz, rel), 'utf8');

function rutas(nombre) {
    const m = new RegExp(`const ${nombre} = \\[([^\\]]*)\\]`).exec(leer('backend/public/js/app.js'));
    assert.ok(m, `no está ${nombre} en app.js`);
    return [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]);
}

test('#/seguimiento es una ruta normal; las otras pantallas de prueba siguen siendo del modo técnico', () => {
    assert.ok(rutas('RUTAS_DRON').includes('seguimiento'));
    assert.deepEqual(rutas('RUTAS_TECNICAS').sort(), ['config-dron', 'prueba-tello', 'sensores']);
});

test('menú: Inicio, Cabina y Probar seguimiento sin el modo técnico; las técnicas con solo-tecnico', () => {
    const html = leer('backend/public/index.php');
    const enlaces = [...html.matchAll(/<a href="#\/([\w-]+)" class="([^"]*menu-lateral__enlace[^"]*)"[^>]*>([^<]+)<\/a>/g)]
        .map(m => ({ ruta: m[1], tecnico: /\bsolo-tecnico\b/.test(m[2]), texto: m[3] }));
    const normales = enlaces.filter(e => !e.tecnico).map(e => e.ruta);
    assert.deepEqual(normales, ['inicio', 'dron', 'seguimiento']);
    assert.equal(enlaces.find(e => e.ruta === 'seguimiento').texto, 'Probar seguimiento');
    for (const r of ['prueba-tello', 'sensores', 'config-dron']) assert.ok(enlaces.find(e => e.ruta === r)?.tecnico, `${r} tiene que ser técnica`);
});

test('inicio: el principal sigue siendo Entrar a la cabina; la prueba con la cámara es secundaria; muestra la versión', () => {
    const html = leer('backend/public/pages/inicio.php');
    assert.match(html, /<a href="#\/dron" class="btn btn-primary[^"]*">Entrar a la cabina<\/a>/);
    assert.match(html, /<a href="#\/seguimiento" class="btn btn-outline-primary[^"]*">Probar seguimiento con la cámara<\/a>/);
    assert.equal((html.match(/btn-primary\b/g) || []).length, 1, 'un solo botón principal');
    assert.match(html, /data-version-app/);
});

test('la pantalla de la cámara dice que no mueve el dron, y lo técnico queda en el modo técnico', () => {
    const html = leer('backend/public/pages/seguimiento.php');
    assert.match(html, /Prueba con la cámara del celular: no mueve el dron\./);
    const clases = id => (new RegExp(`<[^>]*id="${id}"[^>]*>`).exec(html) || [''])[0];
    assert.match(clases('seg-chip-fps'), /class="[^"]*\bsolo-tecnico\b/);
    assert.match(clases('seg-rendimiento'), /class="[^"]*\bsolo-tecnico\b/);
    assert.match(html, /Con menos de 3, el dron se quedaría quieto\./);
});

test('versión: vacía en el repo y escrita por build-apk.js al compilar', () => {
    assert.match(leer('backend/public/js/version.js'), /VERSION_APP = Object\.freeze\(\{ rama: '', commit: '', fecha: '' \}\)/);
    execFileSync(process.execPath, [path.join(raiz, 'scripts/build-apk.js'), 'dron'], {
        env: { ...process.env, VERSION_RAMA: 'rama-de-prueba', VERSION_COMMIT: 'abcdef1234567' }, stdio: 'pipe',
    });
    const escrita = fs.readFileSync(path.join(raiz, 'capacitor/www/js/version.js'), 'utf8');
    const v = JSON.parse(/Object\.freeze\((\{.*\})\)/.exec(escrita)[1]);
    assert.equal(v.rama, 'rama-de-prueba');
    assert.equal(v.commit, 'abcdef1');
    assert.match(v.fecha, /^\d{2}\/\d{2}\/\d{4}$/);
});
