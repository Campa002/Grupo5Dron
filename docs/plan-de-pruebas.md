# Plan de pruebas

La columna **Resultado** se completa en clase (la guía paso a paso está en [guia-pruebas-en-clase.md](guia-pruebas-en-clase.md), con los mismos códigos). La columna **Antes de la clase** dice qué ya se verificó sin el hardware real.

Referencias: **Auto** = pruebas automáticas (`node --test`, 117 pruebas, también en el CI). **Navegador** = Playwright con Chromium. **Mock** = Tello simulado (plugin falso que respeta el contrato). **Edge + mock** = la cabina en Edge con el Tello simulado y la foto de prueba dibujada en el video. **ESP32 simulado** = servidor de prueba con los mismos endpoints. **Emulador** = Android 14 en el CI. **OpenSCAD** = modelo 3D.

## ESP32 del aula, web y app

| Código | Prueba | Esperado | Antes de la clase | Resultado |
| :--- | :--- | :--- | :--- | :--- |
| N1 | Arranque y red | Sin clic del relé; red IR-UNIVERSAL; 192.168.4.1 | Compila en el CI | |
| N2 | Luces | Un clic por orden; web y app muestran lo mismo | Navegador y emulador + ESP32 simulado | |
| N2b | LEDs IR | Los dos parpadean en la cámara al transmitir | — | |
| N3 | Proyector | Aprende y transmite encendido y apagado | Navegador y emulador + ESP32 simulado | |
| N4 | Aire (código largo) | 200 a 700 duraciones; el aire obedece | Buffer de 750 y espacios de 36 ms (en el código) | |
| N5 | Aprender después de transmitir | Espera el control; reemplaza la señal | El reemplazo, con el ESP32 simulado | |
| N6 | Memoria | Entran todas y siguen al desenchufar | Partición de 64 KB (calculado: 20 de 748 pulsos) | |
| N7 | Datos móviles y varios celulares | La app anda; nada se cuelga | — | |
| N8 | Sin la red | Mensaje claro y Reintentar | Navegador y emulador | |
| N9 | Alimentado por el cargador | No se reinicia con relé + LEDs + WiFi | — | |
| N10 | Portada y web del dron desde el ESP32 | Cargan en pocos segundos; el simulador vuela | Navegador + ESP32 simulado (6 tamaños) | |
| N11 | Las dos redes a la vez | IR-UNIVERSAL anda siempre; el colegio se reconecta solo | Compila en el CI | |
| N12 | WiFi del colegio: QR, app y .local | Llegan al aula sin escribir la dirección | Worker con KV falso + ESP32 simulado (`cloudflare/pruebas/worker.test.js`) y emulador | |
| N13 | Aislamiento de clientes | Se sabe si aísla; si aísla, IR-UNIVERSAL | — | |
| N14 | Descargas | Los APK se bajan e instalan encima | Navegador (6 tamaños, QR leídos); paquete en Apache con PHP | |
| — | App en 8 tamaños y con letra grande | Nada fuera de la pantalla; se usa todo | Emulador en el CI | |
| — | Web del aula de 320 a 1920 px | Sin scroll horizontal, botones de 44 px | Navegador (13 tamaños) | |
| H1-H2 | Lámpara con 220 V (con el profe) | Prende y apaga; apagada al desenchufar | — | |

## App del dron sin volar

| Código | Prueba | Esperado | Antes de la clase | Resultado |
| :--- | :--- | :--- | :--- | :--- |
| C1 | Abrir la app | Inicio con Cabina, Prueba Tello y Seguimiento | Navegador | |
| C2 | Seguimiento con la cámara del celular | Recuadro en la cara, etiqueta derecha, "Siguiendo" | Navegador con cámara falsa (foto de la NASA): sigue la cara al 96 % a los 16 s | |
| C3 | Diagnóstico | Lista y conclusión en palabras | Navegador: todo verde salvo velocidad (sin GPU) | |
| C4 | De espaldas | Pasa al cuerpo sin perderlo | Auto (cambio de cara a cuerpo) | |
| C5 | Perder el objetivo | "Objetivo perdido", rc 0 0 0 0, historial | Auto + navegador | |
| C2b | Historial y último objeto guardados | Siguen al reabrir; Limpiar los borra | Auto + navegador (cerrando y reabriendo) | |
| C6 | Tocar un recuadro | Elige ese y vuelve a confirmar | Auto | |
| C7 | Inclinación | Cambian los números | Auto (eventos simulados) | |
| — | Pantallas a 360, 390 y 412 px, vertical y horizontal | Sin scroll horizontal, botones de 44 px o más | Navegador | |

## Dron

| Código | Prueba | Esperado | Antes de la clase | Resultado |
| :--- | :--- | :--- | :--- | :--- |
| D1 | Prueba Tello | Cinco pasos en verde | Mock | |
| D2 | Cabina conectada | Datos, video, Despegar habilitado | Mock | |
| D2b | Cruces sobre el video y pantalla completa | Tres estados que quedan guardados; pantalla completa acostada con Despegar/Aterrizar y EMERGENCIA; "atrás" sale | Edge + mock, 17 tamaños | |
| D2c | Despegar y aterrizar en pantalla completa | Un botón: Despegar en el piso, Aterrizar en vuelo, apagado mientras despega o aterriza; EMERGENCIA al lado, igual que siempre | `tests/pantalla-completa.test.js` y simulador a 360, 412, 568, 640, 740, 768, 915 y 1280 px | |
| D3 | Seguimiento en el piso con el video del Tello | Solo marca el objetivo (recuadro y etiqueta); no manda nada al dron; cartel "Despegá para que el dron siga al objetivo…" | Edge + mock: en el piso no sale ningún rc y aparece el cartel | |
| E1 | Despegar y aterrizar | Confirmación; "En vuelo"; no aterriza solo | Mock (plugin 2.3.0) | |
| E2 | Botones de mantener apretado | Mueve mientras apretás, frena al soltar | Auto + mock | |
| E3 | Freno al soltar los botones | Al soltar frena y queda quieto; no hay botón de freno aparte | Auto + mock (lo mismo que E2) | |
| E3b | Inclinación: calibración automática | "Inclinación prendida: esta posición es quieto"; no se mueve hasta inclinarlo; se apaga al girar la pantalla | — | |
| E4 | EMERGENCIA | Motores apagados en el acto | Mock | |
| E5 | Salir de la cabina en vuelo | Aterriza antes | Simulador | |
| E6 | Pérdida de conexión | Freno y aterrizaje | Mock | |
| F1 | Seguir persona en vuelo | Despegar detiene el seguimiento; en el aire, Seguir lo confirma (8 de 75 %) y lo sigue despacio (giro hasta 20, altura y avance hasta 15, nunca de costado); si falta algo, "Todavía no sigue: motivo" | Edge + mock: despegar lo detiene con aviso; en vuelo confirma y manda rc dentro de los límites (roll 0, avance y altura hasta 15, giro hasta 20). PC lenta: no mueve el dron y dice "Todavía no sigue: la imagen se analiza muy lento" (*) | |
| F2 | Objetivo perdido | "Objetivo perdido: el dron queda quieto"; rc 0 0 0 0; lo retoma si vuelve cerca en 5 s | Auto + Edge + mock: aviso y rc 0 0 0 0 | |
| F3 | Qué detiene el seguimiento | Botón de movimiento, inclinación, Detener seguimiento, Aterrizar y EMERGENCIA lo detienen (con aviso cuando corresponde) | Edge + mock: un botón de movimiento y Aterrizar lo detienen | |
| — | Dejan de cumplirse las condiciones mientras sigue (por ejemplo, sin datos del dron) | Se detiene con freno y avisa el motivo; hay que volver a tocar Seguir; si se corta la conexión, el failsafe aterriza | Auto (`decidirSeguimiento`) | |
| — | Cabina de 320 a 1920 px, parado y acostado, sin conexión y en vuelo | Nada se pisa ni baja de 44 px; EMERGENCIA no tapa lo último; sin scroll horizontal | Edge + mock, 17 tamaños: sin errores de consola | |

(*) En esa PC, sin placa de video, el camino que mueve el dron se probó bajando solo el mínimo de detecciones por segundo en el navegador de prueba. Los límites no se tocaron.

## Carcasa

| Prueba | Esperado | Antes de la clase | Resultado |
| :--- | :--- | :--- | :--- |
| Piezas imprimibles en la cama redonda | Todas en un círculo de 160 mm | OpenSCAD: la más grande Ø137 | |
| Nada choca | Vista "choques" vacía | OpenSCAD | |
| Tiempo de impresión | Unas 6 h 45 min en total | PrusaSlicer | |
| Medidas de las piezas reales | Entran relé, ESP32, KY-022, PG7 | — (falta medir con calibre) | |
| Rótula | La bola entra a presión, gira y queda apuntando | OpenSCAD: gira 50° | |
| USB-C | Entra la ficha; el precinto sujeta el cable | OpenSCAD (la ficha no toca el cuerpo) | |
