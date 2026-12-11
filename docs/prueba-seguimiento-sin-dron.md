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

## 2. Objeto en la mano

Tocá **Seguir objeto**, dejá elegido **"Objeto en la mano"** y tocá **Seguir este objeto**.

Sirve **cualquier objeto** (un mouse, un control remoto, un termo, una taza, una llave). Al principio la app busca las manos de la persona y mira qué tiene en ellas: la primera vez tarda un poco más (carga el modelo de las manos).

| Qué hacés | Qué tiene que decir |
|---|---|
| Sin nada en la mano | "Quieto: buscando un objeto en la mano" |
| Mostrás un objeto a la altura del pecho, quieto, con el brazo un poco separado del cuerpo | "Quieto: confirmando (n/4)" y después "Siguiendo: Objeto desconocido" |
| Lo seguís mostrando unos segundos | Si la app reconoce bien qué es, cambia el nombre (por ejemplo "Botella en la mano"); si no, queda "Objeto desconocido" (está bien: lo sigue igual) |
| No lo toma solo | Tocalo en la imagen: lo empieza a seguir ese mismo objeto |
| Movés el objeto a un costado despacio | "Giraría a la izquierda / derecha" |
| Lo escondés atrás de la espalda 2 o 3 s y lo volvés a mostrar | "Quieto: objetivo perdido" y después lo retoma solo |
| Te alejás de a un paso (1 m, 2 m, 3 m...) | Anotá hasta qué distancia lo sigue encontrando (el informe dice la distancia aproximada) |
| Lo movés rápido | Puede perderlo (la imagen sale movida); lo tiene que retomar cuando lo dejás quieto |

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
- **Objeto en la mano:** el informe dice cómo lo encontró (solo, con las manos, o tocándolo), el nombre o "Objeto desconocido" con lo que creyó ver el detector y su porcentaje, la distancia aproximada y, si no lo toma, qué vio en cada mano ("mano vacía", "objeto desconocido"...). Con el modo técnico, en el video se ven las zonas de las manos (amarillo), la parte agrandada que analiza (celeste) y el recuadro que sigue (rosa).
- **Copiar informe:** si el celular no deja copiar solo, se abre un cuadro con el texto. Tocá **Seleccionar todo** y copialo a mano, o **Compartir** (por ejemplo, a WhatsApp). La app dice claramente si se copió o no.
- Si alguna frase no coincide con lo que hiciste (por ejemplo, dice "derecha" cuando te moviste a la izquierda de la imagen).
- La luz del lugar (adentro, afuera, contraluz).
