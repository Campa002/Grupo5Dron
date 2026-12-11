/**
 * Arma la web estática del dron a partir de backend/public — Grupo 5: Control de Sistemas y Dron
 *
 * Uso:
 *   node scripts/build-apk.js         para el APK -> capacitor/www/
 *   node scripts/build-apk.js esp32   para el ESP32 -> dist/esp32-dron/ (sin los modelos de detección: no entran)
 *
 * Con las variables VERSION_RAMA y VERSION_COMMIT (las pone el CI) escribe js/version.js con la rama, el commit
 * corto y la fecha, para que la app muestre qué versión es.
 *
 * En el APK no hay PHP: Capacitor solo sirve archivos. Por eso:
 *  - index.php se convierte en index.html sin sus bloques PHP;
 *  - las páginas (pages/*.php) se copian con el mismo nombre (la app las pide como .php)
 *    pero sin ningún bloque PHP. Las páginas no pueden depender de PHP para funcionar.
 */
const fs = require('fs');
const path = require('path');

const baseDir = path.resolve(__dirname, '..');
const APPS = {
    dron: { origen: path.join('backend', 'public'), destino: path.join('capacitor', 'www') },
    esp32: { origen: path.join('backend', 'public'), destino: path.join('dist', 'esp32-dron') },
};
const nombreApp = process.argv[2] || 'dron';
if (!APPS[nombreApp]) {
    console.error(`ERROR: app desconocida "${nombreApp}" (usá "dron" o "esp32").`);
    process.exit(1);
}
const pubDir = path.join(baseDir, APPS[nombreApp].origen);
const wwwDir = path.join(baseDir, APPS[nombreApp].destino);

// <?php ... ?> y <?= ... ?>; un bloque sin cerrar (permitido al final de un archivo PHP) llega hasta el final
const BLOQUE_PHP = /<\?(?:php|=)[\s\S]*?(?:\?>|$)/g;

function quitarPhp(texto) {
    return texto.replace(BLOQUE_PHP, '');
}

function copiarDirectorioRecursivo(origen, destino) {
    if (!fs.existsSync(destino)) fs.mkdirSync(destino, { recursive: true });
    const entradas = fs.readdirSync(origen, { withFileTypes: true });
    for (const entrada of entradas) {
        const srcPath = path.join(origen, entrada.name);
        const dstPath = path.join(destino, entrada.name);
        if (entrada.isDirectory()) {
            copiarDirectorioRecursivo(srcPath, dstPath);
        } else {
            fs.copyFileSync(srcPath, dstPath);
        }
    }
}

console.log(`Generando ${APPS[nombreApp].destino} (${nombreApp})...`);
if (fs.existsSync(wwwDir)) {
    fs.rmSync(wwwDir, { recursive: true, force: true });
}
fs.mkdirSync(wwwDir, { recursive: true });

// Copiar recursos
['css', 'js', 'img', 'pages', 'libs'].forEach(d => {
    const s = path.join(pubDir, d);
    if (fs.existsSync(s)) copiarDirectorioRecursivo(s, path.join(wwwDir, d));
});

['manifest.json', 'sw.js', 'favicon.ico'].forEach(f => {
    const s = path.join(pubDir, f);
    if (fs.existsSync(s)) fs.copyFileSync(s, path.join(wwwDir, f));
});

// Generar index.html estático sin bloques PHP
const phpSrc = fs.readFileSync(path.join(pubDir, 'index.php'), 'utf8');
fs.writeFileSync(path.join(wwwDir, 'index.html'), quitarPhp(phpSrc), 'utf8');

// Páginas: mismo nombre (.php), sin bloques PHP
const paginasDir = path.join(wwwDir, 'pages');
const paginas = fs.existsSync(paginasDir) ? fs.readdirSync(paginasDir).filter(n => n.endsWith('.php')) : [];
for (const nombre of paginas) {
    const ruta = path.join(paginasDir, nombre);
    const original = fs.readFileSync(ruta, 'utf8');
    const limpio = quitarPhp(original);
    if (limpio !== original) {
        console.log(`  pages/${nombre}: se quitaron bloques PHP (en el APK no hay PHP)`);
        fs.writeFileSync(ruta, limpio, 'utf8');
    }
}

// Versión (la escribe el CI: VERSION_RAMA y VERSION_COMMIT). Sin esas variables queda la del repo: "versión local"
if (process.env.VERSION_RAMA) {
    const version = {
        rama: process.env.VERSION_RAMA,
        commit: String(process.env.VERSION_COMMIT || '').slice(0, 7),
        fecha: new Date().toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric' }),
    };
    fs.writeFileSync(path.join(wwwDir, 'js', 'version.js'),
        `// Escrito por scripts/build-apk.js al compilar\nconst VERSION_APP = Object.freeze(${JSON.stringify(version)});\n`, 'utf8');
    console.log(`  Versión: ${version.rama} · ${version.commit} · ${version.fecha}`);
}

// ESP32: sin modelos ni TensorFlow (no entran en 4 MB) y con el seguimiento apagado
if (nombreApp === 'esp32') {
    for (const lib of ['tfjs', 'coco-ssd', 'mobilenet', 'blazeface', 'nanotrack']) fs.rmSync(path.join(wwwDir, 'libs', lib), { recursive: true });
    fs.rmSync(path.join(wwwDir, 'sw.js'));
    const cambiar = (archivo, buscar, poner) => {
        const ruta = path.join(wwwDir, archivo);
        const texto = fs.readFileSync(ruta, 'utf8');
        if (!buscar.test(texto)) throw new Error(`${archivo}: no está ${buscar}`);
        fs.writeFileSync(ruta, texto.replace(buscar, poner));
    };
    cambiar('index.html', /\s*<script src="libs\/tfjs\/tf\.min\.js"><\/script>\s*<script src="libs\/coco-ssd\/coco-ssd\.min\.js"><\/script>/, '');
    cambiar(path.join('js', 'plataforma.js'), /SEGUIMIENTO: true/, 'SEGUIMIENTO: false');
}

// Control final: no puede quedar código PHP en lo que sirve Capacitor
const conPhp = ['index.html', ...paginas.map(n => `pages/${n}`)]
    .filter(r => /<\?(?:php|=)/.test(fs.readFileSync(path.join(wwwDir, r), 'utf8')));
if (conPhp.length) {
    console.error(`ERROR: quedó código PHP en www/: ${conPhp.join(', ')}`);
    process.exit(1);
}

console.log(`${APPS[nombreApp].destino} generado con éxito (index.html y ${paginas.length} páginas .php sin PHP).`);
