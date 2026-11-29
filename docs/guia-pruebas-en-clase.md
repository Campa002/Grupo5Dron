# Guía de pruebas en clase (80 minutos)

Todo lo que hay que probar, en orden: primero lo que no vuela, después el dron en el piso, después el vuelo con botones y al final el seguimiento. En cada prueba marcá **Anduvo** o **No anduvo** y anotá qué pasó (aunque haya andado, si algo te llamó la atención).

Si algo falla, no te trabes: anotá, copiá los datos que dice la sección "Qué copiarme si algo falla" y pasá a la prueba siguiente.

---

## 0. Antes de la clase (en casa)

### 0.1 Bajar los APK

1. Entrá a GitHub → pestaña **Actions** → la última corrida verde del workflow en la rama `interfaz-bootstrap` (PR #6). Esta guía es para esa versión. Si algo sale mal, la de respaldo es la del PR #5 ("NO MERGEAR: para probar en clase"), que tiene la interfaz anterior (sin modo técnico por toques ni "Seguir objeto").
2. Abajo de todo, en **Artifacts**, bajá los dos:
   - `Grupo5Dron-app-debug` → la app del dron;
   - `Grupo5Aula-app-debug` → la app del aula.
3. Cada uno es un `.zip` con un `.apk` adentro. Pasalos al celular.

### 0.2 Instalar en el celular

1. Abrí cada `.apk` desde el celular. Si Android pregunta, permití "instalar apps desconocidas" para el explorador de archivos.
2. Si dice que no se puede instalar porque ya hay una versión con otra firma: desinstalá la versión vieja y volvé a instalar.
3. Quedan dos íconos: "Grupo 5 — Dron" y "Grupo 5 Aula" (son apps distintas, pueden estar las dos).

### 0.2b Modo técnico de la app del dron (lo vas a necesitar)

Prueba Tello, Sensores, el seguimiento con la cámara del celular, Diagnosticar, el Simulador, los datos de los comandos y los registros para copiar están escondidos en el **modo técnico**.

- **Prender:** tocá **5 veces seguidas** (rápido, sin pausas de más de un segundo) el título de arriba, "GRUPO 5 · DRON" (o "CABINA · …" dentro de la cabina). Aparece el aviso "Modo técnico activado" y el menú suma Prueba Tello, Sensores y Seguimiento con la cámara.
- **Apagar:** lo mismo, otros 5 toques ("Modo técnico apagado").
- Queda guardado en el celular. **Para la clase, prendelo al empezar** (las pruebas C y D lo usan) y apagalo al final para ver la app como la ve un usuario.

### 0.3 Preparar el servidor del aula en la notebook (XAMPP)

En clase no hace falta el hosting: el aula se prueba con la notebook como servidor y el **navegador** del celular. La web usa sola la API de la notebook (no se configura nada). El APK del aula todavía no tiene servidor (necesita el hosting con HTTPS): si lo abrís, el login muestra "Falta configurar el servidor del aula" y no deja entrar; eso es lo esperado.

1. En `C:\xampp\htdocs\` armá esta estructura (copiando del repo):
   - `htdocs\api\` ← `backend\api\`
   - `htdocs\config\` ← `backend\config\` (con tu `config.php`)
   - `htdocs\includes\` ← `backend\includes\`
   - `htdocs\aula\` ← `backend\public-aula\`
2. En phpMyAdmin: creá la base `grupo5dron_db` e importá `backend\sql\schema.sql` (borra y vuelve a crear todo: así arranca limpia, con el proyector y el aire sin códigos).
3. En `config.php`: `esp32_token` igual al de `config.h` del ESP32.
4. Prendé Apache y MySQL. Probá en la notebook: `http://localhost/aula/` → tiene que aparecer el login.
5. Anotá la IP de la notebook en la red que van a usar (`ipconfig` en PowerShell, "Dirección IPv4"): ______________
6. Si el celular no llega a `http://IP/aula/`, en el firewall de Windows permití Apache en redes privadas.

**Red:** la notebook, el ESP32 y el celular tienen que estar en la **misma red WiFi de 2,4 GHz** (el ESP32 no ve 5 GHz). Si la red de la escuela bloquea, usá la zona WiFi (hotspot) de otro celular.

### 0.4 Preparar el ESP32

1. Copiá `src/config.h.example` como `src/config.h` y completá:
   - `WIFI_SSID` y `WIFI_PASSWORD` de la red de la clase;
   - `API_URL` = `http://IP-de-la-notebook/api/esp32.php` (con `http://`, no `https://`);
   - `ESP32_TOKEN` = el mismo de `config.php`;
   - `RELE_ACTIVO_EN_BAJO` (si ya sabés si tu relé es activo en bajo o en alto; si no, se averigua en la prueba A2).
2. Llevá la notebook con PlatformIO (VS Code) para subir el banco de pruebas y después el firmware. Los pasos están en el README del firmware, sección "Primer arranque".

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
| 0 a 10 | A. Circuito del aula, sin 220 V (banco de pruebas) | ESP32, notebook con PlatformIO, controles remotos |
| 10 a 25 | B. App del aula con el ESP32 | Notebook con XAMPP, misma red WiFi |
| 25 a 35 | C. App del dron sin dron (cámara del celular) | Solo el celular |
| 35 a 45 | D. Dron en el piso, sin volar | Tello prendido, celular en su WiFi |
| 45 a 60 | E. Vuelo con botones | Espacio libre, alguien en EMERGENCIA |
| 60 a 75 | F. Seguimiento en vuelo | Una persona que se deje seguir |
| 75 a 80 | G. Copiar registros y anotar | — |

Si sobra tiempo, al final: H. Luces con 220 V (solo con el profe).

---

## A. Circuito del aula, sin 220 V (banco de pruebas)

Todo con el ESP32 alimentado por USB (de la notebook o del cargador). **Sin 220 V conectado al relé.**

### A1. Subir el banco de pruebas
- **Hacer:** en la notebook, subí `tests/test_hardware.ino` (README del firmware, "Primer arranque", paso 3). Abrí el monitor serie a 115200.
- **Debería:** aparece el menú "BANCO DE PRUEBAS DE HARDWARE" con las opciones 1 a 4.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### A2. Relé (y si es activo en alto o en bajo)
- **Hacer:** mandá `1`.
- **Debería:** el relé hace **clic al prender y clic al apagar** (2 segundos entre medio). Al arrancar el ESP32 tiene que estar apagado (sin clic, LED del relé apagado).
- **Si hace al revés** (arranca prendido y "prende" cuando debería apagar): el relé es activo en alto. Cambiá `RELE_ACTIVO_EN_BAJO` a `0` en `config.h` y en `test_hardware.ino`.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Activo en: ☐ bajo ☐ alto — Qué pasó: ____________________

### A3. LEDs IR
- **Hacer:** mandá `2` y mirá los LEDs IR **con la cámara del celular** (el ojo no ve el infrarrojo).
- **Debería:** **los dos LEDs** parpadean 5 veces en la pantalla del celular (violeta o blanco). Si la cámara de atrás no lo muestra, probá con la de adelante.
- **Resultado:** ☐ Anduvo ☐ No anduvo — ¿Los dos? ☐ sí ☐ uno solo ☐ ninguno — Qué pasó: ____________________

### A4. Receptor con el control del proyector
- **Hacer:** mandá `3`, apuntá el control del proyector al KY-022 (a menos de 1 m) y apretá encender.
- **Debería:** aparece "SEÑAL DETECTADA" con protocolo, código, bits y pulsos. Anotá:
  - Protocolo: ________ Bits: ______ Pulsos: ______ ¿Dice CORTADA? ☐ sí ☐ no
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### A5. Receptor con el control del aire acondicionado
- **Hacer:** igual que A4, con el control del aire (apretá encender, con la temperatura y el modo que usarían en clase).
- **Debería:** "SEÑAL DETECTADA". Los aires mandan códigos **largos**: lo normal es un protocolo de aire (por ejemplo COOLIX, DAIKIN, GREE, MIDEA, LG, SAMSUNG_AC) con muchos bits (más de 100), o UNKNOWN con muchos pulsos (200 a 600). **No tiene que decir CORTADA.**
  - Protocolo: ________ Bits: ______ Pulsos: ______ ¿Dice CORTADA? ☐ sí ☐ no
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________
- **Si sale UNKNOWN con pocos pulsos (menos de 50) o CORTADA:** copiame todo lo que salió en el monitor serie.

---

## B. App del aula con el ESP32 (sin 220 V)

### B1. Subir el firmware real y ver que se conecta
- **Hacer:** subí el firmware (`pio run --target upload`, README del firmware, "Primer arranque", paso 5) y mirá el monitor serie.
- **Debería:** se conecta al WiFi, muestra su IP y "Heartbeat" cada 10 segundos sin errores.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### B2. Entrar a la app del aula
- **Hacer:** en el **navegador** del celular (en la misma red), entrá a `http://IP-de-la-notebook/aula/` e iniciá sesión con `piris@grupo5dron.local` / `password`.
- **Debería:** te pide cambiar la contraseña (poné una nueva y anotala) y después muestra "Control del aula" con Luces, Proyector, Aire acondicionado y "04 — Aprender código". Arriba: "Equipo del aula en línea" con punto verde.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### B2b. APK del aula (sin servidor todavía)
- **Hacer:** abrí la app "Grupo 5 Aula" en el celular.
- **Debería:** el login muestra "Falta configurar el servidor del aula", el botón Ingresar queda apagado y no pide ninguna dirección. (Es lo esperado hasta tener el hosting.)
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### B3. Aprender el código del proyector
- **Hacer:** en "04 — Aprender código" elegí Proyector → Encender y tocá **Aprender**. Cuando diga "Escuchando", apuntá el control del proyector al receptor y apretá encender **una vez**.
- **Debería:** en unos segundos dice "Código guardado para Proyector: Encender (protocolo …, … bits)". El botón Encender del proyector se habilita.
- Repetí con Proyector → Apagar.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Protocolo que guardó: ________ — Qué pasó: ____________________

### B4. Prender y apagar el proyector
- **Hacer:** apuntá **una de las cápsulas** al proyector y tocá Encender. Después Apagar.
- **Debería:** el proyector se prende y se apaga. Aparece "Proyector: encender: listo".
- **Resultado:** ☐ Anduvo ☐ No anduvo — Distancia: ____ m — Qué pasó: ____________________

### B5. Aprender y usar el aire (código largo)
- **Hacer:** Aprender código → Aire acondicionado → Encender (con el control en la temperatura y el modo que quieran). Después Apagar. Después apuntá **la otra cápsula** al aire y probá Encender y Apagar desde la app.
- **Debería:** "Código guardado" con un protocolo de aire o UNKNOWN; el aire se prende y se apaga. Mientras tanto, el proyector **no** tiene que reaccionar (cada aparato responde solo a su código).
- **Resultado:** ☐ Anduvo ☐ No anduvo — Protocolo: ________ Bits: ______ — Qué pasó: ____________________
- **Ojo:** en muchos aires el código lleva la temperatura completa. Si aprendés "Subir temperatura" con el control en 24 °C, ese botón siempre deja el aire en 24 °C (no sube de a un grado). Probalo y anotá cómo se comporta.

### B6. Subir y bajar la temperatura (si da el tiempo)
- **Hacer:** aprendé Subir temperatura y Bajar temperatura (aparecen en la sección del aire cuando tienen código). Probalos.
- **Debería:** el aire cambia la temperatura (ver la nota de B5).
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### B7. Luces (relé) sin 220 V
- **Hacer:** entrá como `admin@grupo5dron.local` / `password` (cambiá la contraseña), andá a Administración → Configuración y activá "Relé habilitado". Volvé al aula y tocá "Encender luces" y "Apagar luces".
- **Debería:** el relé hace clic al encender y al apagar; aparece "Luces: encender: listo". Antes de habilitarlo, tiene que decir que el relé está desactivado.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### B8. Alimentación por el cargador
- **Hacer:** desenchufá el ESP32 de la notebook y enchufalo al **cargador de celular** (5 V, 1 A o más). Repetí B4 (proyector) y B7 (relé) a la vez varias veces.
- **Debería:** el ESP32 no se reinicia (en la app sigue "en línea") y el relé y los LEDs andan igual.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Cargador usado (A): ____ — Qué pasó: ____________________


## B bis. ESP32 nuevo (IR Universal) y app "Grupo 5 Aula" nueva

Reemplaza a la parte B (la del servidor). Sin 220 V en el relé. El firmware y cómo subirlo: `aula/firmware-esp32/README.md`.

### N1. Arranque y red
- **Hacer:** subí `sketch_nov17a`, abrí el monitor serie (115200) y buscá la red WiFi en el celular.
- **Debería:** sin clic del relé al arrancar; "Wi-Fi iniciado correctamente", IP 192.168.4.1; la red **IR-UNIVERSAL** aparece y deja entrar con la contraseña.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Qué pasó: ____________________

### N2. Luces (relé, GPIO 26)
- **Hacer:** desde la web `http://192.168.4.1` y desde la app: Encender y Apagar.
- **Debería:** un clic por orden, y la web y la app muestran el mismo estado (tarda hasta 8 s en verse en la otra). Si prende al revés: `RELE_PRENDIDO HIGH`.
- **Resultado:** ☐ Anduvo ☐ No anduvo — Activo en: ☐ bajo ☐ alto — Qué pasó: ____________________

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
- **Hacer:** salí de IR-UNIVERSAL con la app abierta.
- **Debería:** "Conectá el celular a la red WiFi IR-UNIVERSAL." y Reintentar.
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
- **Debería:** las cruces pasan de visibles a más transparentes y a ocultas, y al volver a entrar quedan como estaban. En pantalla completa se acuesta la pantalla, se esconden las barras de Android y se ven las cruces, Aterrizar y EMERGENCIA; "atrás" sale sin irse de la cabina. Nada se pisa, parado ni acostado.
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

Una persona se pone de frente a 2 o 3 m del dron. Otra con el dedo en EMERGENCIA. Acá el dron **sí se mueve solo**, despacio.

Para que lo mueva tienen que cumplirse todas estas condiciones: altura entre 80 y 250 cm, batería de 30 % o más, que lleguen datos del dron, que el celular analice la imagen con la placa de video y que haga 4 detecciones por segundo o más.

### F1. Seguir persona en vuelo
- **Hacer:** en el piso, tocá **Seguir persona** y después **Despegar** → confirmar.
- **Debería:** al despegar, el seguimiento se detiene con el aviso "Seguimiento detenido para despegar. En el aire, tocá Seguir…". El dron no sigue a nadie todavía.
- **Hacer después:** subí a la altura de la cara (con Subir, unos 120 cm) y recién ahí tocá **Seguir persona** (fila de arriba). La persona camina despacio de costado, 1 m para cada lado, y da un paso hacia adelante y otro hacia atrás.
- **Debería:**
  - "Confirmando: Persona (n/8)" y después "Siguiendo: Persona" (necesita 8 detecciones seguidas de 75 % o más);
  - el dron gira despacio para mirar a la persona (giro hasta 20 de 100), sube o baja un poco y avanza o retrocede despacio (hasta 15) para mantener la distancia (~3 m); **nunca se mueve de costado**;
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
