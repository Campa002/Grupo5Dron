package com.iruniversal.app

import org.junit.Assert.*
import org.junit.Test

class BusquedaTest {
    @Test
    fun enSuRedUsaSoloLaDireccionPropiaYNoPreguntaAlHosting() {
        assertEquals(listOf(IP_PROPIA), candidatas(true, "10.0.0.7") { error("no tiene que preguntar") }.toList())
    }

    @Test
    fun fueraDeSuRedPrimeroLaUltimaYDespuesElHosting() {
        assertEquals(listOf("10.0.0.7", "10.0.0.9", NOMBRE_LOCAL, IP_PROPIA), candidatas(false, "10.0.0.7") { "10.0.0.9" }.toList())
        assertEquals(listOf("10.0.0.7", NOMBRE_LOCAL, IP_PROPIA), candidatas(false, "10.0.0.7") { "10.0.0.7" }.toList())
        assertEquals("10.0.0.7", candidatas(false, "10.0.0.7") { error("todavía no hace falta") }.first())
    }

    @Test
    fun loQueNoEsDeUnaRedLocalSeDescarta() {
        for (ip in listOf("8.8.8.8", "172.32.0.1", "10.0.0", "10.0.0.256", "10.0.0.1/x", "ejemplo.com", "")) {
            assertFalse(ip, esIpLocal(ip))
            assertEquals(listOf(NOMBRE_LOCAL, IP_PROPIA), candidatas(false, null) { ip }.toList())
        }
        for (ip in listOf("10.1.2.3", "172.16.0.1", "172.31.9.9", "192.168.1.40")) assertTrue(ip, esIpLocal(ip))
    }
}
