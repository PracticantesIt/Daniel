# Ciclo de activos de Inventario IT

## Activación

Importa [005_ciclo_activos.sql](../database/migrations/005_ciclo_activos.sql) en la base de Inventario IT. La migración crea tres tablas de control y utiliza los equipos, usuarios y asignaciones que ya existen.

## Captura y revisión

1. **Registro.** Los equipos que ya están en Laptops, PCs, Teléfonos y Otros aparecen en Ciclo de activos. Completa su propietario, fecha de compra y clasificación. Para un equipo físico nuevo, regístralo en su sección para conservar su modelo y sus identificadores. Usa Agregar activo para registrar información, aplicaciones, servicios y otros activos gestionados fuera del inventario de equipos.
2. **Clasificación.** Evalúa confidencialidad, integridad y disponibilidad en cada activo de información. Vincula los equipos, aplicaciones, redes, servicios u otros activos que lo soportan.
3. **Entrega y recepción.** Asigna el equipo en su sección. Cuando el custodio haya firmado el resguardo, registra una Recepción firmada y anota la referencia al documento o al ticket. El formulario guarda la referencia de evidencia.
4. **Operación.** Registra las revisiones de BitLocker, Defender, Intune, MFA, bloqueo de pantalla y antivirus según corresponda. Usa Cambio técnico o de ubicación para anotar actualizaciones y Reparación para registrar el proveedor, la autorización de salida y la recepción de regreso.
5. **Inventario físico.** Filtra por Verificación pendiente. Revisa la presencia e identidad del activo y registra el resultado. El filtro incluye activos vigentes que requieren seguimiento o que llevan un año sin confirmación de presencia.
6. **Pérdida o robo.** Registra el incidente con su fecha, referencia y acciones realizadas. Las acciones operativas, como el bloqueo del dispositivo, se ejecutan desde las herramientas autorizadas de TI.
7. **Devolución.** Consulta Reasignaciones → Por responsable para revisar lo que tiene cada persona. Registra Pendiente si falta recuperar el equipo y Recibido al confirmar la entrega. Recibido cierra la asignación vigente que aparece en la ficha.
8. **Baja y disposición.** Da de baja el equipo en su sección o cambia el estado del activo independiente en su ficha. Registra el método de disposición y la referencia al acta, certificado o registro de borrado.

Reasignaciones muestra los intervalos conservados en la base. Posibles duplicados compara códigos o series sin separadores. Líneas reutilizadas muestra los intervalos en los que una línea estuvo asociada a distintos teléfonos. Las coincidencias se revisan por separado.

Exportar Excel genera Activos, Asignaciones, Transferencias, Devoluciones, Disposición y Verificación anual. Transferencias reúne el histórico de asignaciones de equipos. La fecha capturada de cada movimiento se muestra en su propia pestaña. Las fechas de apertura y cierre de asignación se exportan en UTC.
