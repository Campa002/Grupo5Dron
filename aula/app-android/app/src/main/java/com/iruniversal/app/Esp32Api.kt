package com.iruniversal.app

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/** Nombre de la red que crea el ESP32 (en el sketch: ssid). Si se cambia allá, cambiarlo también acá. */
const val RED_AULA = "IR-UNIVERSAL"
const val ERROR_RED = "Conectá el celular a la red WiFi $RED_AULA."
private const val ESP_URL = "http://192.168.4.1"

data class IrSignal(val id: Int, val device: String, val action: String) {
    val esEncender get() = action.equals("ON", true) || action.equals("ENCENDER", true)
    val esApagar get() = action.equals("OFF", true) || action.equals("APAGAR", true)
    val nombre get() = if (esEncender) "Encendido" else if (esApagar) "Apagado" else action.ifEmpty { "Sin nombre" }
}

data class IrDevice(val name: String, val signals: List<IrSignal>) {
    val encender get() = signals.find { it.esEncender }
    val apagar get() = signals.find { it.esApagar }
}

fun groupDevices(signals: List<IrSignal>): List<IrDevice> =
    signals.groupBy { it.device }
        .map { (nombre, suyas) -> IrDevice(nombre, suyas) }
        .sortedBy { it.name.lowercase() }

/** El ESP32 guarda hasta 31 bytes de nombre (una letra con acento ocupa dos). */
fun nombreValido(nombre: String): Boolean =
    nombre.isNotBlank() && nombre.trim().toByteArray(Charsets.UTF_8).size < 32

data class Respuesta(val ok: Boolean, val mensaje: String, val json: JSONObject, val sinRed: Boolean = false)

/** Pedidos al ESP32, de a uno por vez. */
object Esp32 {
    private val turno = Mutex()

    // La red del ESP32 no tiene internet: con los datos móviles prendidos, Android manda todo por los datos.
    // Por eso los pedidos se abren a propósito sobre el WiFi.
    @Volatile
    private var wifi: Network? = null

    fun escucharWifi(contexto: Context) {
        val cm = contexto.getSystemService(ConnectivityManager::class.java)
        val pedido = NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()
        cm.registerNetworkCallback(pedido, object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) { wifi = network }
            override fun onLost(network: Network) { if (wifi == network) wifi = null }
        })
    }

    suspend fun pedir(ruta: String, datos: Map<String, String>? = null): Respuesta = turno.withLock {
        withContext(Dispatchers.IO) { pedirAhora(ruta, datos) }
    }

    private fun pedirAhora(ruta: String, datos: Map<String, String>?): Respuesta {
        var conexion: HttpURLConnection? = null
        return try {
            val url = URL("$ESP_URL$ruta")
            conexion = (wifi?.openConnection(url) ?: url.openConnection()) as HttpURLConnection
            conexion.connectTimeout = 4000
            conexion.readTimeout = 5000
            if (datos != null) {
                conexion.requestMethod = "POST"
                conexion.doOutput = true
                conexion.setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
                val cuerpo = datos.entries.joinToString("&") {
                    URLEncoder.encode(it.key, "UTF-8") + "=" + URLEncoder.encode(it.value, "UTF-8")
                }
                conexion.outputStream.use { it.write(cuerpo.toByteArray(Charsets.UTF_8)) }
            }
            val bien = conexion.responseCode in 200..299
            val texto = (if (bien) conexion.inputStream else conexion.errorStream)
                ?.bufferedReader()?.use { it.readText() } ?: ""
            val json = try { JSONObject(texto) } catch (_: Exception) { JSONObject() }
            Respuesta(bien && json.optBoolean("success", true), json.optString("message", texto), json)
        } catch (_: IOException) {
            Respuesta(false, ERROR_RED, JSONObject(), sinRed = true)
        } finally {
            conexion?.disconnect()
        }
    }
}
