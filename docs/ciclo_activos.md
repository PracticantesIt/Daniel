# Ciclo de activos en Querétaro

Procedimiento para revisión del IT Coordinator. Aplica al inventario local y a los activos de información y de apoyo que se incluyan en el alcance acordado.

## Activación

En una instalación existente, aplica [008_salidas_activos.sql](../database/migrations/008_salidas_activos.sql) después de [005_ciclo_activos.sql](../database/migrations/005_ciclo_activos.sql). La migración añade expedientes y sus puntos de revisión con referencias a los responsables, asignaciones y movimientos existentes.

Aplica [009_control_operativo.sql](../database/migrations/009_control_operativo.sql) para habilitar la carga de PDF firmados, los checklists y el dashboard. Los PDF firmados se guardan en el directorio privado de Inventario IT. Incluye ese directorio junto con MariaDB en el respaldo del sistema.

Aplica también [011_seguimiento_licencias.sql](../database/migrations/011_seguimiento_licencias.sql) después de las migraciones anteriores. Los registros existentes quedan clasificados como anteriores; las altas auditadas por la aplicación desde el 18/11/2026 y las nuevas altas quedan en el seguimiento nuevo. Los registros importados o sin esa evidencia permanecen anteriores. La migración no marca verificaciones ni crea fechas de llegada.

## Operación

### Seguimiento y datos incompletos

- En **Inicio** selecciona **Nuevos desde el 18/11/2026**, **Registros anteriores** o **Todos los registros**. La selección filtra los contadores; en **Ciclo de activos** también filtra el registro, los movimientos y los pendientes. Cambiar o completar un registro anterior no lo convierte en un alta nueva.
- **Registro en el sistema (UTC)** corresponde al momento en que se creó el registro en esta aplicación. No representa la fecha de llegada ni necesariamente la fecha de captura en el sistema de origen de una importación.
- **Fecha real de llegada** es un dato independiente, opcional. Captúrala solo cuando el personal tenga un dato verificable. Los registros existentes no reciben una fecha de llegada por la migración.
- Completa responsable/custodio, propietario, área, ubicación, compra y clasificación cuando se cuente con la información. Los campos que no se conocen pueden quedar vacíos. Las verificaciones, firmas y controles solo se registran después de realizarse y contar con la evidencia correspondiente.
- Para activos de **Software y aplicaciones**, la ficha admite responsable/custodio, proveedor, inicio y fin de vigencia y referencia del contrato. Los datos comerciales son opcionales; el pendiente de licencias solo se activa cuando hay una fecha de fin registrada dentro de los siguientes 90 días o vencida. La exportación agrega una hoja de licencias.

| Paso | Quién participa | Registro en Inventario IT |
| --- | --- | --- |
| Alta y clasificación | TI registra. El propietario del activo valida los datos y la clasificación. | Completa propietario, área, ubicación, fecha de compra e identificador según el tipo. Registra información, aplicaciones, servicios, red y OT en **Agregar activo**. Para información, evalúa confidencialidad, integridad y disponibilidad y vincula los activos de apoyo reales. |
| Entrega | TI asigna. El custodio confirma la recepción. | Genera el resguardo en la ficha del equipo. Después de la firma, abre **Resguardos firmados** en la ficha y sube el PDF para la asignación que se firmó. Si un dato salió mal, usa **Editar datos** (fecha, importe o modelo) antes de enviarlo a firma: el documento se regenera y el PDF se prepara de nuevo; una vez enviado o firmado se genera uno nuevo. También puedes registrar **Recepción firmada** con el folio o enlace de una evidencia archivada. |
| Seguridad y cambios | TI verifica los controles y documenta intervenciones. | Registra **Revisión de seguridad** con los resultados de BitLocker, Defender, Intune, MFA, bloqueo de pantalla y antivirus según el equipo. Adjunta la referencia de la comprobación. Usa **Cambio técnico o de ubicación** para traslados y actualizaciones. |
| Verificación anual | La persona que inspecciona confirma el resultado con su cuenta. | Abre **Pendientes → Verificación física pendiente**, comprueba presencia e identidad y registra **Presente**, **No localizado** o **Datos a corregir**. Registra el folio de la revisión cuando exista. |
| Pérdida o robo | El custodio reporta. TI y Seguridad atienden el incidente. | Registra el tipo, fecha, ticket y acciones confirmadas. Ejecuta el bloqueo y la revisión de accesos en las herramientas corporativas. |
| Reparación | TI registra y el responsable autorizado aprueba la salida. | Registra **Enviado** y **Recibido** con proveedor, autorización y referencia de la orden. |
| Devolución de una asignación | TI verifica el equipo y las personas involucradas firman el comprobante para RH. | Abre **Devolver equipo** en la ficha. Los expedientes históricos de salida se conservan para auditoría. |
| Retiro y disposición | TI valida la baja. El responsable del proceso resguarda el acta. | En **Baja segura**, registra quién autorizó, su folio, cómo se eliminó la información, la evidencia, el método final y quién realizó la disposición. Para un equipo ya retirado, usa **Baja segura** desde su ficha para completar la documentación. |

Para una devolución, valida la identidad del custodio y la serie, IMEI o modelo del equipo. Registra la revisión física, los accesorios, los daños y los documentos entregados. Confirma el resultado del restablecimiento y del cambio de contraseña si se devuelve la última asignación. El respaldo es opcional. Imprime el comprobante para RH, reúne las firmas y registra el folio. La última devolución completa y preparada puede enviarse a almacén para figurar entre los equipos disponibles. Una devolución con tareas pendientes queda en revisión.

## Evidencias y seguimiento

- **Pendientes** muestra los activos con datos incompletos, recepciones, verificaciones, revisiones de seguridad y disposiciones por documentar. Abre el grupo y revisa la ficha antes de completar un registro. Los teléfonos con estatus por confirmar requieren verificación en sitio o consulta de su historial.
- En **Activos e histórico → Histórico**, abre **Ver movimiento** para consultar el detalle y anexar su evidencia. El registro guarda quién actualizó la referencia.
- En la sección del tipo de equipo, usa **Asignar un equipo disponible** para elegir una unidad operativa o en almacén que esté sin custodio. Consulta las asignaciones anteriores en la ficha del activo.
- El **Dashboard** filtra equipos registrados por área, tipo y responsable. **Disponibles** reúne equipos operativos o en almacén sin custodio. **Por revisar** puede incluir equipos asignados o disponibles con una revisión pendiente. Los enlaces abren la lista filtrada.
- **Movimientos y cambios** reúne altas, entregas, transferencias, devoluciones, reparaciones, bajas, cambios de ubicación y registros del programa anterior que estén vinculados con un equipo. Filtra por persona, serial o IMEI, área y fecha. **Auditoría del sistema** permite consultar y comparar registros de otros módulos según tu rol.
- **Excel de equipos** y **Excel de licencias** son dos archivos separados. El de equipos abre con una pestaña Resumen (totales por estado y tipo, equipos sin responsable) y luego incluye Activos (con Marca y Modelo por separado), Asignaciones, Transferencias, Devoluciones, Disposición, Verificación anual, Sin responsable, Movimientos e Histórico de asignaciones. Transferencias muestra los cambios entre custodios con los datos de ambas asignaciones, incluso si hubo un periodo en almacén. Histórico de asignaciones conserva todos los periodos, incluidas las primeras entregas. Las fechas se exportan como fechas de Excel (se pueden ordenar y filtrar por fecha); las de apertura y cierre de asignación están en UTC. El de licencias reúne las licencias, sus asignaciones y sus periodos de vigencia.

## Puesta en operación

1. El IT Coordinator valida el alcance, las funciones responsables, el acceso a evidencias y el calendario de verificación local.
2. Cada área confirma sus activos de información, propietario, clasificación y sistemas de apoyo. Por ejemplo, vincula los planos de Ingeniería con el repositorio y el servicio de respaldo que realmente utilicen.
3. TI documenta una entrega firmada, una verificación física, una baja de personal y una disposición con registros reales. Comprueba que cada folio se pueda consultar desde la ficha o su fuente autorizada.
4. Usa cuentas nominativas para registrar las acciones y valida con TI corporativo los requisitos de acceso y MFA. Reemplaza las etiquetas anteriores que muestren contraseñas como texto y gestiona el cambio de esas credenciales con sus responsables. Los datos de desbloqueo opcionales que se agreguen al QR son legibles por cualquier persona con la etiqueta: el QR no los cifra. Como alternativa segura, usa un QR con solo el Id del activo o un enlace al portal autenticado y entrega cualquier secreto mediante el gestor corporativo autorizado. El comportamiento actual de las etiquetas no cambia con esta actualización.

El alcance de evaluación se acuerda según el manual de participación de ENX y el alcance del sistema de gestión de seguridad de la información de la organización. [Manual de TISAX](https://portal.enx.com/handbook/) · [ISO/IEC 27001](https://www.iso.org/standard/27001)

## Conteo físico

Requiere `024_conteo_fisico.sql`. En **Activos e histórico → Conteo físico** (administradores y técnicos) se inicia un conteo, con un área o con todas. Cada equipo se cuenta escaneando el QR de la etiqueta con la cámara, con un lector USB o escribiendo el folio (`2-42`) o el serial. Del QR solo se usa el ID; las credenciales de desbloqueo nunca se envían. El conteo muestra cuántos equipos se encontraron, cuáles faltan y cuáles aparecieron sin corresponder (dados de baja o de otra área). Al cerrarlo se guarda el resultado con la lista de faltantes, que se puede exportar a CSV, y el inicio y el cierre quedan en la auditoría.

## Validación de los PDF de evidencia

Además de la firma `%PDF-`, el cierre `%%EOF`, el tipo MIME y el límite de 8 MB, el servidor rechaza
(415) los PDF que declaran scripts (`/JavaScript`), lanzadores (`/Launch`), archivos adjuntos
(`/EmbeddedFile`), contenido multimedia (`/RichMedia`), formularios XFA, envío de formularios o cifrado
(`/Encrypt`), incluso si el nombre viene escapado con `#XX`. La revisión lee los nombres del PDF pero no
descomprime flujos: es una barrera básica, no un antivirus.
