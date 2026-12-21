# Diseño de la interfaz

Rediseño «Mesa de control». Este documento resume el sistema visual y las piezas que lo implementan.

## Principios

- **La base activa siempre se ve.** Base vieja es ámbar y Base nueva es verde, en el interruptor de la cabecera, en la franja superior y en el chip del inicio de sesión.
- **El ciclo de un equipo es el hilo.** Compra, almacén, asignación, firma, devolución y baja organizan el login, el inicio y la página Cómo funciona.
- **La ayuda está donde se necesita.** Cada sección tiene su guía y existe una página Cómo funciona con el recorrido completo.
- **El movimiento explica.** Las animaciones muestran un cambio de estado; con `prefers-reduced-motion` se desactivan.

## Tokens

Definidos en `client/src/styles/tokens.css` (final del archivo).

| Token | Uso |
| --- | --- |
| `--font-display` | Space Grotesk, títulos |
| `--font-mono` | JetBrains Mono, folios y etiquetas técnicas |
| `--ease-out`, `--dur-fast`, `--dur-base`, `--dur-slow` | Curva y duraciones de movimiento (160 ms, 320 ms, 900 ms) |
| `--deep`, `--amber`, `--teal`, `--coral` | Azul profundo, ámbar, verde y coral de señal |
| `--base-accent`, `--base-tint`, `--base-ink` | Color de la base activa. `main.tsx` fija `data-base` en `<html>` |

Las fuentes se sirven desde `client/src/fonts/` porque la política de seguridad solo permite recursos del propio sitio. Sus licencias están en `client/src/fonts/LICENCIAS.md`.

## Dónde está cada pieza

| Pieza | Archivo |
| --- | --- |
| Hoja de ajustes del rediseño (se carga al final) | `client/src/styles/rediseno.css` |
| Interruptor de base | `client/src/shared/DatabaseSelector.tsx` |
| Pista animada del recorrido (login) | `client/src/shared/LifecycleTrack.tsx` |
| Tablero «Dónde están los equipos» | `client/src/modules/LifecycleBoard.tsx` |
| Cifras que cuentan hacia arriba | `client/src/shared/useCountUp.ts` |
| Página Cómo funciona | `client/src/modules/help/HelpPage.tsx` y `help.css` |

El tablero del inicio usa solo los totales reales del resumen (disponibles, asignados y en mantenimiento). No muestra conteos de etapas que el sistema no calcula.

## Fases

1. Fuentes locales y tokens.
2. Interruptor de base.
3. Inicio de sesión.
4. Inicio con el tablero de ciclo de vida.
5. Página Cómo funciona.
6. Navegación, tablas y estados.
