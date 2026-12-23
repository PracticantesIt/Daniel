> **Actualización:** la aplicación ya no ofrece la Base vieja. El selector se retiró y la interfaz trabaja siempre con la Base nueva (`/api/nueva`, folios `2-`). Los datos de la Base vieja no se borraron: siguen en MariaDB y se eliminan desde Hostinger cuando se decida. Lo que sigue describe el esquema histórico.

# Bases de Inventario IT

El interruptor **Base vieja / Base nueva** de la cabecera determina qué base usa la pestaña. La base activa también se distingue por color: ámbar para Base vieja y verde para Base nueva, en el interruptor, en la franja superior de la cabecera y en el prefijo de los folios. La aplicación abre una sesión propia para cada base. Al alternar entre dos sesiones activas, la aplicación carga la vista de la base elegida. La Base vieja usa el acceso que ya existía.

- Los equipos de **Base vieja** tienen folios como `1-42`. Los de **Base nueva** tienen folios como `2-42`. El prefijo distingue los equipos cuando coinciden sus IDs internos. Busca el folio completo en la categoría del equipo.
- La nómina es obligatoria al registrar a un responsable o asignarle un equipo. El sistema reutiliza la nómina guardada y conserva los ceros iniciales. Los registros anteriores admiten capturar la nómina al editar el equipo. Usa el número para buscar en inventario, activos, histórico, resguardos o licencias.
- El acta de devolución toma el área de la primera asignación registrada de esa persona y deja editable el nombre de quien recibe.
- **Resguardos firmados** reúne las hojas generadas, los resguardos con un PDF firmado y las actas de devolución firmadas. Genera desde el equipo y luego usa **Subir PDF firmado** en la misma fila. Un resguardo compartido conserva a todos sus firmantes en el mismo registro. Los archivos se comprueban con SHA-256.
- La impresión Zebra queda registrada en el historial del equipo. El registro conserva la referencia del equipo y el formato de etiqueta. Los datos opcionales de desbloqueo se usan únicamente al generar el QR.

## Activar Base nueva en Hostinger

1. Crea una base MySQL y su usuario en las bases de datos del sitio actual. Usa el sufijo `inventarioIt_n` y conserva el nombre completo que genera Hostinger.
2. Genera el esquema desde este repositorio con `node scripts/esquema-base-nueva.mjs u909553968_inventarioIt_n Instalar_Base_Nueva.sql`. Abre la Base nueva en phpMyAdmin e importa el archivo. El script comprueba el nombre y que no haya tablas. Los roles, estados y tipos de equipo habilitan la aplicación. Las tablas de usuarios, equipos, responsables, modelos, licencias, documentos e historial inician vacías.
3. En los secretos de GitHub Actions configura `NEW_DB_HOST`, `NEW_DB_NAME`, `NEW_DB_USER` y `NEW_DB_PASS`. Usa el host que corresponda a la conexión local de PHP. Agrega `NEW_ADMIN_PASSWORD` para la cuenta inicial y ejecuta **Deploy to Hostinger FTP** en `main`.
4. Entra a **Base nueva** con `admin` y esa contraseña. La cuenta se crea en ese primer acceso si la tabla de usuarios sigue vacía. Desde **Admins**, puedes crear los accesos de Base nueva. La contraseña inicial solo se almacena como hash en el servidor. Puedes retirar el secreto inicial de GitHub después de confirmar el acceso.

La actualización de Base vieja solo requiere `018_identidad_resguardos.sql`. El SQL de instalación completa se usa en Base nueva.

## Limpiar los datos de prueba de la Base nueva

Para empezar a operar con datos reales, `database/mantenimiento/limpiar_datos_prueba.sql` deja la
Base nueva sin equipos, responsables, resguardos, firmas, devoluciones, salidas, licencias, líneas,
conteos ni auditoría. Conserva usuarios, roles y catálogos (áreas, ubicaciones, marcas, modelos,
precios). Los folios vuelven a empezar en `2-1`.

1. Exporta la base desde phpMyAdmin como respaldo (la limpieza no se puede deshacer).
2. Importa el archivo en la Base nueva, que debe tener las migraciones 001-024.
3. La última consulta debe devolver `0, 0, 0, 1`. El `1` es el evento que registra la limpieza.
4. Borra los PDF de `api/private/documentos-firmados-nueva/` con el Administrador de archivos.

No es una migración y no debe agregarse a `database/migrations`.
