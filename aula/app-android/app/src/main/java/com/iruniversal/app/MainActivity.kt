package com.iruniversal.app

import android.graphics.Color
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import com.iruniversal.app.ui.theme.Grupo5Theme
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT))
        Esp32.escucharWifi(applicationContext)
        val aula = EstadoAula(lifecycleScope)
        setContent { Grupo5Theme { AulaApp(aula) } }
        // Con la app a la vista se vuelve a consultar cada 8 s (las luces pueden cambiar desde otro celular)
        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                while (true) {
                    if (aula.aprendizaje == null) aula.cargar()
                    delay(8000)
                }
            }
        }
    }
}
