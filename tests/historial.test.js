/**
 * Pruebas automáticas del historial de detección guardado en el teléfono.
 *
 * Ejecutar: node --test tests/
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Historial } = require('../backend/public/js/dron-seguimiento-ui.js');

const CLAVE = 'grupo5dron_historial';
const entrada = (n) => ({ color: 'exito', texto: `Siguiendo: Persona ${n}`, porcentaje: '91 %', cuando: 1000 + n });

/** Almacenamiento de mentira; otra "apertura de la app" es volver a leer del mismo. */
function conAlmacen(fn, extra = {}) {
    const datos = new Map();
    const almacen = {
        getItem: k => datos.get(k) ?? null,
        setItem: (k, v) => { datos.set(k, String(v)); },
        removeItem: k => { datos.delete(k); },
        ...extra,
    };
    const previo = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { value: almacen, configurable: true, writable: true });
    try { fn(datos); } finally {
        if (previo) Object.defineProperty(globalThis, 'localStorage', previo); else delete globalThis.localStorage;
    }
}

test('lo anotado sigue ahí al volver a abrir, lo más nuevo arriba', () => conAlmacen(() => {
    assert.deepEqual(Historial.leer(), []);
    let lista = Historial.agregar([], entrada(1));
    lista = Historial.agregar(lista, entrada(2));
    assert.deepEqual(Historial.leer(), [entrada(2), entrada(1)]);
    assert.deepEqual(Historial.leer(), lista);
}));

test('no crece sin fin: quedan los últimos 50', () => conAlmacen((datos) => {
    let lista = [];
    for (let i = 1; i <= 120; i++) lista = Historial.agregar(lista, entrada(i));
    assert.equal(lista.length, 50);
    assert.equal(JSON.parse(datos.get(CLAVE)).length, 50);
    assert.equal(Historial.leer()[0].texto, 'Siguiendo: Persona 120');
    assert.equal(Historial.leer()[49].texto, 'Siguiendo: Persona 71');
}));

test('Limpiar lo borra de verdad', () => conAlmacen((datos) => {
    Historial.agregar([], entrada(1));
    assert.deepEqual(Historial.limpiar(), []);
    assert.equal(datos.has(CLAVE), false);
    assert.deepEqual(Historial.leer(), []);
}));

test('lo guardado roto no rompe la pantalla', () => conAlmacen((datos) => {
    for (const roto of ['{', 'null', '7', '{"a":1}', '[null,3,{"texto":1},{"texto":"x"}]']) {
        datos.set(CLAVE, roto);
        assert.deepEqual(Historial.leer(), [], roto);
    }
    datos.set(CLAVE, JSON.stringify([{ texto: 'x' }, entrada(5)]));
    assert.deepEqual(Historial.leer(), [entrada(5)]);
}));

test('si el teléfono no deja guardar, sigue andando en memoria', () => conAlmacen(() => {
    const lista = Historial.agregar([], entrada(1));
    assert.deepEqual(lista, [entrada(1)]);
    assert.deepEqual(Historial.leer(), []);
    assert.deepEqual(Historial.limpiar(), []);
}, {
    getItem() { throw new Error('bloqueado'); },
    setItem() { throw new Error('lleno'); },
    removeItem() { throw new Error('bloqueado'); },
}));
