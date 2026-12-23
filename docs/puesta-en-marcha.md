# Puesta en marcha y operación

Lista de lo que debe quedar hecho en Hostinger y en GitHub para que todo el sistema funcione, y cómo operarlo después. El código ya está publicado; esto es lo que **no** se puede hacer desde el repositorio.

## 1. Migraciones de la Base nueva

Se importan a mano en phpMyAdmin, una vez, en orden numérico. **No repitas una migración ya importada:** la 001, 002, 003, 004, 006, 010, 011, 015 y 016 no usan `IF NOT EXISTS` y fallarían o duplicarían datos; las demás sí son repetibles. Confirma antes con la consulta de abajo. La 012 no existe a propósito.

| Migración | Habilita | Sin ella |
|---|---|---|
| 001–007, 009–011, 013–019 | Equipos, activos, resguardos, licencias, compras | La aplicación no arranca bien |
| 008 `salidas_activos` | **Bajas de personal** (expedientes de salida) | La pestaña avisa que no está habilitada |
| 020 `confirmaciones_resguardo`, 021 `envio_resguardos` | Firma de resguardos por enlace y envío por correo | "Enviar para firma" no está disponible |
| 022 `firma_actas_devolucion`, 023 `envio_actas_devolucion` | Firma de actas de devolución y su envío | Solo hay acta impresa |
| 024 `conteo_fisico` | **Conteo físico** con QR | La pestaña avisa que falta la migración |

Para ver qué tablas existen (en la pestaña SQL de la Base nueva):

```sql
SELECT TABLE_NAME FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME IN ('activos_salidas','resguardo_confirmaciones','resguardo_correos',
                     'actas_devolucion_firmas','actas_devolucion_correos','conteos_fisicos');
```

Deben salir seis filas. La que falte indica la migración pendiente (008, 020/021, 022/023 o 024).

## 2. Correo (firma de resguardos y resumen diario)

El correo sale por una de dos rutas:

1. **Buzón de TI por SMTP** (`smtp.hostinger.com`, puerto 465): requiere los secretos `CUSTODY_SMTP_USER` (correo completo) y `CUSTODY_SMTP_PASS`. Es la única ruta que confirma la entrega y la única que usa el resumen diario.
2. **Correo del hosting** (`mail()`): es lo que se usa si no hay secretos. El hosting acepta el mensaje aunque luego no llegue, por eso la pantalla avisa que no se puede confirmar.

Pasos: crear el buzón en hPanel → Correos; guardar los dos secretos en GitHub → Settings → Secrets and variables → Actions; lanzar un despliegue (el archivo de configuración se genera en cada despliegue); enviar un resguardo de prueba. Si el SMTP falla, el mensaje de la pantalla incluye la causa (por ejemplo «Login denied» = cuenta o contraseña incorrectas). Las contraseñas nunca se pegan en el chat ni en el repositorio.

El responsable debe tener un correo válido capturado; el sistema lo pide al enviar y rechaza los inválidos.

## 3. Tareas programadas (cron)

| Archivo | Para qué | Frecuencia sugerida |
|---|---|---|
| `api/private/maintenance.php` | Limpia sesiones y contadores vencidos | Diaria, 3:17 |
| `api/private/alerts.php` | Resumen de pendientes por correo a los administradores | Diaria, por la mañana |
| `api/private/backup.php` | **Respaldo** de la Base nueva y de los PDF firmados | Diaria, 2:30 |

Los pasos de hPanel están en [despliegue.md](despliegue.md). Los administradores capturan su correo en **Admins** para recibir el resumen.

## 4. Empezar con datos reales

`database/mantenimiento/limpiar_datos_prueba.sql` deja la Base nueva sin equipos, responsables, resguardos, licencias ni auditoría, y conserva usuarios y catálogos. Instrucciones y advertencias en [bases-inventario.md](bases-inventario.md). Antes, haz un respaldo (sección siguiente). Después, borra los PDF de `api/private/documentos-firmados-nueva/`.

## 5. Respaldo y recuperación

**Automático (recomendado):** `api/private/backup.php` guarda cada día, en `api/private/respaldos/` (acceso web denegado):

- `inventario-nueva-AAAAMMDD-HHMMSS.sql.gz`: estructura y datos de todas las tablas y vistas de la Base nueva. Las sesiones y los intentos de acceso solo llevan estructura, sin credenciales vivas.
- `documentos-firmados-AAAAMMDD-HHMMSS.zip`: copia de los PDF firmados (si el PHP del hosting tiene `ZipArchive`; si no, avisa en la salida del cron).

Conserva los 14 más recientes de cada tipo y borra los demás. Un respaldo se valida al terminar: si quedó incompleto se descarta y el cron termina con error. En hPanel → Avanzado → Cron Jobs crea una tarea **Personalizada** con `/usr/bin/php <ruta absoluta>/backup.php` una vez al día de madrugada (por ejemplo, 2:30), igual que las otras tareas ([despliegue.md](despliegue.md)).

El despliegue no borra la carpeta `respaldos`. Pero **los respaldos viven en el mismo hosting que la base**: si el hosting se pierde, también se pierden. De vez en cuando descarga el más reciente con el Administrador de archivos y guárdalo fuera de Hostinger.

**Manual (antes de limpiar, de importar migraciones o de cambios grandes):**

1. hPanel → Bases de datos → phpMyAdmin → selecciona la Base nueva → **Exportar** → método *Personalizado*, formato SQL, marca *Agregar DROP TABLE* y *Estructura y datos*.
2. Descarga el archivo y guárdalo fuera del hosting, con fecha en el nombre.
3. Copia también la carpeta `api/private/documentos-firmados-nueva/` con el Administrador de archivos.

Hostinger conserva además respaldos automáticos propios: úsalos como segunda red, no como único respaldo.

**Recuperación:**

1. Descomprime el `.sql.gz` en tu computadora (cualquier descompresor lo abre) o súbelo tal cual: phpMyAdmin acepta `.sql.gz`.
2. En phpMyAdmin, selecciona la Base nueva → **Importar** → elige el archivo. Borra y vuelve a crear cada tabla, así que **reemplaza todo** lo que haya.
3. Descomprime el `.zip` de PDF en `api/private/documentos-firmados-nueva/`.
4. Entra a la aplicación: los folios, resguardos y la auditoría quedan como estaban al momento del respaldo. Todas las sesiones abiertas se cierran y hay que iniciar sesión de nuevo.

Si el archivo pesa más que el límite de importación de phpMyAdmin, divídelo o pide a Hostinger que suba el límite. Prueba la restauración una vez en una base vacía de pruebas antes de necesitarla.

## 6. Si algo falla

| Síntoma | Causa probable | Qué hacer |
|---|---|---|
| "Base nueva pendiente de configuración" | Faltan los secretos `NEW_DB_*` o `NEW_SESSION_SECRET` (mínimo 48 caracteres) | Completar los secretos y volver a desplegar |
| Pestaña o botón avisa que falta una migración | Migración sin importar | Sección 1 |
| El correo no llega | Sin buzón SMTP, o credenciales incorrectas | Sección 2; leer el mensaje de la pantalla |
| El despliegue falla con `Timeout (control socket)` | FTPS de Hostinger | Reintentar el job; es seguro repetirlo |
| El despliegue falla en "Probar API" | Código incompatible con PHP 8.1 | Revisar el log; no usar funciones de PHP 8.2+ (por ejemplo, constantes en traits) |
| Error 503 genérico | Falla de base de datos o configuración | `GET api/health` y el log de errores de PHP en hPanel |

## 7. Qué ya está probado y qué no

Probado en CI y en local: toda la API con MariaDB, las pantallas, las exportaciones y los flujos de firma con PDF de prueba. **No probado desde el repositorio:** el sitio en producción, el SMTP real, el resumen diario con correo real y las plantillas Word/PDF reales de Grammer (privadas).
