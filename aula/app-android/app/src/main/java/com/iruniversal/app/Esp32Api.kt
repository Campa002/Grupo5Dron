package com.iruniversal.app

import android.content.Context
import android.content.SharedPreferences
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
const val ERROR_RED = "Conectate al WiFi del colegio o a la red $RED_AULA."

/** El ESP32 en su propia red. */
const val IP_PROPIA = "192.168.4.1"
/** Su nombre en el WiFi del colegio (mDNS): no anda en todos los celulares. */
const val NOMBRE_LOCAL = "grupo5aula.local"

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

/** Solo se habla con equipos de una red local, diga lo que diga el hosting. */
fun esIpLocal(ip: String): Boolean {
    val n = ip.split(".").map { it.toIntOrNull() ?: -1 }
    if (n.size != 4 || n.any { it !in 0..255 }) return false
    return n[0] == 10 || (n[0] == 192 && n[1] == 168) || (n[0] == 172 && n[1] in 16..31)
}

/** Dónde buscar al ESP32, en orden. Al hosting se le pregunta solo si hace falta. */
fun candidatas(enRedPropia: Boolean, ultima: String?, delHosting: () -> String?): Sequence<String> = sequence {
    if (enRedPropia) {
        yield(IP_PROPIA)
    } else {
        ultima?.let { yield(it) }
        delHosting()?.takeIf(::esIpLocal)?.let { yield(it) }
        yield(NOMBRE_LOCAL)
        yield(IP_PROPIA)
    }
}.distinct()

data class Respuesta(val ok: Boolean, val mensaje: String, val json: JSONObject, val sinRed: Boolean = false)

/** Pedidos al ESP32, de a uno por vez. */
object Esp32 {
    private const val CLAVE_ULTIMA = "ultima_direccion"
    private val SIN_RED = Respuesta(false, ERROR_RED, JSONObject(), sinRed = true)
    private val turno = Mutex()

    private lateinit var conexiones: ConnectivityManager
    private lateinit var memoria: SharedPreferences

    /** Dónde respondió el ESP32; null: hay que buscarlo. */
    @Volatile
    private var direccion: String? = null

    // La red del ESP32 no tiene internet: con los datos móviles prendidos, Android manda todo por los datos.
    // Por eso los pedidos se abren a propósito sobre el WiFi.
    @Volatile
    private var wifi: Network? = null

    fun iniciar(contexto: Context) {
        conexiones = contexto.getSystemService(ConnectivityManager::class.java)
        memoria = contexto.getSharedPreferences("aula", Context.MODE_PRIVATE)
        val pedido = NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()
        conexiones.registerNetworkCallback(pedido, object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                wifi = network
                olvidar()
            }
            override fun onLost(network: Network) {
                if (wifi != network) return
                wifi = null
                olvidar()
            }
        })
    }

    /** Cambió la red o contesta otro equipo: en el próximo pedido se lo busca de nuevo. */
    fun olvidar() { direccion = null }

    suspend fun pedir(ruta: String, datos: Map<String, String>? = null): Respuesta = turno.withLock {
        withContext(Dispatchers.IO) { pedirAhora(ruta, datos) }
    }

    private fun pedirAhora(ruta: String, datos: Map<String, String>?): Respuesta {
        val donde = direccion ?: buscar()?.also { direccion = it } ?: return SIN_RED
        return try {
            val (bien, texto) = leer("http://$donde$ruta", wifi, datos)
            val json = try { JSONObject(texto) } catch (_: Exception) { JSONObject() }
            Respuesta(bien && json.optBoolean("success", true), json.optString("message", texto), json)
        } catch (_: IOException) {
            olvidar()
            SIN_RED
        }
    }

    private fun buscar(): String? {
        val enRedPropia = wifi?.let { conexiones.getLinkProperties(it) }?.linkAddresses
            ?.any { it.address.hostAddress.orEmpty().startsWith("192.168.4.") } ?: false
        val ultima = memoria.getString(CLAVE_ULTIMA, null)
        val hallada = candidatas(enRedPropia, ultima, ::preguntarAlHosting).firstOrNull(::respondeElAula) ?: return null
        if (hallada != IP_PROPIA && hallada != ultima) memoria.edit().putString(CLAVE_ULTIMA, hallada).apply()
        return hallada
    }

    /** Por la red que tenga internet (puede ser la de datos móviles). */
    private fun preguntarAlHosting(): String? = try {
        val (bien, texto) = leer("${BuildConfig.HOSTING}/aula/ip.php", null, null, 4000)
        if (bien) JSONObject(texto).optString("ip") else null
    } catch (_: Exception) {
        null
    }

    private fun respondeElAula(donde: String): Boolean = try {
        leer("http://$donde/status", wifi, null, 2500).second.trim() == "IR UNIVERSAL OK"
    } catch (_: IOException) {
        false
    }

    /** (si contestó bien, texto) */
    private fun leer(direccion: String, red: Network?, datos: Map<String, String>?, espera: Int = 5000): Pair<Boolean, String> {
        val url = URL(direccion)
        val conexion = (red?.openConnection(url) ?: url.openConnection()) as HttpURLConnection
        try {
            conexion.connectTimeout = espera
            conexion.readTimeout = espera
            conexion.instanceFollowRedirects = false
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
            return bien to ((if (bien) conexion.inputStream else conexion.errorStream)?.bufferedReader()?.use { it.readText() } ?: "")
        } finally {
            conexion.disconnect()
        }
    }
}
