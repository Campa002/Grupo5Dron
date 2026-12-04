/**
 * Botón de la pantalla completa (Dron.botonVuelo): en el piso dice Despegar, en vuelo dice Aterrizar
 * y queda apagado mientras despega o aterriza. Sin navegador ni dron.
 *
 * Ejecutar: node --test tests/
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { botonVuelo } = require('../backend/public/js/dron.js');

test('en el piso dice Despegar y se habilita solo conectado y con datos del dron', () => {
    assert.deepEqual(botonVuelo({ estado: 'conectado', enVuelo: false, hayDatos: true }), { texto: 'Despegar', icono: 'despegar', apagado: false });
    assert.equal(botonVuelo({ estado: 'conectado', enVuelo: false, hayDatos: false }).apagado, true);
    assert.equal(botonVuelo({ estado: 'desconectado', enVuelo: false, hayDatos: false }).apagado, true);
    assert.equal(botonVuelo({ estado: 'conectando', enVuelo: false, hayDatos: true }).texto, 'Despegar');
});

test('en vuelo dice Aterrizar, también con el failsafe', () => {
    assert.deepEqual(botonVuelo({ estado: 'en_vuelo', enVuelo: true, hayDatos: true }), { texto: 'Aterrizar', icono: 'aterrizar', apagado: false });
    assert.equal(botonVuelo({ estado: 'failsafe', enVuelo: true, hayDatos: false }).texto, 'Aterrizar');
    assert.equal(botonVuelo({ estado: 'failsafe', enVuelo: true, hayDatos: false }).apagado, false);
});

test('sale del estado real del dron, no del último botón tocado', () => {
    // La telemetría confirmó el despegue aunque la cabina siga en "conectado": ya dice Aterrizar
    assert.equal(botonVuelo({ estado: 'conectado', enVuelo: true, hayDatos: true }).texto, 'Aterrizar');
    // Se tocó Aterrizar pero el dron sigue en el aire (no se confirmó): sigue diciendo Aterrizar
    assert.equal(botonVuelo({ estado: 'en_vuelo', enVuelo: true, hayDatos: true }).texto, 'Aterrizar');
});

test('apagado mientras despega o aterriza, para no tocarlo dos veces', () => {
    assert.deepEqual(botonVuelo({ estado: 'despegando', enVuelo: false, hayDatos: true }), { texto: 'Despegando…', icono: '', apagado: true });
    assert.deepEqual(botonVuelo({ estado: 'aterrizando', enVuelo: true, hayDatos: true }), { texto: 'Aterrizando…', icono: '', apagado: true });
    assert.equal(botonVuelo({ estado: 'despegando', enVuelo: true, hayDatos: true }).apagado, true);
});
