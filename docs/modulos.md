# Módulos del inventario

La aplicación utiliza React con TypeScript estricto y una API PHP compatible con 8.1, sobre el esquema MariaDB existente. Continúa publicándose desde `main` por FTPS en `/public_html/Daniel/inventarioIt/`.

## Equipos

Laptops, PCs, Teléfonos y Otros tienen secciones independientes con la misma tabla, búsqueda, filtros, paginación, ficha, edición, exportación CSV e impresión de ficha. Todas utilizan la tabla normalizada `equipos` y el mismo servicio de operaciones.

Las altas buscan coincidencias por código de inventario, serial o cualquier IMEI. Una coincidencia actualiza la unidad existente; una combinación que apunta a unidades diferentes devuelve un conflicto y revierte la operación. Se admite dual SIM. Las restricciones UNIQUE y un bloqueo transaccional breve sobre los tipos de equipo impiden duplicados incluso entre dos procesos concurrentes. El serial se normaliza a mayúsculas, el IMEI permanece como texto de 15 dígitos y los IDs BIGINT se transportan como cadenas decimales validadas.

En un alta que coincide con un equipo existente, los campos opcionales vacíos conservan los datos anteriores, incluidos los IMEI de otras ranuras. Un destino nuevo cierra la asignación anterior y abre la nueva. En una edición explícita, quitar el destino devuelve el equipo a custodia sin asignación vigente. El responsable pertenece al inventario, no es una cuenta de acceso.

Las líneas pueden transferirse entre aparatos: se cierra el vínculo anterior, se registra el nuevo y se auditan ambas unidades. Otros dispositivos puede vincularse como accesorio de una laptop o PC; su asignación es independiente. No se admiten ciclos ni accesorios de sí mismos.

**Dar de baja** conserva la unidad, el serial, los IMEI y el histórico. Cierra sus asignaciones, líneas y vínculos. Los accesorios de un equipo dado de baja permanecen vigentes y conservan su propia custodia. Es posible reactivar la misma unidad mediante edición o un alta que coincida con su identidad.

Las ediciones requieren la versión actual y devuelven 409 si otro usuario cambió el registro. Todos los cambios y su auditoría se guardan en la misma transacción; un error de auditoría revierte también las asignaciones, los responsables y los vínculos creados.

## Histórico

Consulta por texto, módulo, equipo y fechas, con detalle Antes/Después y exportación CSV de todo el resultado filtrado (hasta 10,000 eventos). Buscar a una persona solo trae los eventos de los equipos durante el periodo en que los tuvo. Es un registro de auditoría: no permite edición ni eliminación. Los administradores pueden consultar también eventos de cuentas y acceso. Los demás roles ven solamente las entidades del inventario, catálogos, conocimiento y bitácora anterior.

Los eventos importados del programa anterior muestran su fecha original sin inventar una zona horaria. La fecha de incorporación permanece disponible en el detalle. Se ocultan campos de contraseña, credenciales, tokens y secretos; los identificadores grandes se conservan como texto.

## Configuraciones

Permite agregar y editar modelos, marcas, áreas y ubicaciones. Las marcas y los modelos admiten nombres libres. Modelos, áreas y ubicaciones pueden desactivarse conservando las referencias existentes. Solo un administrador puede eliminar una marca que no tenga modelos. Las ediciones de catálogos también detectan cambios concurrentes mediante una versión de sus valores.

El tipo de un modelo usado por equipos no se cambia en bloque: se crea otro modelo para el tipo correcto. Desde el formulario de un equipo se puede añadir un modelo del mismo tipo sin abandonar el registro.

## Base de conocimiento

Artículos con categorías, búsqueda, estado, editor Markdown y vista previa. Administradores y técnicos pueden crear, editar, publicar y archivar; los lectores consultan solo artículos publicados. Archivar conserva el contenido y la auditoría; un editor puede publicarlo de nuevo. Se admiten hasta 20,000 caracteres por artículo.

El contenido se representa con `react-markdown` y `remark-gfm`, sin HTML crudo ni imágenes remotas. Los enlaces permitidos son HTTP/HTTPS y se abren con protección `noopener noreferrer`. Las pruebas de renderizado verifican tablas y enlaces y el rechazo de HTML, JavaScript e imágenes de rastreo.

## Permisos y validación

- ADMIN: inventario, catálogos, conocimiento, lectura de todos los eventos y módulo independiente de administradores.
- TECNICO: operaciones de inventario, catálogos y conocimiento; no administra cuentas ni elimina marcas.
- LECTOR: consultas de inventario, catálogos, artículos publicados y auditoría de sus módulos.

La API valida sesión, origen, CSRF, permisos y campos permitidos. Revalida al actor dentro de las transacciones de escritura. Las consultas usan parámetros y los nombres de tablas editables provienen de una lista fija. El CSV neutraliza fórmulas y conserva ceros iniciales e identificadores largos.

Pruebas: compilación TypeScript, sintaxis PHP, autenticación y permisos, integración con MariaDB, concurrencia de upsert en dos procesos, reasignaciones, bajas, líneas, accesorios, conflictos de versión, rollback, visibilidad de borradores, Markdown seguro y exportación CSV. Las pruebas de base usan únicamente la base efímera `inventario_test`.

No se requiere una nueva migración de estructura. La carga de equipos y el histórico anterior se mantienen como importaciones independientes: no se ejecutan automáticamente al desplegar código.
