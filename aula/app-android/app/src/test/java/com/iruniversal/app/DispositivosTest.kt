package com.iruniversal.app

import org.junit.Assert.*
import org.junit.Test

class DispositivosTest {
    @Test
    fun agrupaPorDispositivoYReconoceLasAcciones() {
        val d = groupDevices(listOf(IrSignal(1, "Proyector", "on"), IrSignal(2, "aire", "OFF"), IrSignal(3, "Proyector", "APAGAR"), IrSignal(4, "Proyector", "")))
        assertEquals(listOf("aire", "Proyector"), d.map { it.name })
        assertNull(d[0].encender)
        assertEquals(2, d[0].apagar?.id)
        assertEquals(1, d[1].encender?.id)
        assertEquals(3, d[1].apagar?.id)
        assertEquals("Sin nombre", d[1].signals[2].nombre)
    }

    @Test
    fun elNombreEntraEnElEsp32() {
        assertTrue(nombreValido("a".repeat(31)))
        assertFalse(nombreValido("a".repeat(32)))
        assertFalse(nombreValido("ñ".repeat(16))) // 32 bytes
        assertFalse(nombreValido("   "))
    }
}
