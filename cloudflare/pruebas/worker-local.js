// El Worker en la PC, sin Cloudflare ni wrangler: la misma lógica (src/logica.js) con un KV en memoria.
// Lo usa la prueba de la app del aula en el emulador (aula/pruebas/capturas_app.py).
//
// Uso: HOSTING_TOKEN=<32 letras o más> node cloudflare/pruebas/worker-local.js [puerto]
// Atiende /aula/ip.php y /aula/ como en Cloudflare; los archivos de la portada no están (404).
import http from 'node:http';
import { atender } from '../src/logica.js';

const puerto = Number(process.argv[2] || 8093);
const datos = new Map();
const env = {
    HOSTING_TOKEN: process.env.HOSTING_TOKEN,
    AULA: {
        async get(clave) { return datos.has(clave) ? datos.get(clave) : null; },
        async put(clave, valor) { datos.set(clave, valor); }
    },
    ASSETS: { async fetch() { return new Response('No encontrado.', { status: 404 }); } }
};

http.createServer(async (pedido, respuesta) => {
    const partes = [];
    for await (const parte of pedido) partes.push(parte);
    const cuerpo = partes.length ? Buffer.concat(partes) : undefined;
    const r = await atender(new Request(`http://${pedido.headers.host}${pedido.url}`, {
        method: pedido.method,
        headers: pedido.headers,
        body: ['GET', 'HEAD'].includes(pedido.method) ? undefined : cuerpo
    }), env);
    respuesta.writeHead(r.status, Object.fromEntries(r.headers));
    respuesta.end(Buffer.from(await r.arrayBuffer()));
}).listen(puerto, '0.0.0.0');
