package com.iruniversal.app

import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Un aprendizaje en pantalla. terminado: ya llegó la señal, se venció el tiempo o hubo un error. */
data class Aprendizaje(val texto: String, val terminado: Boolean = false)

/** Lo que muestra la app y las órdenes que se le pueden dar al ESP32. */
class EstadoAula(private val scope: CoroutineScope) {
    /** null: todavía no se sabe. */
    var conectado by mutableStateOf<Boolean?>(null)
        private set
    var comprobando by mutableStateOf(false)
        private set
    /** "on", "off" o null si no se sabe. */
    var luces by mutableStateOf<String?>(null)
        private set
    var dispositivos by mutableStateOf<List<IrDevice>>(emptyList())
        private set
    var aprendizaje by mutableStateOf<Aprendizaje?>(null)
        private set
    /** Dispositivo abierto en la pantalla de detalle. */
    var elegido by mutableStateOf<String?>(null)
    val avisos = SnackbarHostState()

    private fun avisar(texto: String) {
        scope.launch {
            avisos.currentSnackbarData?.dismiss()
            avisos.showSnackbar(texto)
        }
    }

    private suspend fun pedir(ruta: String, datos: Map<String, String>? = null): Respuesta {
        val r = Esp32.pedir(ruta, datos)
        conectado = !r.sinRed
        return r
    }

    fun reintentar() {
        if (comprobando) return
        comprobando = true
        scope.launch {
            cargar()
            comprobando = false
        }
    }

    suspend fun cargar() {
        val estado = pedir("/status")
        if (estado.sinRed) return
        // Contesta otro equipo (por ejemplo, el router de otra red con la misma dirección)
        if (estado.mensaje.trim() != "IR UNIVERSAL OK") {
            Esp32.olvidar()
            conectado = false
            return
        }
        val l = pedir("/luces")
        if (l.ok) luces = l.json.optString("estado")
        cargarSenales()
    }

    private suspend fun cargarSenales() {
        val r = pedir("/signals")
        val lista = r.json.optJSONArray("signals") ?: return
        dispositivos = groupDevices(List(lista.length()) {
            val s = lista.getJSONObject(it)
            IrSignal(s.optInt("id"), s.optString("device"), s.optString("action"))
        })
    }

    fun ponerLuces(prender: Boolean) {
        scope.launch {
            val r = pedir("/luces", mapOf("estado" to if (prender) "on" else "off"))
            if (r.ok) luces = r.json.optString("estado")
            avisar(r.mensaje)
        }
    }

    fun transmitir(senal: IrSignal) {
        scope.launch {
            val r = pedir("/transmit", mapOf("id" to senal.id.toString()))
            avisar(if (r.ok) "Señal enviada." else r.mensaje)
        }
    }

    fun borrar(senales: List<IrSignal>) {
        scope.launch {
            for (s in senales) {
                val r = pedir("/delete", mapOf("id" to s.id.toString()))
                if (!r.ok) {
                    avisar(r.mensaje)
                    break
                }
            }
            cargarSenales()
        }
    }

    fun renombrar(dispositivo: IrDevice, nombre: String) {
        scope.launch {
            var error = ""
            for (s in dispositivo.signals) {
                val r = pedir("/label", mapOf("id" to s.id.toString(), "device" to nombre, "action" to s.action.ifEmpty { "ON" }))
                if (!r.ok) {
                    error = r.mensaje
                    break
                }
            }
            if (error.isEmpty()) elegido = nombre
            avisar(error.ifEmpty { "Dispositivo renombrado." })
            cargarSenales()
        }
    }

    fun aprender(dispositivo: String, accion: String) {
        if (aprendizaje != null) return
        val boton = if (accion == "ON") "encendido" else "apagado"
        aprendizaje = Aprendizaje("Iniciando...")
        scope.launch {
            val r = pedir("/learn", mapOf("device" to dispositivo, "action" to accion))
            if (!r.ok) {
                aprendizaje = Aprendizaje(r.mensaje, terminado = true)
                return@launch
            }
            val apuntar = "Apuntá el control de $dispositivo al receptor y apretá una vez el botón de $boton."
            aprendizaje = Aprendizaje(apuntar)
            // El ESP32 corta solo a los 60 s
            while (aprendizaje?.terminado == false) {
                delay(500)
                if (aprendizaje == null) break // se canceló
                val e = pedir("/learning")
                if (aprendizaje == null) break
                if (e.sinRed) {
                    aprendizaje = Aprendizaje(ERROR_RED)
                } else if (e.ok && e.json.optString("status") != "learning") {
                    val bien = e.json.optString("status") == "success"
                    aprendizaje = Aprendizaje(if (bien) "Listo: la señal quedó guardada." else e.mensaje, terminado = true)
                    cargarSenales()
                } else {
                    aprendizaje = Aprendizaje(apuntar)
                }
            }
        }
    }

    /** Cierra el cuadro de aprender; si todavía esperaba la señal, la cancela en el ESP32. */
    fun cerrarAprendizaje() {
        val esperaba = aprendizaje?.terminado == false
        aprendizaje = null
        if (esperaba) scope.launch { pedir("/cancel", emptyMap()) }
    }
}
