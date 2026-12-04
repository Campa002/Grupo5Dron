// Web del aula: la sirve el ESP32 (GET / y GET /aula/). Todo adentro, sin internet.
// Usa los mismos endpoints que la app: /status, /luces, /signals, /learn, /learning, /cancel, /label, /delete y /transmit.
#pragma once

const char PAGINA_AULA[] PROGMEM = R"PAGINA(<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#0b1220">
<title>Grupo 5 - Aula</title>
<link rel="icon" href="data:,">
<style>
:root{color-scheme:dark;--fondo:#0b1220;--tarjeta:#111b2e;--borde:#24344f;--texto:#e2e8f0;--suave:#a3afc2;--azul:#2563eb;--celeste:#93c5fd;--verde:#4ade80;--ambar:#fbbf24;--rojo:#f87171}
*{box-sizing:border-box}
[hidden]{display:none!important}
header a{color:inherit;display:inline-block;padding:.5rem 0}
body{margin:0;background:var(--fondo);color:var(--texto);font:1rem/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header{padding:.25rem 1rem;border-bottom:1px solid var(--borde);font-weight:600;text-transform:uppercase}
main{max-width:70rem;margin:0 auto;padding:1rem 1rem 5rem}
h1,h2,h3,p{margin:0}
h2{font-size:1.125rem;text-transform:uppercase}
h3{font-size:1.0625rem;overflow-wrap:anywhere}
.etiqueta{font-size:.75rem;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:var(--celeste);margin-bottom:.25rem}
.suave{color:var(--suave);font-size:.875rem}
.fila{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center}
.fila>.crece{flex:1 1 8rem;min-width:0}
.tarjeta{border:1px solid var(--borde);border-radius:.5rem;background:var(--tarjeta);padding:1rem;min-width:0}
.arriba,.lista{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr))}
.lista{grid-template-columns:repeat(auto-fill,minmax(min(100%,18rem),1fr));margin-top:1rem}
section{margin-bottom:2rem}
.estado{font-size:1.25rem;font-weight:700;margin-bottom:.5rem}
.punto{display:inline-block;width:.6rem;height:.6rem;border-radius:50%;background:var(--suave);margin-right:.5rem}
.si .punto{background:var(--verde)}.no .punto{background:var(--rojo)}.luz .punto{background:var(--ambar)}
button{min-height:2.75rem;padding:.375rem .875rem;border:1px solid #475569;border-radius:.375rem;background:transparent;color:#cbd5e1;font:inherit;cursor:pointer}
button:hover{background:#1e293b}
button:focus-visible,input:focus-visible,summary:focus-visible{outline:2px solid var(--celeste);outline-offset:2px}
button:disabled{color:#8391a7;border-color:#3e4c63;cursor:default;background:transparent}
.boton{display:inline-flex;align-items:center;min-height:2.75rem;padding:.375rem .875rem;border:1px solid;border-radius:.375rem;text-decoration:none}
.boton:focus-visible{outline:2px solid var(--celeste);outline-offset:2px}
.principal{background:var(--azul);border-color:var(--azul);color:#fff}
.principal:hover{background:#1d4ed8}
.principal:disabled{background:#1e3a7a;border-color:#1e3a7a;color:#b6c4de}
.azul{border-color:var(--azul);color:var(--celeste)}
.peligro{border-color:#b91c1c;color:#fca5a5}
details{margin-top:.75rem;border-top:1px solid var(--borde)}
summary{min-height:2.75rem;display:flex;align-items:center;color:var(--celeste);cursor:pointer;list-style:none}
summary::after{content:"";margin:0 .375rem 0 auto;width:.5rem;height:.5rem;border:solid;border-width:0 2px 2px 0;transform:rotate(45deg)}
details[open] summary::after{transform:rotate(-135deg)}
summary::-webkit-details-marker{display:none}
details .fila{margin-bottom:.5rem}
dialog{width:min(28rem,calc(100vw - 2rem));border:1px solid var(--borde);border-radius:.5rem;background:var(--tarjeta);color:var(--texto);padding:1.25rem}
dialog::backdrop{background:rgba(0,0,0,.7)}
dialog h2{margin-bottom:.75rem}
label{display:block;font-size:.875rem;color:var(--suave);margin-bottom:.25rem}
input[type=text]{width:100%;min-height:2.75rem;padding:.375rem .75rem;border:1px solid #475569;border-radius:.375rem;background:var(--fondo);color:var(--texto);font:inherit}
.opcion{display:flex;align-items:center;gap:.5rem;min-height:2.75rem;color:var(--texto);font-size:1rem;margin:0}
.opcion input{width:1.25rem;height:1.25rem;accent-color:var(--azul)}
#aviso{position:fixed;left:1rem;right:1rem;bottom:1rem;max-width:28rem;margin:0 auto;padding:.75rem 1rem;border-left:4px solid var(--celeste);border-radius:.375rem;background:#16233b;box-shadow:0 0 0 1px var(--borde)}
#aviso.mal{border-left-color:var(--rojo)}
</style>
</head>
<body>
<header><a href="/">Grupo 5</a> &middot; Aula</header>
<main>
<section class="arriba">
  <div class="tarjeta">
    <p class="etiqueta">Conexi&oacute;n</p>
    <p class="estado" id="conexion"><span class="punto"></span><span>Comprobando...</span></p>
    <p class="suave" id="conexion-ayuda">Buscando el equipo del aula.</p>
    <button id="reintentar" class="principal" hidden style="margin-top:.75rem">Reintentar</button>
  </div>
  <div class="tarjeta">
    <p class="etiqueta">Luces</p>
    <p class="estado" id="luces"><span class="punto"></span><span>--</span></p>
    <div class="fila">
      <button id="luces-on" class="principal crece" disabled>Encender</button>
      <button id="luces-off" class="crece" disabled>Apagar</button>
    </div>
  </div>
</section>
<section>
  <div class="fila">
    <div class="crece">
      <p class="etiqueta">Dispositivos</p>
      <h2>Equipos por control remoto</h2>
    </div>
    <button id="agregar" class="azul" disabled>Agregar dispositivo</button>
  </div>
  <p class="suave" id="vacio" hidden style="margin-top:1rem">Todav&iacute;a no hay dispositivos. Toc&aacute; Agregar dispositivo y ense&ntilde;ale los botones de su control.</p>
  <div class="lista" id="lista"></div>
</section>
<section>
  <p class="etiqueta">App para Android</p>
  <p class="suave" style="margin-bottom:.75rem">Para descargarla hace falta internet: el WiFi del colegio tiene; IR-UNIVERSAL no.</p>
  <a class="azul boton" href="/descargas">Descargar app</a>
</section>
</main>

<dialog id="d-nuevo"><form method="dialog">
  <h2>Nuevo dispositivo</h2>
  <label for="nuevo-nombre">Nombre</label>
  <input type="text" id="nuevo-nombre" maxlength="31" placeholder="Aire del aula" autocomplete="off">
  <p class="suave" style="margin-top:.75rem">Primera se&ntilde;al que vas a guardar:</p>
  <label class="opcion"><input type="radio" name="nueva-accion" value="ON" checked>Encendido</label>
  <label class="opcion"><input type="radio" name="nueva-accion" value="OFF">Apagado</label>
  <div class="fila" style="margin-top:1rem"><button value="ok" class="principal crece">Crear y aprender</button><button value="" formnovalidate class="crece">Cancelar</button></div>
</form></dialog>

<dialog id="d-nombre"><form method="dialog">
  <h2>Renombrar</h2>
  <label for="nombre">Nombre nuevo</label>
  <input type="text" id="nombre" maxlength="31" autocomplete="off">
  <div class="fila" style="margin-top:1rem"><button value="ok" class="principal crece">Guardar</button><button value="" class="crece">Cancelar</button></div>
</form></dialog>

<dialog id="d-borrar"><form method="dialog">
  <h2>Borrar</h2>
  <p id="borrar-texto"></p>
  <div class="fila" style="margin-top:1rem"><button value="ok" class="peligro crece">Borrar</button><button value="" class="crece">Cancelar</button></div>
</form></dialog>

<dialog id="d-aprender">
  <h2>Aprender</h2>
  <p id="aprender-texto"></p>
  <div class="fila" style="margin-top:1rem"><button id="aprender-boton" class="crece">Cancelar</button></div>
</dialog>

<div id="aviso" role="status" hidden></div>

<script>
'use strict';
const $ = id => document.getElementById(id);
const ACCIONES = { ON: 'Encendido', OFF: 'Apagado' };
const esOn = a => /^(on|encender)$/i.test(a), esOff = a => /^(off|apagar)$/i.test(a);
const nombreAccion = a => esOn(a) ? 'Encendido' : esOff(a) ? 'Apagado' : a || 'Sin nombre';
// El ESP32 cuenta bytes: una letra con acento ocupa dos
const entra = (t, max) => new TextEncoder().encode(t).length < max;
const ERROR_RED = 'Conectate al WiFi del colegio o a la red IR-UNIVERSAL.';
let conectado = null, aprendiendo = false, relojAviso = 0, cola = Promise.resolve();

// El ESP32 atiende de a un pedido: van en fila
function pedir(ruta, datos) {
  const uno = async () => {
    const corte = new AbortController(), t = setTimeout(() => corte.abort(), 6000);
    try {
      const r = await fetch(ruta, datos ? { method: 'POST', body: new URLSearchParams(datos), signal: corte.signal } : { signal: corte.signal, cache: 'no-store' });
      const texto = await r.text();
      let json = {};
      try { json = JSON.parse(texto); } catch (e) { json = { message: texto }; }
      return { ok: r.ok && json.success !== false, json, mensaje: json.message || '' };
    } catch (e) {
      pintarConexion(false);
      return { ok: false, json: {}, mensaje: ERROR_RED };
    } finally { clearTimeout(t); }
  };
  return cola = cola.then(uno, uno);
}

function avisar(texto, mal) {
  const a = $('aviso');
  a.textContent = texto; a.className = mal ? 'mal' : ''; a.hidden = false;
  clearTimeout(relojAviso); relojAviso = setTimeout(() => { a.hidden = true; }, 4000);
}

function pintarConexion(si) {
  conectado = si;
  const c = $('conexion');
  c.className = 'estado ' + (si ? 'si' : 'no');
  c.lastElementChild.textContent = si ? 'Conectado' : 'Sin conexión';
  $('conexion-ayuda').textContent = si ? 'El equipo del aula responde.' : ERROR_RED;
  $('reintentar').hidden = si;
  for (const id of ['luces-on', 'luces-off', 'agregar']) $(id).disabled = !si;
}

function pintarLuces(estado) {
  const l = $('luces');
  l.className = 'estado ' + (estado === 'on' ? 'luz' : '');
  l.lastElementChild.textContent = estado === 'on' ? 'Encendidas' : 'Apagadas';
  $('luces-on').className = 'crece' + (estado === 'on' ? '' : ' principal');
  $('luces-off').className = 'crece' + (estado === 'on' ? ' principal' : '');
}

async function cargar() {
  const e = await pedir('/status');
  if (!e.ok) return;
  pintarConexion(e.mensaje.trim() === 'IR UNIVERSAL OK');
  const l = await pedir('/luces');
  if (l.ok) pintarLuces(l.json.estado);
  await cargarLista();
}

async function cargarLista() {
  const r = await pedir('/signals');
  if (!r.ok) return;
  const grupos = new Map();
  for (const s of r.json.signals) (grupos.get(s.device) || grupos.set(s.device, []).get(s.device)).push(s);
  const abiertos = new Set([...document.querySelectorAll('details[open]')].map(d => d.dataset.n));
  const nombres = [...grupos.keys()].sort((a, b) => a.localeCompare(b, 'es'));
  $('vacio').hidden = nombres.length > 0;
  $('lista').replaceChildren(...nombres.map(n => tarjeta(n, grupos.get(n), abiertos.has(n))));
}

function boton(texto, clase, alTocar) {
  const b = document.createElement('button');
  b.textContent = texto; b.className = clase;
  if (alTocar) b.addEventListener('click', alTocar); else b.disabled = true;
  return b;
}
function caja(clase, ...hijos) {
  const d = document.createElement('div');
  d.className = clase; d.append(...hijos);
  return d;
}

function tarjeta(nombre, senales, abierto) {
  const on = senales.find(s => esOn(s.action)), off = senales.find(s => esOff(s.action));
  const h = document.createElement('h3'); h.textContent = nombre; h.style.marginBottom = '.75rem';
  const mas = document.createElement('details'), sm = document.createElement('summary');
  mas.dataset.n = nombre; mas.open = abierto; sm.textContent = 'Opciones';
  const filas = senales.map(s => {
    const t = document.createElement('span'); t.className = 'crece'; t.textContent = nombreAccion(s.action);
    return caja('fila', t, boton('Borrar', 'peligro', () => borrar([s], `¿Borrar la señal "${nombreAccion(s.action)}" de ${nombre}?`)));
  });
  mas.append(sm,
    caja('fila', boton('Aprender encendido', 'azul crece', () => aprender(nombre, 'ON')), boton('Aprender apagado', 'azul crece', () => aprender(nombre, 'OFF'))),
    ...filas,
    caja('fila', boton('Renombrar', 'crece', () => renombrar(nombre, senales)), boton('Borrar dispositivo', 'peligro crece', () => borrar(senales, `¿Borrar ${nombre} con todas sus señales?`))));
  return caja('tarjeta', h, caja('fila',
    boton(on ? 'Encender' : 'Encender: sin señal', 'azul crece', on && (e => transmitir(e.target, on.id))),
    boton(off ? 'Apagar' : 'Apagar: sin señal', 'crece', off && (e => transmitir(e.target, off.id)))), mas);
}

async function transmitir(b, id) {
  b.disabled = true;
  const r = await pedir('/transmit', { id });
  b.disabled = false;
  avisar(r.ok ? 'Señal enviada.' : r.mensaje, !r.ok);
}

function abrir(id) {
  const d = $(id);
  d.returnValue = '';
  d.showModal();
  return new Promise(ok => d.addEventListener('close', () => ok(d.returnValue === 'ok'), { once: true }));
}

async function borrar(senales, texto) {
  $('borrar-texto').textContent = texto;
  if (!await abrir('d-borrar')) return;
  for (const s of senales) {
    const r = await pedir('/delete', { id: s.id });
    if (!r.ok) { avisar(r.mensaje, true); break; }
  }
  await cargarLista();
}

async function renombrar(nombre, senales) {
  $('nombre').value = nombre;
  if (!await abrir('d-nombre')) return;
  const nuevo = $('nombre').value.trim();
  if (!nuevo || nuevo === nombre) return;
  if (!entra(nuevo, 32)) return avisar('El nombre es muy largo.', true);
  for (const s of senales) {
    const r = await pedir('/label', { id: s.id, device: nuevo, action: s.action || 'ON' });
    if (!r.ok) { avisar(r.mensaje, true); break; }
  }
  await cargarLista();
}

async function aprender(nombre, accion) {
  const r = await pedir('/learn', { device: nombre, action: accion });
  if (!r.ok) return avisar(r.mensaje, true);
  aprendiendo = true;
  const d = $('d-aprender'), b = $('aprender-boton');
  $('aprender-texto').textContent = `Apuntá el control de ${nombre} al receptor y apretá una vez el botón de ${ACCIONES[accion].toLowerCase()}.`;
  b.textContent = 'Cancelar'; b.className = 'crece';
  d.showModal();
  while (aprendiendo) {
    await new Promise(ok => setTimeout(ok, 500));
    if (!aprendiendo) return;
    const e = await pedir('/learning');
    if (e.ok && e.json.status !== 'learning') {
      aprendiendo = false;
      $('aprender-texto').textContent = e.json.status === 'success' ? 'Listo: la señal quedó guardada.' : e.mensaje;
      b.textContent = 'Cerrar'; b.className = 'principal crece';
      await cargarLista();
    } else if (!e.ok) {
      $('aprender-texto').textContent = ERROR_RED;
    }
  }
}
async function cerrarAprender() {
  if (aprendiendo) { aprendiendo = false; await pedir('/cancel', {}); }
  if ($('d-aprender').open) $('d-aprender').close();
}

$('aprender-boton').addEventListener('click', cerrarAprender);
$('d-aprender').addEventListener('cancel', e => { e.preventDefault(); cerrarAprender(); });
$('reintentar').addEventListener('click', cargar);
for (const e of ['on', 'off']) $('luces-' + e).addEventListener('click', async () => {
  const r = await pedir('/luces', { estado: e });
  if (r.ok) pintarLuces(r.json.estado);
  avisar(r.mensaje, !r.ok);
});
$('agregar').addEventListener('click', async () => {
  $('nuevo-nombre').value = '';
  if (!await abrir('d-nuevo')) return;
  const n = $('nuevo-nombre').value.trim();
  if (!n) return avisar('Escribí un nombre.', true);
  if (!entra(n, 32)) return avisar('El nombre es muy largo.', true);
  aprender(n, document.querySelector('[name=nueva-accion]:checked').value);
});
// Las luces o la lista pueden cambiar desde otro celular
setInterval(() => { if (!document.hidden && !aprendiendo && !document.querySelector('dialog[open]')) cargar(); }, 8000);
cargar();
</script>
</body>
</html>
)PAGINA";
