# Ciclo de activos en Querétaro

Procedimiento para revisión del IT Coordinator. Aplica al inventario local y a los activos de información y de apoyo que se incluyan en el alcance acordado.

## Activación

En una instalación existente, aplica [008_salidas_activos.sql](../database/migrations/008_salidas_activos.sql) después de [005_ciclo_activos.sql](../database/migrations/005_ciclo_activos.sql). La migración añade expedientes y sus puntos de revisión con referencias a los responsables, asignaciones y movimientos existentes.

## Operación

| Paso | Quién participa | Registro en Inventario IT |
| --- | --- | --- |
| Alta y clasificación | TI registra. El propietario del activo valida los datos y la clasificación. | Completa propietario, área, ubicación, fecha de compra e identificador según el tipo. Registra información, aplicaciones, servicios, red y OT en **Agregar activo**. Para información, evalúa confidencialidad, integridad y disponibilidad y vincula los activos de apoyo reales. |
| Entrega | TI asigna. El custodio confirma la recepción. | Genera el resguardo en la ficha del equipo. Después de la firma, registra **Recepción firmada** para esa asignación con su folio o enlace. |
| Seguridad y cambios | TI verifica los controles y documenta intervenciones. | Registra **Revisión de seguridad** con los resultados de BitLocker, Defender, Intune, MFA, bloqueo de pantalla y antivirus según el equipo. Adjunta la referencia de la comprobación. Usa **Cambio técnico o de ubicación** para traslados y actualizaciones. |
| Verificación anual | La persona que inspecciona confirma el resultado con su cuenta. | Abre **Pendientes → Verificación física pendiente**, comprueba presencia e identidad y registra **Presente**, **No localizado** o **Datos a corregir**. Registra el folio de la revisión cuando exista. |
| Pérdida o robo | El custodio reporta. TI y Seguridad atienden el incidente. | Registra el tipo, fecha, ticket y acciones confirmadas. Ejecuta el bloqueo y la revisión de accesos en las herramientas corporativas. |
| Reparación | TI registra y el responsable autorizado aprueba la salida. | Registra **Enviado** y **Recibido** con proveedor, autorización y referencia de la orden. |
| Salida de personal | RH entrega el folio. TI verifica equipos. Quien administra los accesos confirma su retiro. | Abre **Bajas de personal**, selecciona al responsable por su Id y agrega gafetes, llaves o accesorios según el caso. **Actualizar equipos** incorpora las asignaciones vigentes nuevas. Marca cada punto con fecha y evidencia. **Equipo recibido** registra la devolución de esa asignación o vincula una devolución existente. Una excepción conserva el motivo y su referencia para seguimiento. |
| Retiro y disposición | TI valida la baja. El responsable del proceso resguarda el acta. | Aplica **Baja** y registra **Disposición final** con el método y la referencia del certificado de borrado, destrucción o disposición. |

En una devolución fuera de una baja de personal, usa **Devolución** en la ficha del activo. Actualiza el estatus y la ubicación del equipo cuando lo reintegres a almacén o lo traslades. Revisa la línea y los accesorios asociados durante la devolución de un teléfono.

## Evidencias y seguimiento

- **Pendientes** muestra los activos con datos incompletos, recepciones, verificaciones, revisiones de seguridad y disposiciones por documentar. Abre el grupo y revisa la ficha antes de completar un registro. Los teléfonos con estatus por confirmar requieren verificación en sitio o consulta de su historial.
- En **Movimientos**, agrega o corrige el folio o enlace de una evidencia. El histórico conserva quién hizo el cambio y ambas referencias. Guarda los resguardos firmados, órdenes, tickets y certificados en su repositorio autorizado con permisos acordes a la información.
- En **Reasignaciones** puedes revisar posibles duplicados, nombres repetidos e historial de líneas. Confirma el identificador físico y el Id de responsable antes de corregir la ficha correspondiente.
- **Exportar Excel** genera Activos, Asignaciones, Transferencias, Devoluciones, Disposición y Verificación anual. Incluye el Id del activo, los IMEI registrados, los vínculos de apoyo y las referencias de recepción. Las fechas de apertura y cierre de asignación se exportan en UTC.

## Puesta en operación

1. El IT Coordinator valida el alcance, las funciones responsables, el acceso a evidencias y el calendario de verificación local.
2. Cada área confirma sus activos de información, propietario, clasificación y sistemas de apoyo. Por ejemplo, vincula los planos de Ingeniería con el repositorio y el servicio de respaldo que realmente utilicen.
3. TI documenta una entrega firmada, una verificación física, una baja de personal y una disposición con registros reales. Comprueba que cada folio se pueda consultar desde la ficha o su fuente autorizada.
4. Usa cuentas nominativas para registrar las acciones y valida con TI corporativo los requisitos de acceso y MFA. Reemplaza las etiquetas anteriores que contengan contraseñas y gestiona el cambio de esas credenciales con sus responsables.

El alcance de evaluación se acuerda según el manual de participación de ENX y el alcance del sistema de gestión de seguridad de la información de la organización. [Manual de TISAX](https://portal.enx.com/handbook/) · [ISO/IEC 27001](https://www.iso.org/standard/27001)
