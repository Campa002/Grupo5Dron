package com.iruniversal.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

// Siempre oscuro y con el azul institucional: sin los colores del fondo de pantalla del celular
private val Colores = darkColorScheme(
    primary = AzulClaro,
    onPrimary = Fondo,
    primaryContainer = AzulApagado,
    onPrimaryContainer = Celeste,
    inversePrimary = Azul,
    secondary = Celeste,
    onSecondary = Fondo,
    secondaryContainer = AzulApagado,
    onSecondaryContainer = Color.White,
    tertiary = Celeste,
    onTertiary = Fondo,
    tertiaryContainer = AzulApagado,
    onTertiaryContainer = Celeste,
    background = Fondo,
    onBackground = Texto,
    surface = Fondo,
    onSurface = Texto,
    surfaceVariant = FondoAviso,
    onSurfaceVariant = TextoSuave,
    surfaceTint = Azul,
    inverseSurface = Texto,
    inverseOnSurface = Fondo,
    error = Rojo,
    onError = Fondo,
    outline = BordeBoton,
    outlineVariant = Borde,
    surfaceBright = FondoAviso,
    surfaceDim = Fondo,
    surfaceContainer = FondoTarjeta,
    surfaceContainerHigh = FondoAviso,
    surfaceContainerHighest = FondoAviso,
    surfaceContainerLow = FondoTarjeta,
    surfaceContainerLowest = Fondo,
)

@Composable
fun Grupo5Theme(content: @Composable () -> Unit) =
    MaterialTheme(colorScheme = Colores, typography = Letras, content = content)
