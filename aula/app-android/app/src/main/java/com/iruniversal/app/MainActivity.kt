
package com.iruniversal.app

import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.iruniversal.app.ui.theme.IRUniversalTheme
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

private val BackgroundColor = Color(0xFF10141D)
private val CardColor = Color(0xFF1C2432)
private val AccentColor = Color(0xFF4D9DE0)

private const val ESP_URL = "http://192.168.4.1"

// ==========================================
// MODELOS
// ==========================================

data class IrSignal(
    val id: Int,
    val device: String,
    val action: String
)

data class IrDevice(
    val name: String,
    val signals: List<IrSignal>
)

data class ApiResult(
    val success: Boolean,
    val message: String
)

// ==========================================
// PETICIONES HTTP
// ==========================================

private fun requestSync(
    path: String,
    method: String = "GET",
    params: Map<String, String> = emptyMap()
): ApiResult {
    var connection: HttpURLConnection? = null

    return try {
        connection = URL("$ESP_URL$path").openConnection() as HttpURLConnection
        connection.connectTimeout = 5000
        connection.readTimeout = 5000
        connection.requestMethod = method

        if (method == "POST") {
            connection.doOutput = true
            connection.setRequestProperty(
                "Content-Type",
                "application/x-www-form-urlencoded"
            )

            val body = params.entries.joinToString("&") { entry ->
                "${URLEncoder.encode(entry.key, "UTF-8")}=" +
                        URLEncoder.encode(entry.value, "UTF-8")
            }

            connection.outputStream.use {
                it.write(body.toByteArray(Charsets.UTF_8))
            }
        }

        val code = connection.responseCode
        val stream = if (code in 200..299) {
            connection.inputStream
        } else {
            connection.errorStream
        }

        val response = stream?.bufferedReader()?.use { it.readText() } ?: ""

        val json = try {
            JSONObject(response)
        } catch (_: Exception) {
            JSONObject()
        }

        ApiResult(
            success = code in 200..299 &&
                    json.optBoolean("success", code in 200..299),
            message = json.optString("message", response)
        )
    } catch (e: Exception) {
        ApiResult(false, e.message ?: "Error de conexión.")
    } finally {
        connection?.disconnect()
    }
}

private fun requestAsync(
    path: String,
    method: String = "GET",
    params: Map<String, String> = emptyMap(),
    onResult: (ApiResult) -> Unit
) {
    Thread {
        val result = requestSync(path, method, params)

        Handler(Looper.getMainLooper()).post {
            onResult(result)
        }
    }.start()
}

// ==========================================
// COMPROBAR CONEXION
// ==========================================

fun checkEspConnection(onResult: (Boolean) -> Unit) {
    Thread {
        val result = try {
            val connection = URL("$ESP_URL/status")
                .openConnection() as HttpURLConnection

            connection.connectTimeout = 3000
            connection.readTimeout = 3000

            val response = connection.inputStream
                .bufferedReader()
                .use { it.readText() }

            connection.disconnect()

            response.trim() == "IR UNIVERSAL OK"
        } catch (_: Exception) {
            false
        }

        Handler(Looper.getMainLooper()).post {
            onResult(result)
        }
    }.start()
}

// ==========================================
// OBTENER SEÑALES
// ==========================================

fun fetchSignals(onResult: (List<IrSignal>?) -> Unit) {
    Thread {
        val signals = try {
            val connection = URL("$ESP_URL/signals")
                .openConnection() as HttpURLConnection

            connection.connectTimeout = 4000
            connection.readTimeout = 4000

            val response = connection.inputStream
                .bufferedReader()
                .use { it.readText() }

            connection.disconnect()

            val json = JSONObject(response)
            val array = json.getJSONArray("signals")
            val result = mutableListOf<IrSignal>()

            for (i in 0 until array.length()) {
                val item = array.getJSONObject(i)

                result.add(
                    IrSignal(
                        id = item.getInt("id"),
                        device = item.getString("device"),
                        action = item.getString("action")
                    )
                )
            }

            result
        } catch (_: Exception) {
            null
        }

        Handler(Looper.getMainLooper()).post {
            onResult(signals)
        }
    }.start()
}

// ==========================================
// AGRUPAR SEÑALES
// ==========================================

fun groupDevices(signals: List<IrSignal>): List<IrDevice> {
    return signals
        .groupBy { it.device }
        .map { (name, deviceSignals) ->
            IrDevice(name, deviceSignals)
        }
        .sortedBy { it.name.lowercase() }
}

// ==========================================
// APRENDIZAJE
// ==========================================

private fun startLearning(
    device: String,
    action: String,
    onStatus: (String) -> Unit,
    onFinished: () -> Unit
) {
    onStatus("Iniciando aprendizaje...")

    requestAsync(
        path = "/learn",
        method = "POST",
        params = mapOf(
            "device" to device,
            "action" to action
        )
    ) { result ->

        if (!result.success) {
            onStatus("Error: ${result.message}")
            onFinished()
            return@requestAsync
        }

        onStatus("Apuntá el control original al receptor y presioná $action.")

        Thread {
            var finished = false
            var finalMessage = "Tiempo de espera agotado."

            repeat(120) {
                if (finished) return@repeat

                try {
                    val connection = URL("$ESP_URL/learning")
                        .openConnection() as HttpURLConnection

                    connection.connectTimeout = 3000
                    connection.readTimeout = 3000

                    val response = connection.inputStream
                        .bufferedReader()
                        .use { it.readText() }

                    connection.disconnect()

                    val json = JSONObject(response)
                    val status = json.optString("status")

                    if (status != "learning") {
                        finished = true
                        finalMessage = json.optString(
                            "message",
                            "Aprendizaje finalizado."
                        )
                    }
                } catch (_: Exception) {
                    // Se volverá a consultar.
                }

                if (!finished) {
                    Thread.sleep(500)
                }
            }

            Handler(Looper.getMainLooper()).post {
                onStatus(finalMessage)
                onFinished()
            }
        }.start()
    }
}

// ==========================================
// RENOMBRAR DISPOSITIVO
// ==========================================

private fun renameDevice(
    device: IrDevice,
    newName: String,
    onResult: (Boolean, String) -> Unit
) {
    Thread {
        var success = true
        var message = "Dispositivo renombrado."

        for (signal in device.signals) {
            val result = requestSync(
                path = "/label",
                method = "POST",
                params = mapOf(
                    "id" to signal.id.toString(),
                    "device" to newName,
                    "action" to signal.action
                )
            )

            if (!result.success) {
                success = false
                message = result.message
                break
            }
        }

        Handler(Looper.getMainLooper()).post {
            onResult(success, message)
        }
    }.start()
}

// ==========================================
// ACTIVIDAD PRINCIPAL
// ==========================================

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        setContent {
            IRUniversalTheme {
                MainScreen()
            }
        }
    }
}

// ==========================================
// PANTALLA PRINCIPAL
// ==========================================

@Composable
fun MainScreen() {

    var selectedTab by remember { mutableIntStateOf(0) }
    var espConnected by remember { mutableStateOf(false) }
    var checkingConnection by remember { mutableStateOf(false) }

    var signals by remember { mutableStateOf<List<IrSignal>>(emptyList()) }
    var loadingSignals by remember { mutableStateOf(false) }
    var loadError by remember { mutableStateOf(false) }

    var selectedDeviceName by remember { mutableStateOf<String?>(null) }

    fun refreshSignals() {
        loadingSignals = true
        loadError = false

        fetchSignals { result ->
            loadingSignals = false

            if (result != null) {
                signals = result
                loadError = false
            } else {
                loadError = true
            }
        }
    }

    LaunchedEffect(selectedTab) {
        if (selectedTab == 1) {
            refreshSignals()
        }
    }

    val devices = groupDevices(signals)
    val selectedDevice = devices.find {
        it.name == selectedDeviceName
    }

    Scaffold(
        containerColor = BackgroundColor,
        bottomBar = {
            NavigationBar(containerColor = CardColor) {

                NavigationBarItem(
                    selected = selectedTab == 0,
                    onClick = {
                        selectedTab = 0
                        selectedDeviceName = null
                    },
                    icon = { Text("⌂") },
                    label = { Text("Inicio") }
                )

                NavigationBarItem(
                    selected = selectedTab == 1,
                    onClick = {
                        selectedTab = 1
                        selectedDeviceName = null
                    },
                    icon = { Text("▦") },
                    label = { Text("Dispositivos") }
                )

                NavigationBarItem(
                    selected = selectedTab == 2,
                    onClick = {
                        selectedTab = 2
                        selectedDeviceName = null
                    },
                    icon = { Text("⚙") },
                    label = { Text("Ajustes") }
                )
            }
        }
    ) { padding ->

        when (selectedTab) {

            0 -> HomeScreen(
                modifier = Modifier.padding(padding),
                espConnected = espConnected,
                checkingConnection = checkingConnection,
                onCheckConnection = {
                    checkingConnection = true

                    checkEspConnection { result ->
                        espConnected = result
                        checkingConnection = false
                    }
                }
            )

            1 -> {
                if (selectedDeviceName == null || selectedDevice == null) {

                    DevicesScreen(
                        modifier = Modifier.padding(padding),
                        devices = devices,
                        loading = loadingSignals,
                        error = loadError,
                        onRefresh = { refreshSignals() },
                        onDeviceClick = { device ->
                            selectedDeviceName = device.name
                        },
                        onCreateDevice = { name, action ->
                            startLearning(
                                name,
                                action,
                                onStatus = {},
                                onFinished = { refreshSignals() }
                            )
                        }
                    )

                } else {

                    DeviceDetailScreen(
                        modifier = Modifier.padding(padding),
                        device = selectedDevice,
                        onBack = {
                            selectedDeviceName = null
                            refreshSignals()
                        },
                        onRefresh = { refreshSignals() },
                        onLearn = { action, status, finished ->
                            startLearning(
                                selectedDevice.name,
                                action,
                                status,
                                finished
                            )
                        },
                        onTransmit = { signal ->
                            requestAsync(
                                "/transmit",
                                "POST",
                                mapOf("id" to signal.id.toString())
                            ) { result ->
                                statusMessage = result.message
                            }
                        },
                        onDelete = { signal ->
                            requestAsync(
                                "/delete",
                                "POST",
                                mapOf("id" to signal.id.toString())
                            ) { result ->
                                statusMessage = result.message
                                refreshSignals()
                            }
                        },
                        onRename = { newName, callback ->
                            renameDevice(selectedDevice, newName) { success, message ->
                                callback(success, message)
                                refreshSignals()
                            }
                        }
                    )
                }
            }

            2 -> SettingsScreen(
                Modifier.padding(padding)
            )
        }
    }
}

// ==========================================
// ESTADO DE MENSAJES
// ==========================================

private var statusMessage by mutableStateOf("")

// ==========================================
// INICIO
// ==========================================

@Composable
fun HomeScreen(
    modifier: Modifier = Modifier,
    espConnected: Boolean,
    checkingConnection: Boolean,
    onCheckConnection: () -> Unit
) {
    Column(
        modifier = modifier
            .fillMaxSize()
            .padding(22.dp)
    ) {
        Text(
            "IR UNIVERSAL",
            color = Color.White,
            fontSize = 26.sp,
            fontWeight = FontWeight.Bold
        )

        Text(
            "Control remoto inteligente",
            color = Color.LightGray,
            fontSize = 14.sp
        )

        Spacer(Modifier.height(28.dp))

        Card(
            colors = CardDefaults.cardColors(
                containerColor = CardColor
            ),
            shape = RoundedCornerShape(18.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(Modifier.padding(18.dp)) {

                Text(
                    "Estado del dispositivo",
                    color = Color.LightGray
                )

                Spacer(Modifier.height(8.dp))

                Text(
                    if (espConnected) "ESP32 conectado"
                    else "ESP32 desconectado",
                    color = if (espConnected) Color(0xFF81C784)
                    else Color(0xFFFFB74D),
                    fontWeight = FontWeight.Bold
                )

                Text(
                    if (espConnected)
                        "La comunicación está funcionando."
                    else
                        "Conectá tu teléfono a la red IR-UNIVERSAL.",
                    color = Color.LightGray,
                    fontSize = 13.sp
                )

                Spacer(Modifier.height(12.dp))

                Button(
                    onClick = onCheckConnection,
                    enabled = !checkingConnection
                ) {
                    Text(
                        if (checkingConnection) "Comprobando..."
                        else "Comprobar conexión"
                    )
                }
            }
        }

        Spacer(Modifier.height(26.dp))

        Text(
            "Control remoto universal",
            color = Color.White,
            fontSize = 19.sp,
            fontWeight = FontWeight.Bold
        )

        Spacer(Modifier.height(8.dp))

        Text(
            "Administrá televisores, aires acondicionados, proyectores y otros equipos desde Dispositivos.",
            color = Color.LightGray,
            fontSize = 14.sp
        )
    }
}

// ==========================================
// LISTA DE DISPOSITIVOS
// ==========================================

@Composable
fun DevicesScreen(
    modifier: Modifier = Modifier,
    devices: List<IrDevice>,
    loading: Boolean,
    error: Boolean,
    onRefresh: () -> Unit,
    onDeviceClick: (IrDevice) -> Unit,
    onCreateDevice: (String, String) -> Unit
) {
    var showCreateDialog by remember { mutableStateOf(false) }

    Column(
        modifier = modifier
            .fillMaxSize()
            .padding(22.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                "Mis dispositivos",
                color = Color.White,
                fontSize = 25.sp,
                fontWeight = FontWeight.Bold
            )

            TextButton(
                onClick = onRefresh,
                enabled = !loading
            ) {
                Text("Actualizar")
            }
        }

        Spacer(Modifier.height(8.dp))

        Button(
            onClick = { showCreateDialog = true },
            modifier = Modifier.fillMaxWidth()
        ) {
            Text("+ Agregar dispositivo")
        }

        Spacer(Modifier.height(16.dp))

        when {
            loading -> {
                CircularProgressIndicator(color = AccentColor)
                Spacer(Modifier.height(8.dp))
                Text("Consultando ESP32...", color = Color.LightGray)
            }

            error -> {
                Text(
                    "No se pudieron cargar los dispositivos. Comprobá la conexión.",
                    color = Color(0xFFFFB74D)
                )
                Button(onClick = onRefresh) {
                    Text("Reintentar")
                }
            }

            devices.isEmpty() -> {
                Text(
                    "Todavía no hay dispositivos. Agregá uno para comenzar a aprender señales.",
                    color = Color.LightGray
                )
            }

            else -> {
                LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    items(devices, key = { it.name }) { device ->
                        DeviceCard(
                            device = device,
                            onClick = { onDeviceClick(device) }
                        )
                    }
                }
            }
        }
    }

    if (showCreateDialog) {
        CreateDeviceDialog(
            onDismiss = { showCreateDialog = false },
            onCreate = { name, action ->
                showCreateDialog = false
                onCreateDevice(name, action)
            }
        )
    }
}

// ==========================================
// CREAR DISPOSITIVO
// ==========================================

@Composable
fun CreateDeviceDialog(
    onDismiss: () -> Unit,
    onCreate: (String, String) -> Unit
) {
    var name by remember { mutableStateOf("") }
    var action by remember { mutableStateOf("ON") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Nuevo dispositivo") },
        text = {
            Column {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text("Nombre del dispositivo") },
                    placeholder = { Text("Aire salón 1") },
                    singleLine = true
                )

                Spacer(Modifier.height(12.dp))

                Text("Primera señal que vas a guardar:")

                Row(verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(
                        selected = action == "ON",
                        onClick = { action = "ON" }
                    )
                    Text("Encendido")
                }

                Row(verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(
                        selected = action == "OFF",
                        onClick = { action = "OFF" }
                    )
                    Text("Apagado")
                }
            }
        },
        confirmButton = {
            Button(
                onClick = { onCreate(name.trim(), action) },
                enabled = name.trim().isNotEmpty()
            ) {
                Text("Crear y aprender")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancelar")
            }
        }
    )
}

// ==========================================
// TARJETA DE DISPOSITIVO
// ==========================================

@Composable
fun DeviceCard(
    device: IrDevice,
    onClick: () -> Unit
) {
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick),
        colors = CardDefaults.cardColors(
            containerColor = CardColor
        ),
        shape = RoundedCornerShape(16.dp)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(18.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    device.name,
                    color = Color.White,
                    fontWeight = FontWeight.Bold,
                    fontSize = 16.sp
                )

                Spacer(Modifier.height(5.dp))

                Text(
                    "${device.signals.size} señales registradas",
                    color = Color.LightGray,
                    fontSize = 13.sp
                )
            }

            Text(
                "›",
                color = AccentColor,
                fontSize = 30.sp
            )
        }
    }
}

// ==========================================
// DETALLE DEL DISPOSITIVO
// ==========================================

@Composable
fun DeviceDetailScreen(
    modifier: Modifier = Modifier,
    device: IrDevice,
    onBack: () -> Unit,
    onRefresh: () -> Unit,
    onLearn: (String, (String) -> Unit, () -> Unit) -> Unit,
    onTransmit: (IrSignal) -> Unit,
    onDelete: (IrSignal) -> Unit,
    onRename: (String, (Boolean, String) -> Unit) -> Unit
) {
    var learning by remember { mutableStateOf(false) }
    var learningMessage by remember { mutableStateOf("") }
    var showRenameDialog by remember { mutableStateOf(false) }
    var showDeleteSignal by remember { mutableStateOf<IrSignal?>(null) }
    var newName by remember { mutableStateOf(device.name) }

    val onSignal = device.signals.find {
        it.action.equals("ON", true) ||
                it.action.equals("ENCENDER", true)
    }

    val offSignal = device.signals.find {
        it.action.equals("OFF", true) ||
                it.action.equals("APAGAR", true)
    }

    Column(
        modifier = modifier
            .fillMaxSize()
            .padding(22.dp)
    ) {
        TextButton(onClick = onBack) {
            Text("‹ Volver a dispositivos")
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                device.name,
                color = Color.White,
                fontSize = 25.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.weight(1f)
            )

            TextButton(onClick = { showRenameDialog = true }) {
                Text("Renombrar")
            }
        }

        Text(
            "Controles infrarrojos",
            color = Color.LightGray
        )

        Spacer(Modifier.height(18.dp))

        Button(
            onClick = { onSignal?.let(onTransmit) },
            enabled = onSignal != null && !learning,
            modifier = Modifier.fillMaxWidth(),
            colors = ButtonDefaults.buttonColors(
                containerColor = Color(0xFF285C42)
            )
        ) {
            Text(if (onSignal != null) "Encender" else "Encendido: sin señal")
        }

        Spacer(Modifier.height(10.dp))

        Button(
            onClick = { offSignal?.let(onTransmit) },
            enabled = offSignal != null && !learning,
            modifier = Modifier.fillMaxWidth(),
            colors = ButtonDefaults.buttonColors(
                containerColor = Color(0xFF663535)
            )
        ) {
            Text(if (offSignal != null) "Apagar" else "Apagado: sin señal")
        }

        Spacer(Modifier.height(22.dp))

        Text(
            "Aprender nuevas señales",
            color = Color.White,
            fontWeight = FontWeight.Bold,
            fontSize = 18.sp
        )

        Spacer(Modifier.height(8.dp))

        Button(
            onClick = {
                learning = true
                onLearn(
                    "ON",
                    { learningMessage = it },
                    {
                        learning = false
                        onRefresh()
                    }
                )
            },
            enabled = !learning,
            modifier = Modifier.fillMaxWidth()
        ) {
            Text("Aprender encendido")
        }

        Spacer(Modifier.height(8.dp))

        Button(
            onClick = {
                learning = true
                onLearn(
                    "OFF",
                    { learningMessage = it },
                    {
                        learning = false
                        onRefresh()
                    }
                )
            },
            enabled = !learning,
            modifier = Modifier.fillMaxWidth()
        ) {
            Text("Aprender apagado")
        }

        if (learning || learningMessage.isNotEmpty()) {
            Spacer(Modifier.height(12.dp))

            Card(
                colors = CardDefaults.cardColors(
                    containerColor = CardColor
                )
            ) {
                Column(Modifier.padding(14.dp)) {
                    if (learning) {
                        CircularProgressIndicator(
                            color = AccentColor,
                            modifier = Modifier.size(26.dp)
                        )
                        Spacer(Modifier.height(8.dp))
                    }

                    Text(
                        learningMessage,
                        color = Color.White
                    )

                    if (learning) {
                        TextButton(
                            onClick = {
                                requestAsync("/cancel", "POST") {
                                    learning = false
                                    learningMessage = "Aprendizaje cancelado."
                                }
                            }
                        ) {
                            Text("Cancelar aprendizaje")
                        }
                    }
                }
            }
        }

        Spacer(Modifier.height(22.dp))

        Text(
            "Señales registradas",
            color = Color.White,
            fontWeight = FontWeight.Bold,
            fontSize = 18.sp
        )

        Spacer(Modifier.height(8.dp))

        if (device.signals.isEmpty()) {
            Text(
                "Todavía no hay señales registradas.",
                color = Color.LightGray
            )
        } else {
            LazyColumn(
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                items(device.signals, key = { it.id }) { signal ->
                    Card(
                        colors = CardDefaults.cardColors(
                            containerColor = CardColor
                        ),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(
                                modifier = Modifier.weight(1f)
                            ) {
                                Text(
                                    signal.action,
                                    color = Color.White,
                                    fontWeight = FontWeight.Bold
                                )

                                Text(
                                    "ID de señal: ${signal.id}",
                                    color = Color.LightGray,
                                    fontSize = 12.sp
                                )
                            }

                            TextButton(
                                onClick = { showDeleteSignal = signal }
                            ) {
                                Text(
                                    "Borrar",
                                    color = Color(0xFFFF8A80)
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    if (showRenameDialog) {
        AlertDialog(
            onDismissRequest = { showRenameDialog = false },
            title = { Text("Renombrar dispositivo") },
            text = {
                OutlinedTextField(
                    value = newName,
                    onValueChange = { newName = it },
                    label = { Text("Nuevo nombre") },
                    singleLine = true
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        val name = newName.trim()
                        if (name.isNotEmpty() && name.length < 32) {
                            onRename(name) { success, message ->
                                learningMessage = message
                            }
                            showRenameDialog = false
                        }
                    },
                    enabled = newName.trim().isNotEmpty() &&
                            newName.trim().length < 32
                ) {
                    Text("Guardar")
                }
            },
            dismissButton = {
                TextButton(onClick = { showRenameDialog = false }) {
                    Text("Cancelar")
                }
            }
        )
    }

    showDeleteSignal?.let { signal ->
        AlertDialog(
            onDismissRequest = { showDeleteSignal = null },
            title = { Text("Borrar lectura") },
            text = {
                Text("¿Querés eliminar la señal '${signal.action}' de este dispositivo?")
            },
            confirmButton = {
                Button(
                    onClick = {
                        onDelete(signal)
                        showDeleteSignal = null
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = Color(0xFF9C3535)
                    )
                ) {
                    Text("Borrar")
                }
            },
            dismissButton = {
                TextButton(onClick = { showDeleteSignal = null }) {
                    Text("Cancelar")
                }
            }
        )
    }
}

// ==========================================
// CONFIGURACION
// ==========================================

@Composable
fun SettingsScreen(
    modifier: Modifier = Modifier
) {
    Column(
        modifier = modifier
            .fillMaxSize()
            .padding(22.dp)
    ) {
        Text(
            "Configuración",
            color = Color.White,
            fontSize = 25.sp,
            fontWeight = FontWeight.Bold
        )

        Spacer(Modifier.height(16.dp))

        Text(
            "IR Universal · Versión 1.0",
            color = Color.LightGray
        )

        Spacer(Modifier.height(12.dp))

        Text(
            "Conexión: Wi-Fi directo con ESP32",
            color = Color.LightGray
        )

        Spacer(Modifier.height(12.dp))

        Text(
            "Las señales se guardan en la memoria del ESP32.",
            color = Color.LightGray
        )
    }
}
