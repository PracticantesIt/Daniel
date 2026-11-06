# Base de conocimiento

La vista principal reproduce la organización de la aplicación anterior: **Áreas**, **Modelos** y **Lugares**, cada una con formulario, tabla y botones **Agregar**, **Actualizar** y **Eliminar**. Seleccionar una fila carga su registro; el botón del nombre permite la misma selección con teclado. Los catálogos proceden de la base existente y se comparten con el inventario y Configuraciones.

Modelo incluye nombre y tipo, además de marca para conservar la relación normalizada. La etiqueta **Computadora** corresponde internamente a `LAPTOP`; **PC**, **Teléfono** y **Otros dispositivos** conservan sus valores actuales. Escribir una marca nueva la crea junto con el modelo. No se convierten ni reclasifican equipos existentes.

Agregar reutiliza una coincidencia existente. Actualizar conserva la versión original seleccionada y detecta cambios concurrentes; los errores conservan la captura. Un modelo con equipos asociados mantiene la restricción de cambio de tipo de la API.

Eliminar requiere confirmación y desactiva la opción mediante la API existente; conserva los equipos, relaciones e histórico. La solicitud usa nombre, marca y versión del registro seleccionado, evitando guardar accidentalmente cambios del borrador durante la eliminación. **Mostrar inactivos** permite seleccionar un registro desactivado y recuperarlo con Actualizar.

Administradores y técnicos pueden administrar estos catálogos; lectores conservan consulta. Los artículos y guías anteriores siguen disponibles en la segunda pestaña, sin modificar su contenido ni sus permisos.

No requiere migración SQL ni datos de ejemplo en producción. Continúa el despliegue en `/public_html/Daniel/inventarioIt/`.
