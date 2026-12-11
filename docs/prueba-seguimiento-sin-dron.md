# Probar el seguimiento sin el dron (con la cámara del celular)

La pantalla **Probar seguimiento** usa el mismo código que la cabina: el mismo detector, la misma forma de elegir a quién seguir y el mismo cálculo de cómo se movería el dron (con los mismos límites y el mismo freno si el celular va lento). La diferencia es que **nunca manda nada al dron**: solo muestra lo que haría si estuviera en el aire.

La cámara del celular no es la del Tello: las distancias (1,7 m con la cara, 2 m con el cuerpo, 1,5 m con un objeto) son aproximadas.

## Antes de empezar

1. Abrí la app del dron. Fijate abajo de la pantalla de inicio qué versión dice (por ejemplo, "Versión: seguir-objeto-nanotrack · ...").
2. En el inicio tocá **Probar seguimiento con la cámara** (o abrí el menú y entrá a **Probar seguimiento**). No hace falta el modo técnico.
3. Elegí la cámara:
   - **Cámara trasera:** el celular "es el dron" y otra persona se para enfrente.
   - **Cámara delantera:** podés probar solo, mirando la pantalla. Ojo: izquierda y derecha son las de la cámara (las del dron), no las tuyas. Si das un paso hacia tu derecha, el dron gira a **su** izquierda.
4. Apoyá el celular quieto, parado, a la altura del pecho (por ejemplo, contra unos libros en una mesa). No lo tengas en la mano: el dron en el aire también está quieto hasta que se mueve.
5. Mirá el bloque **"Qué haría el dron"**, abajo del video: una frase grande (por ejemplo, "Giraría a la izquierda") y tres barras (giro, altura, avance).

Los primeros 3 segundos dice "Quieto: analizando": está preparando el análisis. Es normal.

## 1. Seguir persona

Tocá **Seguir persona** y parate a unos 3 m, de frente.

| Qué hacés | Qué tiene que decir |
|---|---|
| Te quedás quieto de frente | "Siguiendo: Persona" enseguida (con 85 % o más alcanza una vez; si no, "Quieto: confirmando (n/3)") |
| Caminás despacio hacia un costado | "Giraría a la izquierda" o "Giraría a la derecha" (hacia donde estás en la imagen) |
| Te alejás (4 o 5 m) | "Avanzaría (está lejos)" y la barra de avance hacia adelante |
| Te acercás mucho (menos de 1 m) | "Quieto: está cerca" o "Quieto: está muy cerca". **Nunca** "atrás" |
| Te tapás la cara | Sigue el cuerpo (en la tarjeta: "No ve la cara: sigue el cuerpo") |
| Salís de cuadro un momento (1 s) | "Quieto: no lo vio recién" (frena, pero no te suelta) y sigue apenas te ve |
| Salís de cuadro más de 2 s | "Quieto: objetivo perdido" |
| Volvés a entrar, por donde sea y cuando sea | Te retoma solo: "Quieto: retomando (1/2)" y "Siguiendo: Persona" (en la tarjeta: "Retomó solo") |

Si hay varias personas, los primeros 5 s después de perderte solo retoma a alguien cerca de donde estabas; después, a la más parecida (lugar y tamaño).

Moverse **despacio**: con un celular lento, un salto rápido de un lado al otro lo pierde.

## 2. Mostrar un objeto

Sirve con cualquier objeto (un termo, una caja, una pelota): no hace falta que el detector lo conozca. La app lo aprende al mostrárselo en un cuadro del video y después lo sigue por cómo se ve. Este modo no usa el detector de personas: va mucho más rápido.

1. Tocá **Seguir objeto**, dejá elegido **"Mostrar un objeto"** (es la primera opción) y tocá **Seguir este objeto**.
2. En el video aparece un **cuadro** en el centro con "Poné el objeto adentro del cuadro". Con **+** y **−** (en la tarjeta de estado, abajo del video) lo agrandás o lo achicás: que el objeto llene casi todo el cuadro, sin que sobre mucho fondo.
3. Entrá el objeto al cuadro y **dejalo quieto**: cuenta 3, 2, 1. Si lo movés, la cuenta vuelve a empezar. Al llegar a 0 lo aprende ("Aprendiendo el objeto") y en un segundo dice "Siguiendo: Objeto".
4. Ese tamaño es "a 1,5 m": si después se ve más chico, el dron avanzaría.

Hay que **entrar** el objeto al cuadro: si ya estaba adentro antes de tocar Seguir, no lo toma (así no aprende el fondo). Sacalo y volvé a ponerlo.

| Qué hacés | Qué tiene que decir |
|---|---|
| Nada en el cuadro | "Quieto: mostrá el objeto en el cuadro" |
| Entrás el objeto y lo dejás quieto | "(aprende en 3)", "(aprende en 2)", "(aprende en 1)" y después "Siguiendo: Objeto" |
| Lo movés despacio hacia un costado | "Giraría a la izquierda" o "Giraría a la derecha" |
| Lo alejás de la cámara | "Avanzaría (está lejos)" |
| Lo acercás | "Quieto: está cerca". **Nunca** "atrás" |
| Lo tapás un momento (1 s) | "Quieto: no lo vio bien recién" (frena sin soltarlo) y sigue apenas lo ve |
| Lo tapás más de 2 s | "Objeto perdido: volvé a mostrarlo en el cuadro" y vuelve el cuadro |
| Lo volvés a mostrar cerca de donde estaba | Lo retoma solo (sin la cuenta) |
| Mostrás **otro** objeto en el cuadro | No lo retoma: cuenta 3, 2, 1 y aprende el nuevo |

Con objetos muy parecidos (el mismo color y la misma forma) puede confundirlos.

## 3. Mis objetos

1. Entrá a **Mis objetos** (desde "Agregar objeto propio") y agregá uno con 3 a 15 fotos (de distintos lados y con buena luz). Por ejemplo, una taza.
2. Volvé a **Seguimiento**, tocá **Seguir objeto** y elegilo en la lista, debajo de "Mis objetos".
3. Dejalo apoyado en una mesa, **fuera de la mano**, a 1 o 2 m del celular.
4. Tiene que confirmarlo y seguirlo. Movelo despacio por la mesa: tiene que girar hacia él.
5. Si dice "Quieto: no encuentro «taza»", probá con más fotos o más luz.

## Qué anotar

Al terminar cada prueba (antes de cambiar de cámara o de salir), tocá **Copiar informe** y pegalo en el chat. Trae todo esto, pero anotá también lo que viste:

- **Análisis por segundo** (abajo de las barras). Con menos de 3, el dron se quedaría quieto ("Quieto: analizando").
- **Tiempos** de cada parte del análisis: se ven con el modo técnico (tocá 5 veces seguidas el título de arriba) y siempre van en el informe.
- **Si confirma** y **cuánto tarda** (el informe dice "la primera a los N s" y "tardó").
- **Si se pierde seguido** sin que salgas de cuadro y **si te retoma solo** (el informe dice cuántas veces y cuánto tardó).
- **Mostrar un objeto:** cuadros por segundo, puntaje de NanoTrack (el seguidor), parecido con la huella, cuántas veces lo perdió, lo retomó solo o lo volvió a aprender y el tamaño del cuadro. Con el modo técnico, en el video se ve el porcentaje y la zona donde lo busca (recuadro punteado).
- Si alguna frase no coincide con lo que hiciste (por ejemplo, dice "derecha" cuando te moviste a la izquierda de la imagen).
- La luz del lugar (adentro, afuera, contraluz).
