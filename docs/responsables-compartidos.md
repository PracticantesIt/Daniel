# Responsables compartidos y trazabilidad

## Preparación

Después de respaldar la base actual, selecciona la base de Inventario IT en phpMyAdmin e importa una vez `database/migrations/013_responsables_compartidos.sql`. Requiere las migraciones hasta la 011 y es independiente de la 012. No hay que volver a importar las migraciones anteriores ni cargar de nuevo los equipos. El cambio conserva las asignaciones existentes y permite varias asignaciones vigentes por equipo, una por persona.

## Uso

- En la ficha de un equipo, escribe o selecciona cada persona y usa **Agregar responsable**. Todas tienen la misma responsabilidad. Guarda el equipo para registrar las asignaciones.
- Una nueva captura con el mismo serial o IMEI identifica la unidad existente; el sistema actualiza esa unidad en lugar de crear otra. Si los identificadores pertenecen a equipos diferentes, solicita corregir el conflicto para no mezclar sus datos.
- Para resguardar, imprimir una etiqueta o registrar la devolución de un equipo compartido, selecciona a la persona correspondiente. Cada una tiene su propia asignación y resguardo; devolver una asignación no da de baja a las demás.
- El checklist de devolución permite indicar si la entrega está completa y registrar faltantes. Después se imprime el comprobante y se registran las personas que entregaron y recibieron. Para la salida de personal, usa **Bajas de personal**; la confirmación del bloqueo de SAP es manual y se efectúa fuera de esta aplicación.
- En **Ciclo de activos → Trazabilidad**, combina la búsqueda por persona, serial o IMEI y área. Las listas permiten seleccionar hasta diez valores por columna. La búsqueda consulta todas las páginas; el área y los identificadores actuales se señalan como tales.
- En una baja, devolución o movimiento, guarda el folio o enlace de la evidencia en su campo correspondiente. La conexión a la carpeta del servidor de la computadora y la carga de estas evidencias quedan para una fase posterior. La función ya existente para subir resguardos firmados en PDF sigue disponible.

Antes de usarlo en producción, verifica con registros de prueba: dos responsables en una unidad, resguardos individuales, devolución de una sola persona y búsqueda de ambos nombres. No marques acciones externas como realizadas sin haberlas confirmado.
