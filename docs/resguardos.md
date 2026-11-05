# Hojas de resguardo y precios

En **Teléfonos**, la acción **Generar PDF** abre la hoja de resguardo y permite descargarla en PDF o Word. Solo son variables la fecha, el precio y la descripción del modelo. El precio se actualiza tanto en el párrafo de responsabilidad como en Observaciones. Los demás textos y datos personales del documento original se conservan; el formulario lo indica antes de generar la copia.

Los formularios incluyen **Guardar y PDF** y **Actualizar y PDF**: primero se guarda el equipo y después se prepara el documento con sus datos vigentes. También hay un botón junto a las acciones de cada fila y en el aviso posterior al guardado. Laptops, PCs y otros dispositivos generan una ficha de inventario con el logo y los colores azul y blanco. Las observaciones extensas continúan en páginas adicionales.

**Responsable** permite escribir un nombre directamente y muestra sugerencias del catálogo. Si existe una coincidencia única, se conserva la persona registrada. Para nombres repetidos, las sugerencias incluyen el Id que permite elegir a la persona correcta. Los nombres nuevos se registran al guardar la asignación; no es necesario seleccionar antes una opción de alta.

En **Configuraciones → Precios** se pueden agregar varios precios por modelo, editarlos y desactivarlos. El formulario del resguardo permite seleccionar un precio activo o capturar uno manual, con la opción de guardarlo para futuros documentos. Los importes usan pesos mexicanos y dos decimales; el servidor opera con cadenas decimales y centavos enteros.

Cada documento generado se conserva como una instantánea inmutable en `resguardos`, con sus importes y hashes de integridad. Editar después el catálogo no altera documentos anteriores. La ficha muestra las últimas 30 copias para volver a descargarlas. Administradores y técnicos pueden generarlas y descargarlas; lectores solo consultan el catálogo de precios. La generación y los cambios del catálogo quedan auditados.

Para el PDF de teléfonos se conserva el Word como copia canónica y el PDF se genera desde su instantánea. El fondo vectorial se obtuvo del PDF exportado por Word: logo, textos fijos, datos personales, firmas y pie se conservan. Se sustituyen los campos variables y se distribuyen sus líneas sin superponer el contenido. Los recursos de esta plantilla solo se entregan a administradores y técnicos autenticados; no se utiliza ningún servicio externo de conversión.

La tabla de los cuatro inventarios comparte las columnas Id, Usuario, Área, Lugar, Nombre del equipo, No. de serie, Modelo, Marca, Equipos, Observaciones y Estado, con acciones al final. Teléfonos añade IMEI y Número. El CSV mantiene ese mismo orden y conserva los valores completos.

La columna Id muestra el identificador numérico real de la base de datos; los códigos anteriores se conservan como referencias independientes. Pulsar cualquier celda de datos abre el editor del equipo para administradores y técnicos, con los campos precargados y las acciones Actualizar equipo y Eliminar equipo. Los lectores abren la ficha de consulta. El botón del Id permite el mismo acceso con teclado y los botones de acciones mantienen su función independiente. La eliminación solicita confirmación y realiza una baja que conserva el histórico. Al cancelar esa confirmación, el formulario mantiene los cambios todavía no guardados.

## Instalación

1. Aplicar una sola vez `database/migrations/003_resguardos_precios.sql`, después de las migraciones 001 y 002. Es aditiva y conserva el inventario existente.
2. El servidor requiere PHP 8.1 o posterior con `pdo_mysql` y `zip`. No requiere Microsoft Word ni LibreOffice.
3. Colocar el Word autorizado en `api/private/templates/resguardo-celular.docx`. Este archivo contiene datos personales, está excluido de Git y se conserva en la carpeta privada del servidor entre despliegues.
4. El manifiesto versionado `resguardo-celular.json` valida el archivo fuente y limita las sustituciones a sus nodos de texto. Una plantilla distinta requiere revisar y actualizar ese manifiesto y volver a verificar su composición visual.
5. El PDF utiliza los archivos privados `resguardo-celular-base.pdf` y `resguardo-celular-pdf-layout.json`, excluidos de Git. Sus hashes se verifican con `resguardo-celular-pdf-manifest.json`. Se conservan entre despliegues, igual que el Word original.

El motor PDF y las fuentes se cargan cuando se solicita un documento. Las fuentes Liberation Sans se distribuyen sin modificar y con su licencia SIL Open Font License en `client/public/fonts`. La generación utiliza el navegador del operador y no requiere un proceso Node.js en el hosting.

El archivo fuente y sus otros miembros OOXML se conservan. Los espacios que posicionan la fecha se adaptan al ancho del mes para que la fecha completa permanezca en la línea original. No se modifican fuentes, márgenes, logo, tablas, condiciones, destinatario, IMEI, línea ni firmas.

Las pruebas de CI utilizan un documento sintético sin datos personales: verifican integridad, campos editables, escape XML, permisos, decimales, concurrencia, instantáneas y rollback transaccional. La revisión de composición de la plantilla real se realiza localmente con Word en modo de solo lectura, exportación PDF e inspección de las páginas.
