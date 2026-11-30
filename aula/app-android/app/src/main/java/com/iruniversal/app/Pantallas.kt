package com.iruniversal.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.iruniversal.app.ui.theme.*

private enum class Seccion(val titulo: String, val icono: Int) {
    INICIO("Inicio", R.drawable.ic_inicio),
    DISPOSITIVOS("Dispositivos", R.drawable.ic_control),
    AJUSTES("Ajustes", R.drawable.ic_ajustes),
}

// ==========================================
// Piezas comunes
// ==========================================

@Composable
private fun Etiqueta(texto: String) =
    Text(texto.uppercase(), style = LetraEtiqueta, color = Celeste)

@Composable
private fun Titulo(texto: String, modifier: Modifier = Modifier) =
    Text(texto, style = MaterialTheme.typography.titleLarge, color = Texto, modifier = modifier)

@Composable
private fun Suave(texto: String) =
    Text(texto, style = MaterialTheme.typography.bodyMedium, color = TextoSuave)

@Composable
private fun Tarjeta(modifier: Modifier = Modifier, contenido: @Composable ColumnScope.() -> Unit) =
    Surface(
        modifier = modifier.fillMaxWidth(),
        color = FondoTarjeta,
        shape = RoundedCornerShape(8.dp),
        border = BorderStroke(1.dp, Borde),
    ) { Column(Modifier.padding(16.dp), content = contenido) }

@Composable
private fun EstadoConPunto(texto: String, color: Color) = Row(verticalAlignment = Alignment.CenterVertically) {
    Surface(Modifier.size(10.dp), shape = RoundedCornerShape(5.dp), color = color) {}
    Spacer(Modifier.width(10.dp))
    Text(texto, style = MaterialTheme.typography.titleLarge, color = Texto)
}

private val formaBoton = RoundedCornerShape(6.dp)

@Composable
private fun BotonPrincipal(texto: String, modifier: Modifier = Modifier, activo: Boolean = true, alTocar: () -> Unit) =
    Button(
        onClick = alTocar,
        enabled = activo,
        modifier = modifier.heightIn(min = 48.dp),
        shape = formaBoton,
        colors = ButtonDefaults.buttonColors(
            containerColor = Azul, contentColor = Color.White,
            disabledContainerColor = AzulApagado, disabledContentColor = Color(0xFFB6C4DE),
        ),
    ) { Text(texto, textAlign = TextAlign.Center) }

@Composable
private fun BotonSecundario(
    texto: String, modifier: Modifier = Modifier, activo: Boolean = true, color: Color = Celeste, borde: Color = Azul, alTocar: () -> Unit,
) = OutlinedButton(
    onClick = alTocar,
    enabled = activo,
    modifier = modifier.heightIn(min = 48.dp),
    shape = formaBoton,
    border = BorderStroke(1.dp, if (activo) borde else BordeApagado),
    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
    colors = ButtonDefaults.outlinedButtonColors(contentColor = color, disabledContentColor = TextoApagado),
) { Text(texto, textAlign = TextAlign.Center) }

@Composable
private fun BotonPeligro(texto: String, modifier: Modifier = Modifier, alTocar: () -> Unit) =
    BotonSecundario(texto, modifier, color = Rojo, borde = RojoBorde, alTocar = alTocar)

/** Aviso de que el celular no está en la red del ESP32, con Reintentar. */
@Composable
private fun SinConexion(aula: EstadoAula) = Tarjeta {
    Etiqueta("Conexión")
    EstadoConPunto("Sin conexión", Rojo)
    Spacer(Modifier.height(4.dp))
    Suave(ERROR_RED)
    Spacer(Modifier.height(12.dp))
    BotonPrincipal(if (aula.comprobando) "Comprobando..." else "Reintentar", activo = !aula.comprobando) { aula.reintentar() }
}

// ==========================================
// Pantalla principal: barra abajo en celular parado; al costado en tablet o celular acostado
// ==========================================

@Composable
fun AulaApp(aula: EstadoAula) {
    var seccion by remember { mutableStateOf(Seccion.INICIO) }
    fun ir(s: Seccion) {
        seccion = s
        aula.elegido = null
    }

    BoxWithConstraints(Modifier.fillMaxSize()) {
        val barraAlCostado = maxWidth >= 600.dp
        Scaffold(
            containerColor = Fondo,
            snackbarHost = {
                SnackbarHost(aula.avisos) { Snackbar(it, containerColor = FondoAviso, contentColor = Texto) }
            },
            bottomBar = {
                if (!barraAlCostado) NavigationBar(containerColor = FondoTarjeta) {
                    Seccion.entries.forEach { s ->
                        NavigationBarItem(
                            selected = seccion == s,
                            onClick = { ir(s) },
                            icon = { Icon(painterResource(s.icono), null) },
                            label = { Text(s.titulo, maxLines = 1) },
                        )
                    }
                }
            },
        ) { margen ->
            Row(Modifier.padding(margen).consumeWindowInsets(margen).fillMaxSize()) {
                if (barraAlCostado) NavigationRail(containerColor = FondoTarjeta) {
                    Seccion.entries.forEach { s ->
                        NavigationRailItem(
                            selected = seccion == s,
                            onClick = { ir(s) },
                            icon = { Icon(painterResource(s.icono), null) },
                            label = { Text(s.titulo, maxLines = 1) },
                        )
                    }
                }
                Box(Modifier.weight(1f).fillMaxHeight(), contentAlignment = Alignment.TopCenter) {
                    val abierto = aula.dispositivos.find { it.name == aula.elegido }
                    when {
                        seccion == Seccion.INICIO -> Inicio(aula)
                        seccion == Seccion.AJUSTES -> Ajustes(aula)
                        abierto != null -> {
                            BackHandler { aula.elegido = null }
                            Detalle(aula, abierto)
                        }
                        else -> Dispositivos(aula)
                    }
                }
            }
        }
    }

    aula.aprendizaje?.let { a ->
        AlertDialog(
            onDismissRequest = { if (a.terminado) aula.cerrarAprendizaje() },
            containerColor = FondoTarjeta,
            title = { Text("Aprender") },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    Text(a.texto)
                    if (!a.terminado) LinearProgressIndicator(Modifier.fillMaxWidth().padding(top = 16.dp))
                }
            },
            confirmButton = {
                if (a.terminado) BotonPrincipal("Cerrar") { aula.cerrarAprendizaje() }
                else BotonSecundario("Cancelar") { aula.cerrarAprendizaje() }
            },
        )
    }
}

private val anchoMaximo = Modifier.widthIn(max = 1100.dp).fillMaxWidth()
private val columnas = GridCells.Adaptive(minSize = 280.dp)
private val espacio = Arrangement.spacedBy(16.dp)

// ==========================================
// Inicio
// ==========================================

@Composable
private fun Inicio(aula: EstadoAula) {
    LazyVerticalGrid(
        columns = columnas, modifier = anchoMaximo, contentPadding = PaddingValues(16.dp),
        verticalArrangement = espacio, horizontalArrangement = espacio,
    ) {
        item(span = { GridItemSpan(maxLineSpan) }) {
            Column {
                Etiqueta("Grupo 5")
                Titulo("Control del aula")
            }
        }
        item {
            when (aula.conectado) {
                false -> SinConexion(aula)
                true -> Tarjeta {
                    Etiqueta("Conexión")
                    EstadoConPunto("Conectado", Verde)
                    Spacer(Modifier.height(4.dp))
                    Suave("El equipo del aula responde.")
                }
                null -> Tarjeta {
                    Etiqueta("Conexión")
                    EstadoConPunto("Comprobando...", TextoSuave)
                }
            }
        }
        item {
            Tarjeta {
                Etiqueta("Luces")
                val prendidas = aula.luces == "on"
                EstadoConPunto(
                    if (aula.luces == null) "Sin datos" else if (prendidas) "Encendidas" else "Apagadas",
                    if (prendidas) Ambar else TextoSuave,
                )
                Spacer(Modifier.height(12.dp))
                val activo = aula.conectado == true
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    // El botón principal es el que cambia el estado
                    val mitad = Modifier.weight(1f)
                    if (prendidas) {
                        BotonSecundario("Encender", mitad, activo) { aula.ponerLuces(true) }
                        BotonPrincipal("Apagar", mitad, activo) { aula.ponerLuces(false) }
                    } else {
                        BotonPrincipal("Encender", mitad, activo) { aula.ponerLuces(true) }
                        BotonSecundario("Apagar", mitad, activo) { aula.ponerLuces(false) }
                    }
                }
            }
        }
    }
}

// ==========================================
// Dispositivos: una columna en celular, dos o más en tablet
// ==========================================

@Composable
private fun Dispositivos(aula: EstadoAula) {
    var creando by remember { mutableStateOf(false) }
    LazyVerticalGrid(
        columns = columnas, modifier = anchoMaximo, contentPadding = PaddingValues(16.dp),
        verticalArrangement = espacio, horizontalArrangement = espacio,
    ) {
        item(span = { GridItemSpan(maxLineSpan) }) {
            Column(verticalArrangement = espacio) {
                Column {
                    Etiqueta("Dispositivos")
                    Titulo("Equipos por control remoto")
                }
                if (aula.conectado == false) SinConexion(aula)
                else BotonPrincipal("Agregar dispositivo", activo = aula.conectado == true) { creando = true }
                if (aula.conectado == true && aula.dispositivos.isEmpty()) {
                    Suave("Todavía no hay dispositivos. Agregá uno y enseñale los botones de su control.")
                }
            }
        }
        items(aula.dispositivos, key = { it.name }) { d ->
            val activo = aula.conectado == true
            Tarjeta {
                Text(d.name, style = MaterialTheme.typography.titleMedium, color = Texto)
                Spacer(Modifier.height(12.dp))
                Row(Modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    BotonSecundario(if (d.encender != null) "Encender" else "Encender: sin señal", Modifier.weight(1f).fillMaxHeight(), activo && d.encender != null) {
                        d.encender?.let(aula::transmitir)
                    }
                    BotonSecundario(if (d.apagar != null) "Apagar" else "Apagar: sin señal", Modifier.weight(1f).fillMaxHeight(), activo && d.apagar != null, color = Texto, borde = BordeBoton) {
                        d.apagar?.let(aula::transmitir)
                    }
                }
                TextButton(onClick = { aula.elegido = d.name }, modifier = Modifier.heightIn(min = 48.dp), contentPadding = PaddingValues(0.dp)) {
                    Text("Señales y opciones", color = Celeste)
                    Icon(painterResource(R.drawable.ic_derecha), null, tint = Celeste)
                }
            }
        }
    }
    if (creando) NuevoDispositivo(
        alCerrar = { creando = false },
        alCrear = { nombre, accion ->
            creando = false
            aula.aprender(nombre, accion)
        },
    )
}

@Composable
private fun NuevoDispositivo(alCerrar: () -> Unit, alCrear: (String, String) -> Unit) {
    var nombre by remember { mutableStateOf("") }
    var accion by remember { mutableStateOf("ON") }
    AlertDialog(
        onDismissRequest = alCerrar,
        containerColor = FondoTarjeta,
        title = { Text("Nuevo dispositivo") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                CampoNombre(nombre, "Nombre", "Aire del aula") { nombre = it }
                Spacer(Modifier.height(12.dp))
                Text("Primera señal que vas a guardar:")
                listOf("ON" to "Encendido", "OFF" to "Apagado").forEach { (valor, texto) ->
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 48.dp).selectable(accion == valor, role = Role.RadioButton) { accion = valor },
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        RadioButton(selected = accion == valor, onClick = null)
                        Spacer(Modifier.width(8.dp))
                        Text(texto)
                    }
                }
            }
        },
        confirmButton = { BotonPrincipal("Crear y aprender", activo = nombreValido(nombre)) { alCrear(nombre.trim(), accion) } },
        dismissButton = { BotonSecundario("Cancelar", color = Texto, borde = BordeBoton, alTocar = alCerrar) },
    )
}

@Composable
private fun CampoNombre(valor: String, etiqueta: String, ejemplo: String, alCambiar: (String) -> Unit) {
    val largo = valor.isNotBlank() && !nombreValido(valor)
    OutlinedTextField(
        value = valor,
        onValueChange = alCambiar,
        label = { Text(etiqueta) },
        placeholder = { Text(ejemplo) },
        singleLine = true,
        isError = largo,
        supportingText = if (largo) ({ Text("El nombre es muy largo.") }) else null,
        modifier = Modifier.fillMaxWidth(),
    )
}

// ==========================================
// Un dispositivo: transmitir, aprender, renombrar y borrar
// ==========================================

@Composable
private fun Detalle(aula: EstadoAula, d: IrDevice) {
    var renombrando by remember { mutableStateOf(false) }
    var borrando by remember { mutableStateOf<List<IrSignal>?>(null) }
    val activo = aula.conectado == true

    LazyVerticalGrid(
        columns = columnas, modifier = anchoMaximo, contentPadding = PaddingValues(16.dp),
        verticalArrangement = espacio, horizontalArrangement = espacio,
    ) {
        item(span = { GridItemSpan(maxLineSpan) }) {
            Column {
                TextButton(onClick = { aula.elegido = null }, modifier = Modifier.heightIn(min = 48.dp), contentPadding = PaddingValues(0.dp)) {
                    Icon(painterResource(R.drawable.ic_volver), null, tint = Celeste)
                    Spacer(Modifier.width(8.dp))
                    Text("Dispositivos", color = Celeste)
                }
                Titulo(d.name)
                if (aula.conectado == false) {
                    Spacer(Modifier.height(16.dp))
                    SinConexion(aula)
                }
            }
        }
        item {
            Tarjeta {
                Etiqueta("Control")
                Spacer(Modifier.height(8.dp))
                BotonPrincipal(if (d.encender != null) "Encender" else "Encender: sin señal", Modifier.fillMaxWidth(), activo && d.encender != null) {
                    d.encender?.let(aula::transmitir)
                }
                Spacer(Modifier.height(8.dp))
                BotonSecundario(if (d.apagar != null) "Apagar" else "Apagar: sin señal", Modifier.fillMaxWidth(), activo && d.apagar != null) {
                    d.apagar?.let(aula::transmitir)
                }
            }
        }
        item {
            Tarjeta {
                Etiqueta("Aprender")
                Suave("Si la señal ya existe, se reemplaza.")
                Spacer(Modifier.height(8.dp))
                BotonSecundario("Aprender encendido", Modifier.fillMaxWidth(), activo) { aula.aprender(d.name, "ON") }
                Spacer(Modifier.height(8.dp))
                BotonSecundario("Aprender apagado", Modifier.fillMaxWidth(), activo) { aula.aprender(d.name, "OFF") }
            }
        }
        item {
            Tarjeta {
                Etiqueta("Señales guardadas")
                d.signals.forEach { s ->
                    Row(Modifier.fillMaxWidth().padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(s.nombre, Modifier.weight(1f), color = Texto)
                        BotonPeligro("Borrar") { borrando = listOf(s) }
                    }
                }
            }
        }
        item {
            Tarjeta {
                Etiqueta("Dispositivo")
                Spacer(Modifier.height(8.dp))
                BotonSecundario("Renombrar", Modifier.fillMaxWidth(), activo, color = Texto, borde = BordeBoton) { renombrando = true }
                Spacer(Modifier.height(8.dp))
                BotonPeligro("Borrar dispositivo", Modifier.fillMaxWidth()) { borrando = d.signals }
            }
        }
    }

    if (renombrando) {
        var nombre by remember { mutableStateOf(d.name) }
        AlertDialog(
            onDismissRequest = { renombrando = false },
            containerColor = FondoTarjeta,
            title = { Text("Renombrar") },
            text = { CampoNombre(nombre, "Nombre nuevo", "") { nombre = it } },
            confirmButton = {
                BotonPrincipal("Guardar", activo = nombreValido(nombre)) {
                    renombrando = false
                    aula.renombrar(d, nombre.trim())
                }
            },
            dismissButton = { BotonSecundario("Cancelar", color = Texto, borde = BordeBoton) { renombrando = false } },
        )
    }

    borrando?.let { senales ->
        AlertDialog(
            onDismissRequest = { borrando = null },
            containerColor = FondoTarjeta,
            title = { Text("Borrar") },
            text = {
                Text(
                    if (senales.size == d.signals.size) "¿Borrar ${d.name} con todas sus señales?"
                    else "¿Borrar la señal \"${senales.first().nombre}\" de ${d.name}?"
                )
            },
            confirmButton = {
                BotonPeligro("Borrar") {
                    borrando = null
                    aula.borrar(senales)
                }
            },
            dismissButton = { BotonSecundario("Cancelar", color = Texto, borde = BordeBoton) { borrando = null } },
        )
    }
}

// ==========================================
// Ajustes
// ==========================================

@Composable
private fun Ajustes(aula: EstadoAula) = Column(
    anchoMaximo.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = espacio,
) {
    Column {
        Etiqueta("Ajustes")
        Titulo("Conexión con el aula")
    }
    Tarjeta {
        Text("WiFi del colegio o $RED_AULA", color = Texto, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(4.dp))
        Suave("La app encuentra sola el equipo del aula. $RED_AULA no tiene internet: si el celular pregunta, elegí seguir conectado.")
        Spacer(Modifier.height(12.dp))
        BotonPrincipal(if (aula.comprobando) "Comprobando..." else "Comprobar conexión", activo = !aula.comprobando) { aula.reintentar() }
        Spacer(Modifier.height(8.dp))
        Suave(
            when (aula.conectado) {
                true -> "Conectado."
                false -> ERROR_RED
                null -> "Todavía no se comprobó."
            }
        )
    }
    Suave("Las señales se guardan en el equipo del aula, así que se ven desde cualquier celular. Versión ${BuildConfig.VERSION_NAME}.")
}
