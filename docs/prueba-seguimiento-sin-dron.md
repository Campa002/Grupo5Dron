# Probar el seguimiento sin el dron (con la cámara del celular)

La pantalla **Probar seguimiento** usa el mismo código que la cabina: el mismo detector, la misma forma de elegir a quién seguir y el mismo cálculo de cómo se movería el dron (con los mismos límites y el mismo freno si el celular va lento). La diferencia es que **nunca manda nada al dron**: solo muestra lo que haría si estuviera en el aire.

La cámara del celular no es la del Tello: las distancias (1,7 m con la cara, 2 m con el cuerpo, 1,5 m con un objeto) son aproximadas.

## Antes de empezar

1. Abrí la app del dron. Fijate abajo de la pantalla de inicio qué versión dice (por ejemplo, "Versión: prueba-seguimiento-sin-dron · ...").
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
| Te quedás quieto de frente | Primero "Quieto: confirmando (1/8)" hasta 8/8, después "Siguiendo: Persona" |
| Caminás despacio hacia un costado | "Giraría a la izquierda" o "Giraría a la derecha" (hacia donde estás en la imagen) |
| Te alejás (4 o 5 m) | "Avanzaría (está lejos)" y la barra de avance hacia adelante |
| Te acercás mucho (menos de 1 m) | "Quieto: está cerca" o "Quieto: está muy cerca". **Nunca** "atrás" |
| Te tapás la cara | Sigue el cuerpo (en la tarjeta: "No ve la cara: sigue el cuerpo") |
| Salís de cuadro | "Quieto: objetivo perdido" |
| Volvés al mismo lugar enseguida (menos de 5 s) | Vuelve a confirmar y a seguir |

Si se pierde y volvés después de 5 s o por otro lado, tocá **Seguir persona** otra vez (es lo mismo que en la cabina).

Moverse **despacio**: con un celular lento, un salto rápido de un lado al otro lo pierde.

## 2. Objeto en la mano

Tocá **Seguir objeto**, dejá elegido **"Objeto en la mano"** y tocá **Seguir este objeto**.

| Qué hacés | Qué tiene que decir |
|---|---|
| Sin nada en la mano | "Quieto: buscando un objeto en la mano" |
| Mostrás una botella o un celular a la altura de las manos | "Quieto: confirmando (n/8)" y después "Siguiendo: Botella en la mano" (o el objeto que sea) |
| Levantás el objeto por arriba de la cabeza | Lo sigue igual (gira o sube) |
| Movés el objeto a un costado despacio | "Giraría a la izquierda / derecha" |
| Dejás el objeto en una mesa y te vas | Sigue el objeto (lo recuerda por cómo se ve) |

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
- **Si confirma** (llega a 8/8) y **cuánto tarda** (el informe dice "la primera a los N s").
- **Si se pierde seguido** sin que salgas de cuadro (el informe dice cuántas veces).
- Si alguna frase no coincide con lo que hiciste (por ejemplo, dice "derecha" cuando te moviste a la izquierda de la imagen).
- La luz del lugar (adentro, afuera, contraluz).
