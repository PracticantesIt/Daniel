# Responsables compartidos y trazabilidad

## Preparación

Después de respaldar la base actual, selecciona la base de Inventario IT en phpMyAdmin e importa una vez `database/migrations/013_responsables_compartidos.sql`. Requiere las migraciones hasta la 011 y es independiente de la 012. No hay que volver a importar las migraciones anteriores ni cargar de nuevo los equipos. El cambio conserva las asignaciones existentes y permite varias asignaciones vigentes por equipo, una por persona.

## Uso

- En la ficha de un equipo, escribe o selecciona cada persona y usa **Agregar responsable**. Todas tienen la misma responsabilidad. Guarda el equipo para registrar las asignaciones.
- Una nueva captura con el mismo serial o IMEI identifica la unidad existente; el sistema actualiza esa unidad en lugar de crear otra. Si los identificadores pertenecen a equipos diferentes, solicita corregir el conflicto para no mezclar sus datos.
- **Hoja de resguardo** genera un documento con las firmas de todos los responsables vigentes. El PDF reúne la identificación del equipo, la fecha, el precio y los espacios de firma en una hoja. La opción Word genera una copia editable.
- Selecciona la asignación de la persona al devolver un equipo compartido. Cuando se recibe el equipo del último responsable, usa el checklist para documentar el estado físico, accesorios, documentos entregados, restablecimiento, cambio de contraseña y respaldo si aplica. Imprime el comprobante para RH, reúne las firmas y registra la recepción. Selecciona **Almacén · disponible** para equipos completos y preparados. Usa **Mantenimiento · por revisar** si hay daños, faltantes o preparación pendiente.
- En **Ciclo de activos → Trazabilidad**, combina la búsqueda por persona, serial o IMEI y área. Las listas permiten seleccionar hasta diez valores por columna. La búsqueda consulta todas las páginas; el área y los identificadores actuales se señalan como tales.
- Después de importar [014_evidencias_movimientos.sql](../database/migrations/014_evidencias_movimientos.sql), abre **Ver o anexar evidencia** en el movimiento para guardar un PDF de hasta 8 MB. En la devolución también puedes anexar el comprobante firmado directamente al terminar. El archivo queda ligado al movimiento y el personal con permiso de edición puede descargarlo. El folio y el enlace se registran en su propio campo.

Verifica con registros de prueba que el PDF compartido incluya los dos espacios de firma, que devolver una asignación conserve a la otra persona y que ambos nombres se puedan buscar. Registra el resultado de cada acción de TI después de realizarla.
