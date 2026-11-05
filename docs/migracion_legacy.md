# Migración de BD_INV: catálogos y cuentas

Fuente: el ZIP `BD_INV.zip` proporcionado por el usuario. Los CSV no tienen encabezados, por lo que su primera fila también se importa.

## Catálogos preparados

| Catálogo | Registros |
|---|---:|
| Modelos de laptop | 30 |
| Modelos de PC | 16 |
| Modelos de teléfono | 16 |
| Otros dispositivos | 5 |
| **Total de modelos** | **67** |
| Marcas | 5 |
| Áreas | 28 |
| Ubicaciones | 20 |

Se normalizaron espacios y mayúsculas, la familia HP EliteBook, la errata SAMGSUMG y las variantes Samsung/Galaxy equivalentes. Los modelos repetidos se consolidaron por tipo, marca y nombre. Los Desktop/ProDesk/Pro Mini se clasificaron en PC. La Lenovo Tab M10 se colocó en Otros, según la elección del usuario.

Se conservó el texto de los modelos del catálogo maestro cuando no había una corrección inequívoca. Las denominaciones incompletas de los inventarios antiguos no se añadieron automáticamente: están en el archivo de revisión. También se excluyeron un área vacía y un modelo vacío. Los accesorios cuya marca no consta usan la marca explícita «Sin identificar».

## Cuentas de acceso

Se prepararon las 8 cuentas de `Users.csv`, con sus contraseñas originales convertidas a hashes Argon2id. «Administrador» y «Administrator» se mapean a `ADMIN`; «Usuario» se mapea a `LECTOR` únicamente si la cuenta no existe.

Las cuentas que ya existen en la nueva base conservan su contraseña, estado y roles. En particular, no se restablece la contraseña actual de Grammer ni se cambia su rol administrativo.

`./Queretaro` se adapta a `Queretaro` para cumplir la restricción de nombres de usuario de la nueva base. Las demás cuentas conservan su nombre, incluidos los ceros iniciales de los usuarios numéricos.

## Aplicación y seguridad de la carga

La migración hace inserciones dentro de una transacción, conserva los registros existentes y registra un evento de auditoría. Comprueba que las cuentas previas y el inventario físico permanezcan intactos. Un marcador por versión y fuente impide repetir la carga o sustituirla silenciosamente por otro origen.

Las contraseñas y sus hashes no se guardan en Git. El repositorio contiene solo el catálogo sin personas, el importador y sus pruebas. La tarea de despliegue aplica un paquete privado fijo y retira el archivo temporal de mantenimiento después de la ejecución.

No se importan en esta etapa personas responsables, activos, IMEIs, teléfonos asignados, configuraciones de impresoras ni la bitácora anterior.

Después de aplicar la carga, los catálogos se consultan en **Configuraciones**. Los SQL entregados sirven como respaldo de importación; no es necesario ejecutarlos otra vez si la carga ya terminó correctamente. El SQL de cuentas contiene hashes de acceso y debe mantenerse como respaldo privado.

## Archivos de salida

- `10_catalogos_migrados.json`: catálogo normalizado sin cuentas.
- `11_equivalencias_modelos.csv`: nombres originales y sus equivalentes nuevos.
- `12_catalogos_por_revisar.csv`: entradas descartadas o pendientes de revisión.
- `13_importar_catalogos_legacy.sql`: respaldo de inserción de catálogos.
- `14_equivalencias_usuarios.csv`: nombres y roles propuestos, sin contraseñas.
- `15_importar_usuarios_legacy.sql`: respaldo privado de cuentas con Argon2id.
- `16_resultado_migracion.json`: resultado real de la carga y comprobaciones de conservación.

## Resultado aplicado

La carga se aplicó correctamente en `u909553968_inventarioIt`: 67 modelos, 5 marcas, 28 áreas y 20 ubicaciones. Se incorporaron 7 cuentas de acceso y se conservó la cuenta Grammer existente con su clave y rol actuales.

Las cuentas nuevas conservan las contraseñas de la base anterior. El usuario `./Queretaro` inicia ahora como `Queretaro`. La comprobación real confirmó el login de una cuenta migrada, el acceso a los catálogos y la presencia de las 8 cuentas administradoras. La tablet Lenovo Tab M10 aparece en Otros y Samsung Galaxy A56 quedó en un solo registro.

El inventario físico no se alteró y el archivo temporal de carga fue retirado. No es necesario volver a ejecutar los SQL de respaldo.
