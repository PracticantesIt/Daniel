# Diseño de la interfaz

Interfaz basada en el sistema de diseño GRAMMER. Este documento resume el sistema visual y las piezas que lo implementan.

## Principios

- **La base activa siempre se ve.** Base vieja es ámbar y Base nueva es verde, en el interruptor de la cabecera, en la franja superior y en el chip del inicio de sesión.
- **El ciclo de un equipo es el hilo.** Compra, almacén, asignación, firma, devolución y baja organizan el login, el inicio y la página Cómo funciona.
- **La ayuda está donde se necesita.** Cada sección tiene su guía y existe una página Cómo funciona con el recorrido completo.
- **El movimiento explica.** Las animaciones muestran un cambio de estado; con `prefers-reduced-motion` se desactivan.

## Tokens

Definidos en `client/src/styles/tokens.css`.

| Token | Uso |
| --- | --- |
| `--blue` `#00558c`, `--deep` `#083e68` | Color de marca y azul profundo del encabezado de acceso |
| `--hero-gradient` | Degradado de 125° de `#073b64` a `#00558c` |
| `--ok-*`, `--warn-*`, `--err-*`, `--neutral-fg` | Pares de texto y fondo de los estados. Siempre llevan una palabra |
| `--font-display`, `--font-body` | Poppins (títulos, 600) y DM Sans (texto, botones y folios) |
| `--radius-sm/md/lg/xl/pill` | 8, 10, 14, 16 y 99 px |
| `--control-height`, `--control-height-sm` | 46 y 38 px. El borde de los controles es de 1.5 px (`--control-bw`, `--control-line`) |
| `--ease-out`, `--dur-fast/base/enter` | `cubic-bezier(.2,.8,.2,1)` con 120, 180 y 240 ms |
| `--base-accent`, `--base-tint`, `--base-ink` | Color de la base activa: ámbar oscuro `#785215` para Base vieja y verde `#216644` para Base nueva. `main.tsx` fija `data-base` en `<html>` |

El foco es un anillo sólido de 2 px con separación de 2 px. Con `prefers-reduced-motion` las entradas se reducen a un desvanecimiento de 120 ms.

Las fuentes se sirven desde `client/src/fonts/` porque la política de seguridad solo permite recursos del propio sitio. Sus licencias están en `client/src/fonts/LICENCIAS.md`.

## Dónde está cada pieza

| Pieza | Archivo |
| --- | --- |
| Hoja de ajustes del rediseño | `client/src/styles/rediseno.css` |
| Botones, campos, tablas, píldoras, mensajes, pestañas y diálogos (única definición) | `client/src/styles/sistema.css` |
| Cabecera, menú, guía, barra de herramientas y tabla de equipos, con sus menús de columnas y de acciones de fila (única hoja que las define) | `client/src/styles/espacio.css` |
| Inicio: cabecera con degradado, tarjetas de resumen que la solapan, mosaico de dispositivos y accesos de gestión (única hoja que los define) | `client/src/styles/inicio.css` |
| Interruptor de base | `client/src/shared/DatabaseSelector.tsx` |
| Pista animada del recorrido (login) | `client/src/shared/LifecycleTrack.tsx` |
| Tablero «Dónde están los equipos» | `client/src/modules/LifecycleBoard.tsx` |
| Cifras que cuentan hacia arriba | `client/src/shared/useCountUp.ts` |
| Página Cómo funciona | `client/src/modules/help/HelpPage.tsx` y `help.css` |

El tablero del inicio usa solo los totales reales del resumen (disponibles, asignados y en mantenimiento). No muestra conteos de etapas que el sistema no calcula. Cada equipo cuenta en una sola etapa: un equipo en mantenimiento que conserva a su responsable cuenta como mantenimiento, y el resumen (`/dashboard`) incluye `assignedReview` para descontarlo de Asignados. Los equipos de baja, dañados o extraviados no están en ninguna etapa y el tablero los menciona aparte. El reparto está en `client/src/modules/lifecycleStages.ts`.

## Fases

1. Fuentes locales y tokens.
2. Interruptor de base.
3. Inicio de sesión.
4. Inicio con el tablero de ciclo de vida.
5. Página Cómo funciona.
6. Navegación, tablas y estados.
7. Rediseño v2: menú lateral oscuro con punto ámbar en la sección activa, fondo `#eef3f8`, tarjetas de 20 a 24 px sin borde con sombra suave, títulos de 36 px, tarjetas de resumen que solapan la cabecera del inicio y entradas escalonadas.
