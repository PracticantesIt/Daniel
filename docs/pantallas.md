# Guía de pantallas

Recorrido por lo que ve cada rol en la aplicación. Los nombres son los de los menús y botones. Los permisos: **ADMIN** y **TECNICO** escriben; **LECTOR** solo consulta (no ve las pestañas marcadas con ✎).

## Menú lateral

| Grupo | Pantalla | Para qué |
|---|---|---|
| Inicio | **Inicio** | Totales del inventario y, para administradores, el panel «Requiere atención». |
| Equipos | **Laptops**, **PCs**, **Teléfonos**, **Otros dispositivos** | Una tabla por tipo, con búsqueda, filtros, ficha, alta y edición. |
| Equipos | **Licencias** | Vigencia, cupos, asignaciones e instalaciones. |
| Gestión | **Activos e histórico** | Resguardos, devoluciones, trazabilidad, bajas de personal, conteo físico y reportes. |
| Gestión | **Configuraciones** | Modelos, marcas, áreas, ubicaciones y precios. |
| Gestión | **Base de conocimiento** | Artículos con búsqueda y editor. |
| Gestión | **Cómo funciona** | Guía del ciclo de vida de un activo. |
| Administración | **Admins** | Cuentas y roles (solo ADMIN). |

## Inicio

- **Totales:** equipos disponibles, asignados y en mantenimiento.
- **Requiere atención** (solo ADMIN): resguardos sin firmar (y con más de 7 días), licencias vencidas y por vencer, responsables sin nómina, equipos de 4 años o más y expedientes de baja de personal abiertos. Cada cifra lleva a la lista correspondiente. Si falta una migración, esa cifra no aparece.

## Equipos (Laptops, PCs, Teléfonos, Otros)

- **Buscar y filtrar:** por código, serial, IMEI, modelo, responsable o nómina; paginación de 20 en 20.
- **Nuevo equipo:** captura tipo, modelo, serial, IMEI (se quitan espacios y guiones al pegarlo), estado y destino. Si el serial, código o IMEI ya existe, actualiza esa unidad en vez de duplicarla.
- **Ficha:** datos, responsables, historial de asignaciones, licencias y etiqueta QR/Zebra para imprimir.
- **Exportar CSV:** descarga la lista filtrada.
- **Dar de baja:** conserva serial, IMEI e historial.

## Licencias

Lista con vigencia y cupos, alta y renovación, y asignación a personas o equipos. Los cupos se respetan aunque dos personas asignen a la vez.

## Activos e histórico

Pestañas arriba de la pantalla:

| Pestaña | Contenido |
|---|---|
| **Registro** | Tres vistas: *Por responsable*, *Inventario* y *Otros activos*. Desde aquí se abre cada activo, se asigna uno disponible, se edita la custodia y se registran devoluciones. |
| **Histórico** | Trazabilidad de movimientos con filtros por persona, serial/IMEI, área, fechas y evidencia. **Exportar CSV** descarga todo el resultado filtrado (hasta 10,000 filas). Debajo, la auditoría del sistema con detalle Antes/Después y su propio CSV completo. |
| **Resguardos firmados** ✎ | PDF firmados cargados o recibidos por enlace; descarga y verificación. |
| **Pendientes** | Contadores de lo que falta (sin firma, sin evidencia, sin custodio) que llevan a la lista. |
| **Bajas de personal** ✎ | Expediente de salida de una persona: equipos que devuelve, evidencia y cierre. |
| **Conteo físico** ✎ | Se crea un conteo, se escanean los QR con la cámara o se captura el código, y se comparan los equipos esperados contra los encontrados. Exporta CSV. |
| **Reportes** | *Compras de equipos*, *Directorio de celulares*, *Responsables sin nómina* y *Valor del parque* (MXN y USD por separado, por área). Todos exportan CSV. |

### Firma de resguardos y actas

En la pestaña **Resguardos firmados**, el botón **Enviar para firma** (o **Ver firmas** si ya hay firmas) abre el diálogo de enlaces: ahí se genera un enlace para copiar o se manda por correo al responsable (requiere el buzón de TI, ver [puesta-en-marcha.md](puesta-en-marcha.md)). La persona abre el enlace, confirma su nómina cuando se le pide y acepta; el sistema guarda el PDF firmado. Los enlaces caducan y se pueden revocar. Los PDF subidos a mano no pueden traer scripts, adjuntos ni cifrado.

## Configuraciones

Pestañas de catálogos: modelos, marcas, áreas y ubicaciones, más precios por modelo. Se pueden desactivar sin perder las referencias. Solo ADMIN elimina una marca sin modelos. Las altas de marca y modelo quedan en la auditoría.

## Base de conocimiento

Lista de artículos por categoría con búsqueda. ADMIN y TECNICO crean, editan, publican y archivan, con vista previa en Markdown. LECTOR ve solo los publicados.

## Admins

Alta y baja de cuentas, rol (`ADMIN`, `TECNICO`, `LECTOR`), cambio de contraseña y **correo** de cada administrador, que es donde llega el resumen diario.

## Pantallas públicas por enlace

- **Confirmar resguardo / firmar acta:** la abre el usuario desde su correo, sin iniciar sesión. Pide nómina si el expediente la exige.
- **Inicio de sesión:** usuario y contraseña; tras cambiar la contraseña se cierran las demás sesiones.

## Rutas útiles

La aplicación usa el hash de la URL: `#activos` (Registro), `#activos?tab=history`, `#activos?tab=pending`, `#activos?tab=signed`, `#activos?tab=departures`, `#activos?tab=count` y `#activos?tab=reports`. Sirve para dejar un acceso directo en el navegador.
