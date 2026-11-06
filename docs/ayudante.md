# Clippy: ayudante flotante

El ayudante está disponible después de iniciar sesión. La mascota abre una guía de tres pasos que cambia con la sección activa. El enlace **Cómo usar esta sección** abre el mismo panel.

El control **Mover** permite arrastrarlo; con el foco en ese control, las flechas lo desplazan y **Inicio/Home** lo devuelve a la esquina. Sus límites se recalculan al cambiar el tamaño de la ventana. **Minimizar** cierra el panel; **Pausar animación** mantiene quieto al personaje. También se respeta la preferencia de movimiento reducido del sistema.

Solo se guardan localmente la posición y la preferencia de animación. La ayuda funciona con instrucciones de la propia aplicación; no utiliza un chat de IA, llamadas externas, nuevas credenciales ni SQL.

## Sprite

- Archivo utilizado: `client/public/clippy-pixel.png`.
- Generación: herramienta integrada `image_gen`, con transparencia real; animación de la interfaz mediante CSS.
- No se modifica el logo corporativo ni las plantillas de resguardo.

### Prompt de generación

```text
Use case: stylized-concept. Asset type: transparent pixel-art mascot sprite for a floating web assistant. Primary request: Clippy, the recognizable friendly silver paperclip office assistant with two large expressive white eyes, black pupils and curved dark eyebrows. One single complete character, no paper sheet, no extra objects, no text. Crisp charming 1990s 16-bit pixel art, a deliberately visible square pixel grid and stepped outlines, flat shading with a restrained palette of silver, white, charcoal outlines and subtle corporate blue highlights. Upright curled paperclip silhouette, slightly tilted friendly attentive pose, both eyes looking toward the viewer, happy helpful expression. Full character centered, fills about 85 percent of a square canvas, isolated with real transparent alpha background and generous even clear padding around every edge. Sprite should remain recognizable at 80 pixels tall. No gradients, no smooth vector curves, no photorealistic 3D, no checkerboard backdrop, no shadow outside the character, no watermark, no lettering.
```
