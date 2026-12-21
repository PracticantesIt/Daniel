# Interfaz del inventario

El espacio de trabajo utiliza el logo original, superficies blancas y acentos en azul GRAMMER. Inicio muestra los totales de la API, accesos directos a los equipos y un panel de gestión adaptado a los permisos de la cuenta.

El botón de luna o sol en la cabecera permite cambiar entre modo claro y oscuro, desde el login, el inventario y la lectura de etiquetas. Inicia en modo claro y recuerda la elección en el navegador, incluso al volver a abrir la página. Si el almacenamiento está bloqueado, el cambio funciona durante la visita.

**Cómo usar esta sección** abre una guía opcional de tres pasos para cada módulo. Se puede avanzar, retroceder y cerrar; cambiar de sección reinicia la guía. Las instrucciones son locales y no realizan acciones sobre los registros.

**Vista → Cómoda / Compacta** cambia la separación de las tablas. La preferencia se guarda localmente como una opción de presentación; el sistema funciona también cuando el navegador bloquea ese almacenamiento. El Id permanece visible al desplazar el inventario horizontalmente, se conservan todas las columnas y la zona de acciones tiene espacio para sus botones.

Las páginas mantienen su carga independiente. Al enfocar o acercar el puntero a un enlace del menú se prepara su código para reducir la espera al navegar. Las solicitudes de la misma pantalla comparten la promesa de carga y un fallo permite un nuevo intento. No se agregan peticiones de datos para la guía ni dependencias a la aplicación.

Las transiciones son breves y se desactivan con la preferencia de movimiento reducido. La opción de saltar al contenido mantiene la sección activa.

En teléfono y tableta (hasta 780 px) la cabecera ocupa una sola fila: el menú, el logo, la base, el tema y un botón de salida con icono. El selector **Vista** pasa al final del menú lateral, que se abre sobre un fondo oscurecido y se cierra al tocar fuera, al elegir una sección o con Escape. Las tablas de equipos se muestran como tarjetas con el modelo como título, sus datos etiquetados y las acciones abajo; los campos vacíos se omiten. Los filtros de las listas ocupan todo el ancho y el ayudante se reduce a su figura y al asa para moverlo. Los botones y filas táctiles miden al menos 36 px y el texto más pequeño es de 11 px.

En escritorio, la tabla de equipos muestra el modelo completo en hasta dos líneas. En pantallas medianas se desplaza en horizontal con la columna de acciones fija, en lugar de recortar los datos.

Puedes dejar un formulario abierto y retomarlo horas después. Al volver a abrir el inventario en el mismo navegador, la página recupera y renueva la sesión. Si mantienes la pestaña abierta durante varios días, las consultas al inventario también permiten renovarla. «Cerrar sesión» termina el acceso desde ese navegador. Borrar las cookies, cambiar la contraseña o desactivar la cuenta obliga a identificarse nuevamente. La activación de Ciclo de activos se describe en [su guía](ciclo_activos.md).

Las columnas y la captura se adaptan a cada categoría. Laptops y PCs muestran modelo, serie y especificaciones; Teléfonos utiliza modelo, número e IMEI; Otros muestra modelo y descripción. La tabla, la consulta de detalle y el CSV comparten las mismas columnas. En Otros, Cantidad indica una unidad por fila, según el inventario individual existente; no representa un lote ni un total de existencias editable.

Los campos históricos ocultos conservan sus valores al actualizar un registro. Área y ubicación siguen disponibles al registrar un destino. El icono de la pestaña utiliza la mascota pixelada de GRAMMER desde la misma carpeta del despliegue.

Los campos de Área, Ubicación y Modelo tienen un desplegable visible. Al enfocar el campo o abrir su flecha se muestran todas las opciones recibidas del catálogo, incluso si ya hay un valor escrito. Escribir filtra por nombre, detalle o Id sin distinguir mayúsculas ni acentos. Se mantiene la entrada libre y el botón para agregar una opción nueva desde la captura; las opciones homónimas conservan su Id.

Las flechas recorren las opciones y Enter confirma la opción activa; Escape cierra la lista y Tab continúa por el formulario. Abrir la lista conserva el borrador. Los campos bloqueados, incluidos los que están dentro de un formulario ocupado, no permiten cambiar la selección.

Los filtros del panel presentan las áreas y los responsables en listas con altura limitada y desplazamiento. Para buscar un responsable se puede escribir su nombre o área; las sugerencias muestran también el equipo asociado cuando está disponible. Si dos personas comparten los mismos datos visibles, verifica sus asignaciones antes de elegir. La búsqueda de las tablas de equipos y administradores se actualiza al escribir y también admite Enter.

El campo **Estatus** de la captura ofrece **Asignar**, **Almacén** y **Mantenimiento**. En Almacén se puede registrar la última persona que entregó el equipo: el nombre aparece en la tabla y se conserva en el histórico de auditoría, sin tratarla como custodio actual. El equipo puede quedar disponible en almacén. El nombre es opcional y puede corregirse; se puede guardar incluso cuando todavía no se han indicado el área y la ubicación. Mantenimiento admite mantener la asignación. La opción Almacén se agrega con [006_estatus_almacen.sql](../database/migrations/006_estatus_almacen.sql).

La interfaz muestra el equivalente de los códigos importados. El código 0 se presenta como Almacén en laptops, PCs y teléfonos, y como Baja en Otros. Los códigos 1, 2 y 3 corresponden a Asignar, Mantenimiento y Baja. El programa Java también usaba 0 al dar de baja teléfonos, por lo que esa etiqueta sigue la opción Almacén de su formulario. Al guardar un equipo mostrado en Almacén se utiliza el estatus Almacén.

La migración [007_observaciones_equipos.sql](../database/migrations/007_observaciones_equipos.sql) conserva los comentarios capturados y retira las referencias de importación de las observaciones actuales. Los accesorios informados aparecen en Equipos y en el resguardo. La captura y las vistas muestran nombres, modelos y series o IMEI, mientras el identificador numérico se conserva internamente. La migración [010_texto_estatus_legado.sql](../database/migrations/010_texto_estatus_legado.sql) quita la nota automática de estatus del histórico y de los datos del resguardo, y conserva el código de origen.

El nombre del equipo tampoco se solicita ni se muestra en tablas o detalles: se utiliza el modelo para reconocer el dispositivo. Los nombres históricos se conservan al actualizar, junto con el resto de datos importados.

**Imprimir etiqueta** utiliza por defecto la misma plantilla de la etiqueta de prueba: logo, QR, responsable, área, serie o IMEI y modelo. En Teléfonos muestra la línea asignada y, si no existe, el IMEI. También está disponible el formato Línea y equipo para ajustar la línea y la serie manualmente. El panel muestra una vista previa con los datos del equipo antes de enviarla a Zebra. El QR conserva la referencia interna y los datos de desbloqueo capturados. La pantalla de lectura puede abrirse desde el teléfono sin iniciar sesión y requiere conexión al sitio. Las credenciales se codifican en el fragmento del enlace y se leen localmente en el navegador. Se capturan por impresión y cualquier persona que escanee la etiqueta podrá leerlas. Las etiquetas impresas con el formato anterior necesitan reimprimirse para incorporar el enlace.

El rediseño «Mesa de control» añade el interruptor de base con color propio, el recorrido animado del inicio de sesión, el tablero **Dónde están los equipos** en Inicio y la página **Cómo funciona** en Gestión. El detalle del sistema visual está en [diseno.md](diseno.md).
