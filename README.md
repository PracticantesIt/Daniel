# GRAMMER · Inventario IT

Aplicación web interna para llevar el inventario de equipos y licencias de TI: altas y bajas, asignaciones a responsables, movimientos, resguardos y actas de devolución con firma por enlace, etiquetas QR/Zebra, histórico de auditoría y base de conocimiento.

**Stack:** React 19 + TypeScript (Vite), API en PHP 8.1 y MariaDB, publicada por FTPS en Hostinger. Se publica en `/Daniel/inventarioIt/`.

## Módulos

- **Equipos:** laptops, PCs, teléfonos y otros dispositivos, con búsqueda, filtros, exportación CSV, etiquetas e impresión Zebra.
- **Activos y licencias:** asignaciones, devoluciones por responsable, resguardos y actas firmadas, ciclo de licencias y control de cupos.
- **Control operativo:** conteo físico con QR, bajas de personal, valor del parque por área y tablero «Requiere atención» con resumen diario por correo.
- **Configuraciones:** modelos, marcas, áreas, ubicaciones y precios.
- **Histórico:** auditoría de solo lectura con detalle Antes/Después.
- **Base de conocimiento:** artículos en Markdown.
- **Admins:** cuentas de acceso con roles `ADMIN`, `TECNICO` y `LECTOR`.
- **Base:** la interfaz trabaja solo con la *Base nueva*; la Base vieja se retiró de la aplicación (ver `docs/bases-inventario.md`).

## Empezar

```powershell
npm ci
node scripts/setup-env.js
npm run dev        # React en http://localhost:5173/Daniel/inventarioIt/ y API PHP en :3001
npm test           # tipos, sintaxis PHP y pruebas
npm run build
```

Requisitos: Node.js 22.13+ y PHP 8.3+ con PDO MySQL y Argon2id. Detalles en [docs/desarrollo.md](docs/desarrollo.md).

## Publicación

Cada push a `main` ejecuta pruebas con una MariaDB temporal, compila React y sube el resultado al hosting. Si las pruebas o la compilación fallan, no se publica. Ver [docs/despliegue.md](docs/despliegue.md).

## Estructura

```text
client/      React: App.tsx, modules/<dominio>/ y shared/
api/         Entrada HTTP (index.php) y lógica PHP en private/src/
database/    migrations/ (esquema numerado) y seeds/
scripts/     compilación, despliegue FTPS, desarrollo y mantenimiento
tests/       pruebas PHP y Node
docs/        documentación (índice en docs/README.md)
```

## Documentación

- [Índice de documentación](docs/README.md)
- [Arquitectura y convenciones](docs/arquitectura.md)
- [Seguridad](docs/seguridad.md)
- [Bases de Inventario IT](docs/bases-inventario.md)
- [Puesta en marcha y operación](docs/puesta-en-marcha.md)

Los mensajes de commit se redactan en español.
