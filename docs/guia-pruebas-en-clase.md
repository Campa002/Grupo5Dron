# Guía de pruebas en clase (80 minutos)

Todo lo que hay que probar, en orden: primero lo que no vuela, después el dron en el piso, después el vuelo con botones y al final el seguimiento. En cada prueba marcá **Anduvo** o **No anduvo** y anotá qué pasó (aunque haya andado, si algo te llamó la atención).

Si algo falla, no te trabes: anotá, copiá los datos que dice la sección "Qué copiarme si algo falla" y pasá a la prueba siguiente.

---

## 0. Antes de la clase (en casa)

### 0.1 Bajar los APK

1. Entrá al [PR 8](https://github.com/Campa002/Grupo5Dron/pull/8) → **Checks** → la última corrida verde (cuando esté en `main`: [Releases](https://github.com/Campa002/Grupo5Dron/releases/latest)).
2. En **Artifacts**, bajá los tres: `Grupo5Dron-app-debug`, `Grupo5Aula-app-debug` y `Grupo5Aula-esp32`.
3. Los dos primeros son un `.zip` con un `.apk` adentro: pasalos al celular. El tercero trae `littlefs.bin`, para el ESP32.

### 0.2 Instalar en el celular

1. Abrí cada `.apk` desde el celular. Si Android pregunta, permití "instalar apps desconocidas" para el explorador de archivos.
2. Si dice que no se puede instalar porque ya hay una versión con otra firma: desinstalá la versión vieja y volvé a instalar.
3. Quedan dos íconos: "Grupo 5 — Dron" y "Grupo 5 Aula" (son apps distintas, pueden estar las dos).

### 0.2b Modo técnico de la app del dron (lo vas a necesitar)

Prueba Tello, Sensores, el seguimiento con la cámara del celular, Diagnosticar, el Simulador, los datos de los comandos y los registros para copiar están escondidos en el **modo técnico**.

- **Prender:** tocá **5 veces seguidas** (rápido, sin pausas de más de un segundo) el título de arriba, "GRUPO 5 · DRON" (o "CABINA · …" dentro de la cabina). Aparece el aviso "Modo técnico activado" y el menú suma Prueba Tello, Sensores y Seguimiento con la cámara.
- **Apagar:** lo mismo, otros 5 toques ("Modo técnico apagado").
- Queda guardado en el celular. **Para la clase, prendelo al empezar** (las pruebas C y D lo usan) y apagalo al final para ver la app como la ve un usuario.

### 0.3 Cargar el ESP32

Con la placa por USB, seguí [Cómo cargar el proyecto en el ESP32](despliegue-hosting.md), opción A. No hace falta notebook con servidor ni internet en clase.

### 0.4 Sacar la app vieja del aula

La app nueva del aula es otra (antes era la del servidor): desinstalá la vieja "Grupo 5 Aula" para no confundirte.

### 0.5 Preparar el dron

- Batería del Tello cargada (y la de repuesto, si hay). Celular cargado.
- **Protectores de hélices puestos.**
- Tela o algo blando para la prueba de EMERGENCIA.

---

## Reglas de seguridad

**Para volar en el aula:**
- Protectores de hélices siempre puestos.
- Un espacio libre de 3 × 3 m como mínimo, sin personas debajo ni cerca. Lejos de ventiladores de techo y del aire acondicionado prendido (lo mueve el viento).
- Una persona tiene el celular y el dedo listo en **EMERGENCIA** (apaga los motores en el acto: el dron cae). Otra persona solo mira el dron y avisa.
- Nadie toca el dron con las hélices girando. Pelo largo atado.
- Si algo no se entiende, **Aterrizar** primero y después se piensa.

**Para el 220 V:**
- Todo el armado y las pruebas con 220 V, **con el profe**, y el profe revisa el cableado antes de enchufar.
- Mientras se arma o se toca la caja: **desenchufado** y con la térmica de las luces baja.
- La caja se cierra (tapa atornillada y prensacables ajustados) antes de enchufar.
- La fuente HLK-5M05 **ya no se usa**: tiene que estar desoldada o con sus cables cortados y aislados con termocontraíble. El ESP32 se alimenta solo por el USB-C con un cargador de celular.

---

## Plan de la clase

| Minutos | Bloque | Qué se necesita |
| :--- | :--- | :--- |
| 0 a 25 | A. ESP32 y app del aula, sin 220 V | ESP32 cargado, cargador, controles remotos |
| 25 a 35 | C. App del dron sin dron (cámara del celular) | Solo el celular |
| 35 a 45 | D. Dron en el piso, sin volar | Tello prendido, celular en su WiFi |
| 45 a 60 | E. Vuelo con botones | Espacio libre, alguien en EMERGENCIA |
| 60 a 75 | F. Seguimiento en vuelo | Una persona que se deje seguir |
| 75 a 80 | G. Copiar registros y anotar | — |

Si sobra tiempo, al final: H. Luces con 220 V (solo con el profe).

---

## A. ESP32 y app del aula, sin 220 V

Todo con el ESP32 alimentado por USB. **Sin 220 V conectado al relé.**

### N1. Arranque y red
- **Hacer:** con la placa ya cargada, abrí el monitor serie (115200) y buscá la red WiFi en el celular.
- **Debería:** sin clic del relé al arrancar; "Wi-Fi iniciado correctamente", IP 192.168.4.1; la red **IR-UNIVERSAL** aparece y deja entrar con la contraseña.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### N2. Luces (relé, GPIO 26)
- **Hacer:** desde la web `http://192.168.4.1` y desde la app: Encender y Apagar.
- **Debería:** un clic por orden, y la web y la app muestran el mismo estado (tarda hasta 8 s en verse en la otra). Si prende al revés: `RELE_PRENDIDO HIGH`.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Activo en: ☐ bajo ☐ alto — Qué pasó: ____________________

### N2b. LEDs IR
- **Hacer:** después de aprender una señal (N3), transmitila mirando los LEDs **con la cámara del celular**.
- **Debería:** los dos parpadean. Si la cámara de atrás no lo muestra, probá con la de adelante.
- **Resultado:** ☐ Anduvo ☐ No anduvo — ¿Los dos? ☐ sí ☐ uno solo ☐ ninguno — Qué pasó: ____________________

### N3. Aprender y transmitir el proyector (GPIO 15 y 18)
- **Hacer:** Agregar dispositivo → Proyector → Encendido; apretá el botón del control a menos de 1 m del receptor. Después Aprender apagado. Transmití los dos.
- **Debería:** "Listo: la señal quedó guardada" y el proyector obedece a los dos.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### N4. Aprender y transmitir el aire (código largo)
- **Hacer:** igual con el aire. En el monitor serie mandá `L` y anotá "Duraciones".
- **Debería:** entre 200 y 700 duraciones, y el aire obedece. Si dice "demasiado larga", apretá una sola vez.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Duraciones: ____ — Qué pasó: ____________________

### N5. Seguir aprendiendo después de transmitir
- **Hacer:** transmití tres veces seguidas y después volvé a aprender una señal.
- **Debería:** espera el control (no guarda sola lo que acaba de transmitir) y la reemplaza.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### N6. Memoria
- **Hacer:** aprendé todas las señales que usarían en el aula. Desenchufá y volvé a enchufar.
- **Debería:** siguen todas. Si avisa "la memoria está llena", anotá cuántas entraron.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Entraron: ____ — Qué pasó: ____________________

### N7. Datos móviles prendidos y varios celulares
- **Hacer:** con los datos móviles prendidos, usá la app (no la web). Después, tres celulares a la vez: uno transmite, otro mira la web y otro aprende.
- **Debería:** la app anda aunque la red no tenga internet (el navegador puede pedir que apagues los datos). Nada se cuelga más de un par de segundos.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### N8. Sin la red
- **Hacer:** apagá el WiFi del celular con la app abierta.
- **Debería:** "Conectate al WiFi del colegio o a la red IR-UNIVERSAL." y Reintentar.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### N9. Alimentación por el cargador
- **Hacer:** pasá el ESP32 al cargador de celular (5 V, 1 A o más). Transmití y prendé el relé varias veces.
- **Debería:** no se reinicia y la red no se corta.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Cargador (A): ____ — Qué pasó: ____________________

### N10. Portada y web del dron desde el ESP32
- **Hacer:** en el navegador, `http://192.168.4.1/`. Entrá al aula, volvé, entrá al dron y volá el simulador. Tocá **Descargar app** con un celular con internet (en el WiFi del colegio).
- **Debería:** la primera vez el dron tarda unos segundos en cargar; después es más rápido. No aparecen Seguir persona ni Seguir objeto. Se abre la página de descargas del hosting.
- **Resultado:** ☐ Anduvo ☐ No anduvo — ¿Cuánto tardó la primera vez? ____ s — Qué pasó: ____________________

### N11. Las dos redes a la vez
- **Hacer:** con `secrets.h` completo, mirá el monitor serie al arrancar. Conectá un celular a IR-UNIVERSAL y otro al WiFi del colegio.
- **Debería:** "Wi-Fi iniciado correctamente", "WiFi del colegio: conectado, IP ..." y "Aviso de la IP al hosting: listo (200)". Los dos celulares manejan las luces.
- **Hacer después:** dejá al ESP32 sin el WiFi del colegio (por ejemplo, con la clave mal en `secrets.h`) y usá IR-UNIVERSAL cinco minutos.
- **Debería:** IR-UNIVERSAL sigue andando; como mucho, un corte de un par de segundos por minuto. Al volver el colegio, se conecta solo en uno o dos minutos.
- **Resultado:** ☐ Anduvo ☐ No anduvo — IP: ____________ — Si el aviso falló, el número: ____ — Qué pasó: ____________________

### N12. En el WiFi del colegio
- **Hacer:** en un celular en ese WiFi: (1) escaneá el QR de la carcasa; (2) abrí la app del aula; (3) probá `http://grupo5aula.local/aula/`; (4) apagá y prendé el ESP32 y repetí.
- **Debería:** 1, 2 y 4 llegan al aula sin escribir ninguna dirección. El 3 puede no andar: es un extra. Con el ESP32 desenchufado más de 30 minutos, el QR dice "El equipo del aula no está conectado".
- **Resultado:** QR ☐ sí ☐ no — App ☐ sí ☐ no — .local ☐ sí ☐ no — Qué pasó: ____________________

### N13. ¿El WiFi del colegio aísla a los celulares?
Algunas redes no dejan que los dispositivos se vean entre sí. Desde el código no se puede saber.
- **Hacer:** si N11 dio "conectado" y "listo" pero N12 no abre, con una notebook en **el mismo WiFi** corré `ping IP-DEL-ESP32` y `curl http://IP-DEL-ESP32/status`. Antes, fijate que la notebook tenga una IP parecida (`ipconfig`).
- **Si contesta** `IR UNIVERSAL OK`: no aísla. Revisá los datos móviles del celular o la IP que da `https://40.160.138.65/aula/ip.php`.
- **Si no contesta ninguno:** la red aísla a los clientes (o separa los WiFi en redes distintas). Anda el resto, pero en ese WiFi no se llega al ESP32: **se usa IR-UNIVERSAL**. La única solución es que quien administra el WiFi lo permita para el ESP32.
- **Resultado:** ☐ No aísla ☐ Aísla — Qué pasó: ____________________

### N14. Descargas
- **Hacer:** después de correr `docker/desplegar.sh`, en un celular con datos móviles abrí `https://40.160.138.65/descargas/` y bajá los dos APK (uno con el botón y otro con el QR).
- **Debería:** se instalan encima de los anteriores, sin desinstalar (si está cargada la firma fija).
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

---

## C. App del dron sin dron (cámara del celular)

### C1. Abrir la app del dron
- **Hacer:** abrí "Grupo 5 — Dron".
- **Debería:** entra directo al inicio (sin login) con un solo botón grande, **Entrar a la cabina**; el menú tiene Inicio y Cabina. No se ve nada de prueba.
- **Hacer después:** 5 toques seguidos en "GRUPO 5 · DRON".
- **Debería:** "Modo técnico activado"; en el inicio aparecen Prueba Tello, Seguimiento con la cámara del celular y Sensores, y en el menú también (más Configuración). Dejalo prendido para el resto de la clase.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### C2. Seguimiento con la cámara del celular
- **Hacer:** (modo técnico) Inicio → **Seguimiento con la cámara del celular** → **Seguir persona**. Aceptá el permiso de la cámara. Apuntá a un compañero de frente, a 1 o 2 m, que se quede quieto.
- **Debería:**
  - el video sin espejar, con un recuadro en la **cara** y la etiqueta "Persona 9x %" arriba a la derecha del recuadro (que se lea derecha, no espejada);
  - la tarjeta de Estado pasa de "Buscando objetivo..." (naranja) a "Confirmando: Persona (n/8)" y a "Siguiendo: Persona" (verde);
  - arriba a la derecha del video, la cantidad de FPS.
- Anotá los FPS: ______ y cuánto tarda en pasar a "Siguiendo": ______ s
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### C2b. Lo guardado
- **Hacer:** después de C2, cerrá la app del todo (sacala de las recientes) y abrila: entrá a la cabina y bajá hasta Historial de detección. Tocá **Limpiar**, cerrala y volvé a abrir.
- **Debería:** la primera vez está lo de antes, con fecha y hora; después de Limpiar, no vuelve. La velocidad arranca en Lenta y la inclinación apagada.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### C3. Diagnóstico (sobre todo si queda en "Buscando")
- **Hacer:** (modo técnico) tocá **Diagnosticar** (abajo de todo) apuntando a la persona.
- **Debería:** una lista con puntos verdes o rojos (imagen, brillo, placa de video, foto de prueba, persona en la imagen, velocidad) y una conclusión en palabras. Tocá **Copiar diagnóstico** y guardalo para mandármelo, ande o no ande.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Conclusión: ______________________________

### C4. De espaldas: el cuerpo de respaldo
- **Hacer:** con el seguimiento en "Siguiendo", que la persona se dé vuelta.
- **Debería:** el recuadro pasa de la cara al **cuerpo** y la tarjeta dice "No ve la cara: sigue el cuerpo"; no se pierde. Al darse vuelta de nuevo, vuelve a la cara.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### C5. Perder el objetivo
- **Hacer:** que la persona salga de la imagen.
- **Debería:** en menos de un segundo pasa a "Objetivo perdido" (rojo) y el comando (se ve con el modo técnico) queda en "rc 0 0 0 0". El Historial anota "Siguiendo" y "Objetivo perdido" con la hora. **Limpiar** vacía el historial.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### C6. Tocar un recuadro para elegir
- **Hacer:** con dos personas (o una persona y una botella o una taza) en la imagen, tocá el recuadro de la que no está siguiendo.
- **Debería:** dice "Elegido: …", vuelve a confirmar (n/8) y sigue a la elegida. Los objetos muestran su nombre en español ("Botella 78 %").
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### C6b. Seguir objeto
- **Hacer:** poné una botella (o una taza, una mochila) frente a la cámara. Tocá **Seguir objeto**, elegí "Botella" en la lista ("Objetos que reconoce la app") y tocá **Seguir este objeto**.
- **Debería:** "Buscando objetivo..." (naranja), "Confirmando: Botella (n/8)" y después "Siguiendo: Botella" (verde); el botón Seguir objeto queda marcado. Tocá **Seguir persona** y vuelve a buscar una persona.
- **Hacer después:** Seguir objeto → **Agregar objeto propio**. Cargá de 3 a 15 fotos de un objeto (por ejemplo, una cartuchera), ponele nombre y guardalo. Volvé (Volver a la cabina o el menú) y abrí de nuevo Seguir objeto.
- **Debería:** el objeto aparece primero en la lista, en "Mis objetos"; al elegirlo y tocar Seguir este objeto, lo busca.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### C7. Inclinación del celular
- **Hacer:** (modo técnico) Menú → Sensores. Inclinate con el celular hacia adelante, atrás y a los costados.
- **Debería:** cambian los números de "Adelante / atrás" y "Costados". Si el celular no tiene giroscopio (el A06 no tiene), dice que usa el acelerómetro.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

---

## D. Dron en el piso, sin volar

Celular conectado al WiFi del Tello (`TELLO-…`). Los datos móviles pueden quedar prendidos.

### D1. Prueba Tello
- **Hacer:** (modo técnico) Inicio → Prueba Tello → "Probar conexión".
- **Debería:** los cinco pasos en verde (conexión, respuesta, batería, datos y video) y "Listo para volar". Dice qué red usa.
- Tocá **Copiar informe** y guardalo (mandámelo siempre, ande o no).
- **Resultado:** ☐ Anduvo ☐ No anduvo — Batería: ____ % — Qué pasó: ____________________

### D2. Cabina conectada
- **Hacer:** Inicio → Entrar a la cabina. Acostá el celular.
- **Debería:** "Conectado (en tierra)", batería y altura sobre el video, video del Tello sin cuadros rotos, "Despegar" habilitado (si dice "Esperando datos del dron…", esperá unos segundos).
- **Resultado:** ☐ Anduvo ☐ No anduvo — ¿Video con cuadros rotos? ☐ sí ☐ no — Qué pasó: ____________________

### D2b. Cruces sobre el video y pantalla completa
- **Hacer:** sin despegar, tocá el botón del ojo tres veces. Cerrá la app y volvé a entrar. Tocá el botón de pantalla completa; salí con "atrás"; entrá otra vez y salí con el mismo botón.
- **Debería:** las cruces pasan de visibles a más transparentes y a ocultas, y al volver a entrar quedan como estaban. En pantalla completa se acuesta la pantalla, se esconden las barras de Android y se ven las cruces y, abajo entre ellas, Despegar y EMERGENCIA (roja); "atrás" sale sin irse de la cabina. Nada se pisa, parado ni acostado.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### D2c. Despegar y aterrizar desde la pantalla completa
- **Hacer:** con el dron conectado y 3 × 3 m libres, entrá a pantalla completa. Tocá Despegar y confirmá. Ya en el aire, tocá Aterrizar. Despegá otra vez desde la pantalla completa y, a poca altura, tocá EMERGENCIA.
- **Debería:** Despegar pide la confirmación de siempre; mientras sube dice "Despegando…" y no se puede tocar; en el aire dice Aterrizar; mientras baja dice "Aterrizando…"; en el piso vuelve a Despegar. EMERGENCIA corta los motores como en la pantalla normal. En ningún momento hay que salir de la pantalla completa, y los dos botones no tapan las cruces ni los botones de arriba.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### D3. Seguimiento en el piso: solo marca, no manda nada
- **Hacer:** con el dron en la mano (o sobre una mesa) apuntando a una persona a 2 o 3 m, tocá **Seguir persona** (fila de arriba).
- **Debería:** recuadro en la cara con la etiqueta "Persona 9x %", "Siguiendo: Persona" y el cartel "Despegá para que el dron siga al objetivo. Ya en el aire, volvé a tocar Seguir." Los motores no arrancan y el dron no hace nada. El botón pasa a decir "Detener seguimiento" y "Seguir objeto" se oculta.
- **Hacer después:** tocá **Detener seguimiento**.
- **Debería:** "Seguimiento detenido." y el botón vuelve a decir "Seguir persona". (Si en vez de eso despegás con el seguimiento andando, se detiene solo con el aviso "Seguimiento detenido para despegar. En el aire, tocá Seguir…": se ve en F1.)
- **Resultado:** ☐ Anduvo ☐ No anduvo — FPS: ____ — Qué pasó: ____________________

---

## E. Vuelo con botones

Espacio libre, protectores, alguien con el dedo en EMERGENCIA.

### E1. Despegar y aterrizar
- **Hacer:** Despegar → confirmar. Esperá que quede quieto. Aterrizar.
- **Debería:** pide confirmación; despega, pasa a "En vuelo" en pocos segundos (no se queda en "Despegando..."); no aterriza solo a los 15 s; Aterrizar lo baja y pasa a "Conectado (en tierra)".
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### E2. Botones de mantener apretado
- **Hacer:** en vuelo, velocidad **Lenta**: mantené apretado Adelante 1 segundo y soltá; lo mismo con Atrás, Izquierda, Derecha, Subir, Bajar y los dos giros.
- **Debería:** se mueve mientras está apretado y **frena al soltar**. Con dos dedos se combinan.
- **Resultado:** ☐ Anduvo ☐ No anduvo — ¿Lenta es manejable? ☐ sí ☐ muy rápido ☐ muy lento — Qué pasó: ____________________

### E3. Freno al soltar los botones
- **Hacer:** en vuelo, velocidad **Normal**: mantené apretado Adelante 2 segundos y soltá de golpe. Lo mismo con un giro.
- **Debería:** al soltar, el dron frena y queda quieto en el aire (puede deslizar un poco). No hay botón de freno aparte: el freno es soltar. Si hace falta más, están **Aterrizar** y **EMERGENCIA**.
- **Resultado:** ☐ Anduvo ☐ No anduvo — ¿Cuánto se desliza al soltar? ______ — Qué pasó: ____________________

### E3b. Inclinación: calibración automática
- **Hacer:** en vuelo, sostené el celular como lo vas a usar para volar y tocá **Inclinación: apagada** (fila de arriba). Quedate quieto unos segundos. Después inclinalo un poco hacia adelante y volvé a la posición del principio.
- **Debería:** aviso "Inclinación prendida: esta posición es quieto." y el botón dice "Inclinación: activa". Mientras no lo inclinás, el dron **no se mueve**; al inclinarlo hacia adelante avanza, y al volver a la posición del principio frena. Los botones de avanzar y de costado quedan bloqueados (subir, bajar y girar siguen andando).
- **Hacer después:** girá la pantalla (de acostado a parado o al revés).
- **Debería:** "Cambió la orientación de la pantalla: se apagó el control por inclinación…". Para usarla de nuevo, hay que volver a prenderla en la posición nueva. Tocá el botón otra vez para apagarla ("Inclinación apagada.").
- **Resultado:** ☐ Anduvo ☐ No anduvo — ¿Se movió solo al prenderla? ☐ sí ☐ no — Qué pasó: ____________________

### E4. EMERGENCIA (a poca altura)
- **Hacer:** con el dron a menos de 50 cm de altura y sobre algo blando, tocá EMERGENCIA.
- **Debería:** los motores se apagan en el acto (cae).
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### E5. Salir de la cabina en vuelo
- **Hacer:** en vuelo, abrí el menú y andá al Inicio. Confirmá.
- **Debería:** avisa y aterriza antes de salir.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### E6. Pérdida de conexión (failsafe), si el profe está de acuerdo
- **Hacer:** en vuelo, a 1 m de altura, alejate con el celular hasta que se corte o apagá el WiFi del celular.
- **Debería:** a los ~3,5 s: "Se cortó la conexión con el dron: frenando y aterrizando". El dron aterriza (si no le llegan órdenes, el Tello aterriza solo a los ~15 s).
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

---

## F. Seguimiento en vuelo

Una persona se pone de frente al dron (puede estar cerca o lejos: el dron no necesita que esté a varios metros para empezar a seguirla). Otra con el dedo en EMERGENCIA. Acá el dron **sí se mueve solo**, despacio.

Para que lo mueva tienen que cumplirse todas estas condiciones: altura entre 80 y 250 cm, batería de 30 % o más, que lleguen datos del dron, que el celular analice la imagen con la placa de video y que haga 4 detecciones por segundo o más.

### F1. Seguir persona en vuelo
- **Hacer:** en el piso, tocá **Seguir persona** y después **Despegar** → confirmar.
- **Debería:** al despegar, el seguimiento se detiene con el aviso "Seguimiento detenido para despegar. En el aire, tocá Seguir…". El dron no sigue a nadie todavía.
- **Hacer después:** subí a la altura de la cara (con Subir, unos 120 cm) y recién ahí tocá **Seguir persona** (fila de arriba). La persona camina despacio de costado, 1 m para cada lado, y da un paso hacia adelante y otro hacia atrás.
- **Debería:**
  - "Confirmando: Persona (n/8)" y después "Siguiendo: Persona" (necesita 8 detecciones seguidas de 75 % o más);
  - el dron gira despacio para mirar a la persona (giro hasta 20 de 100) y sube o baja un poco; si la persona está lejos, avanza despacio (hasta 15) hasta unos 2 m (1,7 m si se ve la cara); si está a esa distancia o más cerca, **se queda en el lugar** (sigue girando y subiendo o bajando para mirarla); **nunca retrocede solo ni se mueve de costado**;
  - si la persona se acerca, el dron no se aleja solo: alejate vos o tocá **Detener seguimiento**;
  - con el modo técnico, el comando "rc 0 X Y Z" a la vista (el primer número, el de costado, siempre 0).
- **Si no lo mueve:** el cartel dice "Todavía no sigue: …" con el motivo (por ejemplo, altura menor a 80 cm, batería menor a 30 %, la imagen se analiza muy lento). Anotalo. Si era la altura, subí con Subir: cuando se cumple, empieza solo.
- **Si deja de cumplirse algo mientras lo movía:** frena, avisa "El seguimiento se detuvo: …" con el motivo, y hay que volver a tocar Seguir persona.
- **Resultado:** ☐ Anduvo ☐ No anduvo — FPS en vuelo: ____ — Motivo si no lo movió: ________ — Qué pasó: ____________________

### F2. Objetivo perdido = quieto
- **Hacer:** con el dron siguiendo, que la persona salga de la imagen (o se tape la cara y se vaya). Después, antes de 5 segundos, que vuelva al mismo lugar.
- **Debería:** aviso "Objetivo perdido: el dron queda quieto." (y, con el modo técnico, "rc 0 0 0 0"): el dron **se queda quieto** en el aire; no aterriza ni se mueve solo. Si la persona vuelve cerca antes de 5 s, la retoma y sigue.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### F3. Qué detiene el seguimiento
Probá de a uno; después de cada uno, volvé a tocar **Seguir persona** (en el aire) para el siguiente.
- **Botón:** tocá cualquier botón de movimiento. **Debería:** "Tocaste un botón de movimiento: el seguimiento se detuvo." y el dron responde al botón.
- **Inclinación:** tocá **Inclinación: apagada**. **Debería:** "Prendiste la inclinación: el seguimiento se detuvo." y queda prendida la inclinación (apagala después). Al revés también: tocar Seguir persona apaga la inclinación.
- **Detener:** tocá **Detener seguimiento**. **Debería:** "Seguimiento detenido." y el dron queda quieto.
- **Aterrizar:** tocá **Aterrizar**. **Debería:** aterriza normalmente y el seguimiento se apaga (el botón vuelve a decir "Seguir persona").
- **EMERGENCIA:** también lo apaga. No hace falta repetirlo si ya anduvo E4; si lo probás, que sea a poca altura y sobre algo blando.
- **Resultado:** ☐ Anduvo ☐ No anduvo — ¿Cuál falló? ________ — Qué pasó: ____________________

---

## G. Copiar registros y anotar (últimos 5 minutos)

Copiá y guardá (en un mensaje o un archivo de notas) lo que haya, aunque todo haya andado:

- [ ] Informe de **Prueba Tello** ("Copiar informe").
- [ ] **Diagnóstico** del seguimiento (C3), con la cámara del celular y, si se pudo, en la cabina con el video del Tello.
- [ ] Con el **modo técnico** prendido (5 toques en el título), en la cabina: "Copiar registro de comandos" y "Copiar registro" del seguimiento.
- [ ] Al final, apagá el modo técnico (5 toques) y mirá que la app quede simple: inicio con Entrar a la cabina, menú con Inicio y Cabina.
- [ ] Lo que mostró el **monitor serie** del ESP32 en A4 y A5 (protocolos, bits y pulsos de los controles).
- [ ] FPS en el celular (C2, D3, F1).
- [ ] Si el relé es activo en alto o en bajo (A2).

---

## H. Luces con 220 V (solo con el profe, si sobra tiempo)

### H1. Revisión antes de enchufar
- **Hacer (con el profe):** todo desenchufado y con la térmica baja. Revisar: la HLK desconectada y aislada; la fase entra por un PG7 al COM del relé y sale del NO por el otro PG7 hacia la lámpara; NC libre; el neutro no entra a la caja; ningún cable de 220 V en el piso de arriba; tapa atornillada; prensacables ajustados.
- **Resultado:** ☐ Revisado por el profe — Observaciones: ____________________

### H2. Prender y apagar la lámpara
- **Hacer:** subir la térmica, enchufar el cargador del ESP32 y, desde la app, Encender y Apagar las luces.
- **Debería:** la lámpara se prende y se apaga. Al desenchufar el cargador, la lámpara queda apagada.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

---

## Qué copiarme si algo falla

| Si falla… | Copiame |
| :--- | :--- |
| La conexión con el Tello | "Copiar informe" de Prueba Tello, y si los datos móviles estaban prendidos o apagados |
| El despegue, los botones o el aterrizaje | Modo técnico → cabina → "Copiar registro de comandos" |
| El seguimiento ("Buscando" siempre, recuadros raros) | "Copiar diagnóstico" y, en modo técnico, "Copiar registro" del seguimiento; una captura de pantalla |
| El seguimiento en vuelo (no lo mueve o se detiene) | El motivo que muestra ("Todavía no sigue: …" o "El seguimiento se detuvo: …"), el "rc …" con el modo técnico y "Copiar registro" del seguimiento |
| El ESP32 (no se conecta, no aprende, no emite) | Todo lo que sale en el monitor serie |
| La app del aula | El mensaje que aparece (toast) y una captura |
| Cualquier cosa | Qué tocaste, qué esperabas y qué pasó (aunque sea en una línea) |
