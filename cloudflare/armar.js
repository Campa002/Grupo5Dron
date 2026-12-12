// Arma cloudflare/publico/ (los archivos estáticos del Worker) — Grupo 5
//
// Uso (desde cualquier carpeta):
//   node cloudflare/armar.js [--apk carpeta-con-los-apk] [--version "v80 · c00f4b5 · 12/12/2026"]
//
// Deja en cloudflare/publico/ (ignorada por git):
//   index.html, estilo.css, qrcode.js   la portada, con la versión y los botones de descarga
//   dron/                                la web del dron (simulador), la misma que empaqueta el APK
//   descargas/grupo5-*.apk               los APK, si se pasó --apk y pesan 25 MiB o menos (límite del plan gratis);
//                                        si no están, el Worker manda a los de GitHub Releases
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.join(AQUI, '..');
const PUBLICO = path.join(AQUI, 'publico');
const MAX_ARCHIVO = 25 * 1024 * 1024; // por archivo, en el plan gratis de Workers
const MAX_ARCHIVOS = 20000;
const APKS = ['grupo5-dron.apk', 'grupo5-aula.apk'];
// Nunca van publicados
const PROHIBIDOS = /(^|\/)(config\.php|config\.h|secrets\.h|\.dev\.vars|\.env)$|\.(php|keystore|jks|b64|log|sql|md)$/i;

function argumento(nombre) {
    const i = process.argv.indexOf(nombre);
    return i > 0 ? process.argv[i + 1] : undefined;
}

const escaparHtml = t => t.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function archivos(carpeta) {
    return fs.readdirSync(carpeta, { recursive: true, withFileTypes: true })
        .filter(e => e.isFile())
        .map(e => path.join(e.parentPath ?? e.path, e.name));
}

export function armar({ carpetaApk, version = 'local', destino = PUBLICO } = {}) {
    const PUBLICO = destino;
    fs.rmSync(PUBLICO, { recursive: true, force: true });
    fs.mkdirSync(path.join(PUBLICO, 'descargas'), { recursive: true });

    // Portada
    for (const nombre of fs.readdirSync(path.join(AQUI, 'sitio'))) {
        const origen = path.join(AQUI, 'sitio', nombre);
        if (nombre.endsWith('.html')) {
            const texto = fs.readFileSync(origen, 'utf8').replaceAll('{{VERSION}}', escaparHtml(version));
            fs.writeFileSync(path.join(PUBLICO, nombre), texto);
        } else {
            fs.copyFileSync(origen, path.join(PUBLICO, nombre));
        }
    }

    // Web del dron: la misma que va en el APK (index.html sin PHP)
    execFileSync(process.execPath, [path.join(RAIZ, 'scripts', 'build-apk.js'), 'dron'], { stdio: 'inherit', cwd: RAIZ });
    fs.cpSync(path.join(RAIZ, 'capacitor', 'www'), path.join(PUBLICO, 'dron'), { recursive: true });

    // APK
    const apks = {};
    for (const nombre of APKS) {
        const origen = carpetaApk && path.join(carpetaApk, nombre);
        if (!origen || !fs.existsSync(origen)) {
            apks[nombre] = 'no está: se descarga de GitHub Releases';
            continue;
        }
        const tamano = fs.statSync(origen).size;
        if (tamano > MAX_ARCHIVO) {
            apks[nombre] = `pesa ${(tamano / 1048576).toFixed(1)} MiB (más de 25): se descarga de GitHub Releases`;
            continue;
        }
        fs.copyFileSync(origen, path.join(PUBLICO, 'descargas', nombre));
        apks[nombre] = `${(tamano / 1048576).toFixed(1)} MiB, en el Worker`;
    }

    // Controles: límites del plan gratis y nada que no tenga que publicarse
    const lista = archivos(PUBLICO);
    if (lista.length > MAX_ARCHIVOS) throw new Error(`Son ${lista.length} archivos (el máximo es ${MAX_ARCHIVOS}).`);
    for (const archivo of lista) {
        const rel = path.relative(PUBLICO, archivo).split(path.sep).join('/');
        // Las vistas del dron son .php sin código PHP (build-apk.js lo controla): la app no depende del tipo
        const vistaDelDron = /^dron\/pages\/[\w-]+\.php$/.test(rel) && !/<\?(php|=)/.test(fs.readFileSync(archivo, 'utf8'));
        if (PROHIBIDOS.test(rel) && !vistaDelDron) throw new Error(`${rel} no puede publicarse.`);
        if (fs.statSync(archivo).size > MAX_ARCHIVO) throw new Error(`${rel} pesa más de 25 MiB.`);
        if (fs.readFileSync(archivo).includes('{{VERSION}}')) throw new Error(`${rel}: quedó {{VERSION}} sin reemplazar.`);
    }
    return { archivos: lista.length, apks };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        const r = armar({ carpetaApk: argumento('--apk'), version: argumento('--version') || 'local' });
        console.log(`cloudflare/publico armado: ${r.archivos} archivos.`);
        for (const [nombre, estado] of Object.entries(r.apks)) console.log(`  ${nombre}: ${estado}`);
    } catch (e) {
        console.error(`ERROR: ${e.message}`);
        process.exit(1);
    }
}
