# Precios y hojas de resguardo

En cada tabla, **Resguardo** abre el panel de fecha, modelo y precio. El precio se elige entre los guardados para ese modelo y moneda, o se introduce manualmente. **Guardar este precio para próximos resguardos** lo agrega al catálogo con una etiqueta. También se administran en **Configuraciones → Precios**.

El formato de teléfonos usa MXN y toma el nombre del responsable registrado para el texto de entrega y la firma. El formato de cómputo utiliza USD, sin convertir importes, y completa responsable, serie, nombre, descripción/especificaciones, estado y accesorios desde el equipo seleccionado. En ambos formatos, el Área de la asignación vigente se imprime como puesto de quien recibe. Si falta un responsable o su área, la línea de puesto queda vacía. PC y otros dispositivos usan frases correspondientes a su tipo.

**Guardar y PDF** y **Actualizar y PDF** guardan primero el equipo y después abren su resguardo. El responsable admite escritura libre y sugerencias con Id. Al guardar, se reutiliza la persona cuando el nombre o el área identifica un único registro. Para resolver otras coincidencias, selecciona el Id que corresponda.

Los cuatro inventarios mantienen las columnas Id, Usuario, Área, Lugar, Nombre del equipo, No. de serie, Modelo, Marca, Equipos, Observaciones y Estado. Teléfonos añade IMEI y Número. El CSV conserva el mismo orden y los valores completos. La columna Id muestra el identificador numérico real; las referencias antiguas se guardan por separado. Pulsar una celda abre el editor para administradores/técnicos o la consulta para lectores. Eliminar realiza una baja y conserva el histórico; cancelar mantiene los cambios del formulario.

Cada generación archiva el Word completo y una instantánea de importe, moneda y datos del equipo. La descarga posterior de PDF usa esa instantánea y la plantilla identificada por hash. Cambiar un precio, un modelo o una asignación no modifica los documentos ya generados. Los documentos anteriores continúan leyendo su importe MXN original.

Un resguardo tiene una sola constancia de firma: o el PDF firmado que se sube, o las confirmaciones por enlace. El servidor lo exige en ambos sentidos. Si ya existe un PDF firmado, no se generan ni se envían enlaces de firma (409). Si todas las personas vinculadas firmaron por enlace, no se acepta otro PDF firmado (409). La interfaz oculta las acciones que el servidor rechazaría. Con firmas parciales por enlace todavía se puede subir el PDF firmado, y con un enlace pendiente se puede revocar.

Envío por correo: al cambiar el correo de una persona, el enlace anterior se revoca solo cuando el nuevo ya salió; si el envío falla, el enlace ya entregado sigue funcionando. Reenviar un enlace pendiente renueva su vigencia a 7 días, para que el correo no llegue con unas pocas horas restantes.

La constancia de confirmación por enlace imprime la hora de cada firma en hora de Querétaro, con la zona indicada, sin depender del navegador de quien la descarga. Se niega a generarse si falta alguna firma o si el PDF original no coincide con el hash confirmado.

Subida del PDF firmado: la interfaz comprueba antes de enviar que el archivo sea un PDF de hasta 8 MB, y el servidor vuelve a validarlo. El tiempo de espera de una carga crece con el tamaño del archivo (20 s más 1 s por cada 100 KB, hasta 2 minutos) para que una conexión lenta no la corte, y un tiempo agotado se informa como tal, no como falta de conexión.

La migración aditiva `004_resguardo_computo.sql` se aplica una sola vez después de 003. No reimportar 001 ni desactivar las llaves foráneas. Mantiene las filas y los archivos anteriores; agrega moneda, importe general y datos del equipo. El campo histórico `precio_mxn` sigue disponible para los documentos antiguos.

Las plantillas Word, fondos PDF y archivos de composición con campos de las referencias se guardan exclusivamente en `api/private/templates`, bloqueado mediante `.htaccess`. Los archivos privados están excluidos de Git y se instalan mediante FTPS verificado; el deploy ordinario conserva esos archivos. Los manifiestos versionados verifican sus hashes. El fondo `resguardo-celular-responsable` corresponde a las instantáneas con destinatario. Los fondos `resguardo-celular` y `resguardo-computo` permiten volver a descargar sus formatos.

El servidor requiere PHP 8.1 o posterior con `pdo_mysql` y `zip`. El PDF se genera en el navegador del operador; no requiere Word, LibreOffice ni un servicio Node.js en Hostinger. Las fuentes Liberation Sans y Serif se distribuyen sin modificar con su licencia SIL Open Font License. Administradores y técnicos pueden generar/descargar resguardos; lectores solo consultan precios. Las escrituras quedan auditadas.

El PDF conserva logo, políticas, tabla, firmas y pie del formato aportado. Amplía filas y, cuando hace falta, continúa firmas y notas en una segunda página. Si una descripción excede el espacio total del cuerpo, indica descargar el Word archivado para conservar todos los datos. No se genera la ficha genérica de inventario.

Validación: pruebas de decimales, autenticación, CSRF, precios por modelo/moneda, datos inmutables, XML autorizado y reversión de transacciones; renderizado de Word nativo y PDF para inspección visual. El despliegue continúa en `/public_html/Daniel/inventarioIt/`.
