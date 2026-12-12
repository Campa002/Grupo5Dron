// Lógica del Worker de Cloudflare — Grupo 5: Control de Sistemas y Dron
// (aparte de src/worker.js: Workers toma cada exportación del módulo principal como un punto de entrada)
//
// Reemplaza al servidor viejo (OVH, dado de baja el 11/12/2026) con el mismo contrato:
//   POST /aula/ip.php  token, ip   el ESP32 avisa su dirección en el WiFi del colegio
//   GET  /aula/ip.php              {ip, hace} o 404: la usa la app del aula (Esp32.buscar)
//   GET  /aula/                    lleva a http://IP/aula/ del ESP32 (link fijo, el del QR de la carcasa)
//   GET  /descargas/grupo5-*.apk   los APK (si no están en el Worker, los de GitHub Releases)
// Todo lo demás (la portada, la web del dron) son archivos estáticos: los sirve Cloudflare sin pasar por acá.
//
// La IP se guarda en Workers KV (binding AULA): una sola clave, con la IP y la hora. El ESP32 avisa cada
// 10 minutos (144 escrituras por día; el plan gratis permite 1000) y solo se escribe con el token bueno.

export const VIGENCIA_S = 30 * 60;
export const CLAVE_IP = 'ip';
const RELEASES = 'https://github.com/Campa002/Grupo5Dron/releases/latest/download/';
const APKS = new Set(['grupo5-aula.apk', 'grupo5-dron.apk']);
const TIPO_APK = 'application/vnd.android.package-archive';

const OCTETO = '(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
const IPV4 = new RegExp(`^${OCTETO}(\\.${OCTETO}){3}$`);

/** Solo direcciones de una red local: con esto el link nunca puede llevar a un sitio de internet. */
export function esIpLocal(ip) {
    return typeof ip === 'string' && IPV4.test(ip) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
}

/** {ip, hace} (segundos), o null si no hay un aviso de los últimos 30 minutos o lo guardado no sirve. */
export async function ipVigente(env, ahoraS = Math.floor(Date.now() / 1000)) {
    let datos = null;
    try {
        datos = JSON.parse((await env.AULA.get(CLAVE_IP, { cacheTtl: 30 })) || 'null');
    } catch (_) {
        return null;
    }
    const ip = datos?.ip;
    const hace = ahoraS - Number(datos?.hora);
    if (!esIpLocal(ip) || !Number.isFinite(hace) || hace > VIGENCIA_S) return null;
    return { ip, hace: Math.max(0, hace) };
}

/** Compara el token sin que el tiempo de la respuesta dependa de cuántas letras coinciden. */
async function mismoToken(a, b) {
    const codificar = t => crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
    const [x, y] = (await Promise.all([codificar(a), codificar(b)])).map(h => new Uint8Array(h));
    let distinto = 0;
    for (let i = 0; i < x.length; i++) distinto |= x[i] ^ y[i];
    return distinto === 0;
}

function json(codigo, datos) {
    return new Response(JSON.stringify(datos), {
        status: codigo,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
}

function redirigir(destino, codigo = 302, extra = {}) {
    return new Response(null, { status: codigo, headers: { Location: destino, ...extra } });
}

async function datosDelPedido(request) {
    const tipo = request.headers.get('Content-Type') || '';
    if (tipo.includes('multipart/form-data')) {
        const f = await request.formData();
        return { token: f.get('token'), ip: f.get('ip') };
    }
    const p = new URLSearchParams(await request.text());
    return { token: p.get('token'), ip: p.get('ip') };
}

/** /aula/ip.php: el mismo contrato que el ip.php del servidor viejo. */
async function ipPhp(request, env) {
    if (request.method === 'GET') {
        const actual = await ipVigente(env);
        return actual ? json(200, actual) : json(404, { message: 'El equipo del aula no está conectado.' });
    }
    if (request.method !== 'POST') return json(405, { message: 'Método no permitido.' });

    // HOSTING_TOKEN es un secreto del Worker (lo carga el CI); es el mismo que HOSTING_TOKEN en secrets.h
    const token = typeof env.HOSTING_TOKEN === 'string' ? env.HOSTING_TOKEN : '';
    if (token.length < 32) return json(503, { message: 'Falta configurar el token (de 32 letras o más).' });
    const { token: recibido, ip } = await datosDelPedido(request);
    if (typeof recibido !== 'string' || !(await mismoToken(token, recibido))) {
        return json(403, { message: 'Token incorrecto.' });
    }
    if (!esIpLocal(ip)) return json(400, { message: 'La dirección tiene que ser de una red local.' });
    try {
        // KV borra la clave sola un rato después de vencida; el vencimiento de verdad lo controla ipVigente
        await env.AULA.put(CLAVE_IP, JSON.stringify({ ip, hora: Math.floor(Date.now() / 1000) }),
            { expirationTtl: VIGENCIA_S + 300 });
    } catch (_) {
        return json(500, { message: 'No se pudo guardar la dirección.' });
    }
    return json(200, { success: true });
}

const PAGINA_DESCONECTADA = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#0b1220">
<title>Grupo 5 - Aula</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="/estilo.css">
</head>
<body>
<main>
<p class="etiqueta">Grupo 5 &middot; Aula</p>
<h1>El equipo del aula no est&aacute; conectado</h1>
<section class="tarjeta separada">
  <p>No avis&oacute; su direcci&oacute;n en los &uacute;ltimos 30 minutos. Fijate que est&eacute; enchufado.</p>
  <p class="suave">Si est&aacute;s en el aula, conectate a la red <b>IR-UNIVERSAL</b> y entr&aacute; a <a href="http://192.168.4.1/aula/">192.168.4.1/aula/</a>.</p>
  <a class="boton principal" href="./">Probar de nuevo</a>
</section>
</main>
</body>
</html>
`;

/** /aula/: dirección fija del aula; lleva a la IP actual del ESP32 en el WiFi del colegio. */
async function aula(env) {
    const actual = await ipVigente(env);
    if (actual) return redirigir(`http://${actual.ip}/aula/`, 302, { 'Cache-Control': 'no-store' });
    return new Response(PAGINA_DESCONECTADA, {
        status: 503,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
}

/** Un APK: el que se subió con el Worker o, si no está (por ejemplo, pesa más de 25 MiB), el de Releases. */
async function apk(request, env, nombre) {
    const desdeArchivos = await env.ASSETS.fetch(new Request(new URL(`/descargas/${nombre}`, request.url), request));
    if (!desdeArchivos.ok) return redirigir(RELEASES + nombre, 302, { 'Cache-Control': 'no-cache' });
    const encabezados = new Headers(desdeArchivos.headers);
    encabezados.set('Content-Type', TIPO_APK);
    encabezados.set('Cache-Control', 'no-cache'); // que siempre se baje la última versión
    return new Response(desdeArchivos.body, { status: desdeArchivos.status, headers: encabezados });
}

/** Atiende un pedido (lo llama el Worker, src/worker.js). */
export async function atender(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/aula/ip.php') return ipPhp(request, env);
    if (pathname === '/aula') return redirigir('/aula/');
    if (pathname === '/aula/' || pathname === '/aula/index.php') return aula(env);

    // Los links viejos de los APK (/apk/...) y los de la página de descargas
    const apkPedido = pathname.match(/^\/(?:apk|descargas)\/([^/]+)$/)?.[1];
    if (apkPedido && APKS.has(apkPedido)) return apk(request, env, apkPedido);
    // La página de descargas ahora es la portada (el ESP32 manda a /descargas/)
    if (pathname === '/descargas' || pathname === '/descargas/' || pathname === '/descargas/index.html') {
        return redirigir('/');
    }
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response('No encontrado.', { status: 404 });
}
