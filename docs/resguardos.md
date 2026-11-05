# Hojas de resguardo y precios

En **Teléfonos**, la acción **Hoja de resguardo** descarga un Word basado en la plantilla proporcionada. Solo son variables la fecha, el precio y la descripción del modelo. El precio se actualiza tanto en el párrafo de responsabilidad como en Observaciones. Los demás textos y datos personales del documento original se conservan; el formulario lo indica antes de generar la copia.

En **Configuraciones → Precios** se pueden agregar varios precios por modelo, editarlos y desactivarlos. El formulario del resguardo permite seleccionar un precio activo o capturar uno manual, con la opción de guardarlo para futuros documentos. Los importes usan pesos mexicanos y dos decimales; el servidor opera con cadenas decimales y centavos enteros.

Cada documento generado se conserva como una instantánea inmutable en `resguardos`, con sus importes y hashes de integridad. Editar después el catálogo no altera documentos anteriores. La ficha muestra las últimas 30 copias para volver a descargarlas. Administradores y técnicos pueden generarlas y descargarlas; lectores solo consultan el catálogo de precios. La generación y los cambios del catálogo quedan auditados.

La tabla de los cuatro inventarios comparte las columnas Id, Usuario, Área, Lugar, Nombre del equipo, No. de serie, Modelo, Marca, Equipos, Observaciones y Estado, con acciones al final. Teléfonos añade IMEI y Número. El CSV mantiene ese mismo orden y conserva los valores completos.

La columna Id muestra el identificador numérico real de la base de datos; los códigos anteriores se conservan como referencias independientes. Pulsar cualquier celda de datos abre el editor del equipo para administradores y técnicos, con los campos precargados y las acciones Actualizar equipo y Eliminar equipo. Los lectores abren la ficha de consulta. El botón del Id permite el mismo acceso con teclado y los botones de acciones mantienen su función independiente. La eliminación solicita confirmación y realiza una baja que conserva el histórico. Al cancelar esa confirmación, el formulario mantiene los cambios todavía no guardados.

## Instalación

1. Aplicar una sola vez `database/migrations/003_resguardos_precios.sql`, después de las migraciones 001 y 002. Es aditiva y conserva el inventario existente.
2. El servidor requiere PHP 8.1 o posterior con `pdo_mysql` y `zip`. No requiere Microsoft Word ni LibreOffice.
3. Colocar el Word autorizado en `api/private/templates/resguardo-celular.docx`. Este archivo contiene datos personales, está excluido de Git y se conserva en la carpeta privada del servidor entre despliegues.
4. El manifiesto versionado `resguardo-celular.json` valida el archivo fuente y limita las sustituciones a sus nodos de texto. Una plantilla distinta requiere revisar y actualizar ese manifiesto y volver a verificar su composición visual.

El archivo fuente y sus otros miembros OOXML se conservan. Los espacios que posicionan la fecha se adaptan al ancho del mes para que la fecha completa permanezca en la línea original. No se modifican fuentes, márgenes, logo, tablas, condiciones, destinatario, IMEI, línea ni firmas.

Las pruebas de CI utilizan un documento sintético sin datos personales: verifican integridad, campos editables, escape XML, permisos, decimales, concurrencia, instantáneas y rollback transaccional. La revisión de composición de la plantilla real se realiza localmente con Word en modo de solo lectura, exportación PDF e inspección de las páginas.
