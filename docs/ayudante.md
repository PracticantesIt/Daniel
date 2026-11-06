# GRAMMER: ayudante flotante

El ayudante está disponible después de iniciar sesión. La mascota abre una guía de tres pasos que cambia con la sección activa. El enlace **Cómo usar esta sección** abre el mismo panel.

El control **Mover** permite arrastrarlo; con el foco en ese control, las flechas lo desplazan y **Inicio/Home** lo devuelve a la esquina. Sus límites se recalculan al cambiar el tamaño de la ventana. **Minimizar** cierra el panel; **Pausar animación** mantiene quieto al personaje. También se respeta la preferencia de movimiento reducido del sistema.

Solo se guardan localmente la posición y la preferencia de animación. La ayuda funciona con instrucciones de la propia aplicación; no utiliza un chat de IA, llamadas externas, nuevas credenciales ni SQL.

## Easter egg: GRAMMER Arcade

Pulsa **Mover siete veces en cuatro segundos** para abrir el menú de juegos. Arrastrar al ayudante o desplazarlo con las flechas reinicia la secuencia; no se abre sobre un formulario activo. También admite las pulsaciones de Enter o Espacio sobre Mover. Elige **Snake** o **Pac-GRAMMER**; cada juego carga su código al seleccionarlo.

La partida empieza con **Iniciar juego**. Se controla con flechas, WASD o los botones de dirección, y cada alimento suma diez puntos. Hay pausa, reinicio y cierre con Escape. Al cambiar de ventana se pausa y espera a que pulses Continuar. El juego carga su código al descubrirlo, conserva sus datos solo en memoria y no envía solicitudes a la base.

En **Pac-GRAMMER**, la mascota del logo recorre un laberinto y recoge puntos evitando a los fantasmas. Cuenta con tres vidas y superpuntos que permiten atraparlos temporalmente. Al perder una vida espera a que pulses Continuar. El botón de flecha en el encabezado regresa al menú y cierra la partida; Cerrar o Escape sale del arcade.

## Sprite

- Archivo utilizado: `client/public/grammer-helper-pixel.png`.
- Diseño: símbolo circular de GRAMMER con ojos en pixel art, basado en el logo original.
- Generación: herramienta integrada `image_gen`, con transparencia real; animación de la interfaz mediante CSS.
- No se modifica el logo corporativo ni las plantillas de resguardo.

### Prompt de generación

```text
Use case: style-transfer. Asset type: transparent pixel-art mascot sprite for the GRAMMER inventory web assistant. Input image 1 is the source logo and identity reference. Transform ONLY its circular blue symbol into a charming 16-bit pixel-art character with two large expressive white eyes and dark pupils. Preserve the highly recognizable circular silhouette, the exact royal corporate blue of the reference, and the symmetrical branching/trunk negative-space pattern inside the emblem. Add just the friendly eyes in the upper part without obscuring most of that branching design. The emblem itself is the entire mascot: no arms, legs, extra body, surrounding objects, badge, frame, or paperclip. Use only the round symbol; omit the GRAMMER wordmark so the sprite reads clearly at 80 pixels tall. Crisp stepped square pixel contours, deliberate visible pixel grid, restrained blue/white/charcoal palette, flat pixel shading, not 3D. Front-facing, centered square composition, symbol fills about 85 percent of the canvas with even transparent padding. Genuinely transparent alpha background, including the symbol's negative-space cuts. No opaque rectangular backdrop, no checkerboard, no drop shadow, no watermark, no text.
```
