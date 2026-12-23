# Despliegue y bases de datos

Guía de publicación en Hostinger y estado de las bases. Para activar la Base nueva consulta además [bases-inventario.md](bases-inventario.md).

## Publicación

Cada push a `main` ejecuta `.github/workflows/deploy.yml`:

1. Instala dependencias y prueba la API PHP con una MariaDB temporal de CI.
2. Compila React e incluye la API PHP en `dist/api`.
3. Genera `dist/api/private/config.php` con los secretos existentes `DB_HOST`, `DB_USER`, `DB_PASS` y `DB_NAME`.
4. Sube `dist/` por FTPS a `/public_html/Daniel/inventarioIt/`, con `FTP_SERVER`, `FTP_USERNAME` y `FTP_PASSWORD`.
5. Comprueba la carpeta remota y los archivos nuevos antes de retirar los archivos PHP y el README del proyecto anterior, identificados en el commit `4d205bb`.

El workflow permite publicar la interfaz mientras se completa la configuración MySQL. Si falta algún secreto `DB_*`, lo indica en el resumen de Actions y conserva cualquier `api/private/config.php` existente en el servidor. Si tampoco existe esa configuración remota, la API devuelve 503 y el login queda pendiente; nunca se simula un acceso correcto. Cuando estén los cuatro secretos, el siguiente deploy generará la configuración privada.

El dominio no se configura en el workflow. La ruta de la aplicación es `/Daniel/inventarioIt/`; las solicitudes de React van a esa misma ruta y a su subcarpeta `api`.

La subida usa `basic-ftp` para conectar a `FTP_SERVER` con FTPS. Cuando ese secreto contiene una IP, el certificado se valida usando la identidad TLS `srv1290.hstgr.io`, correspondiente al panel de Hostinger facilitado. El servidor FTP y el servidor web pueden usar IP distintas; la conexión conserva la IP del secreto. Se verificó el certificado de Hostinger y la validación TLS permanece activa. Esta configuración pertenece a este hosting; si se migra a otro servidor deberá actualizarse su identidad TLS.

Hostinger corta a veces el canal de control con un `Timeout (control socket)`. La subida y la limpieza del proyecto anterior abren una conexión nueva y se reintentan hasta tres veces (pausas de 15 y 30 s) solo ante fallos de red o respuestas FTP 4xx. Las credenciales rechazadas, una carpeta de destino distinta o una verificación fallida terminan de inmediato. Repetir la subida es seguro porque sobrescribe los mismos archivos.

El hosting actual ejecuta PHP 8.1 con PDO MySQL y Argon2id. La API y CI se mantienen compatibles con esa version. Apache/LiteSpeed debe aplicar los archivos `.htaccess`. No se necesita ejecutar Node.js en el hosting: Node se usa para compilar React y para las herramientas de desarrollo.

`api/private` tiene acceso HTTP denegado. Además, `config.php` se niega a entregar contenido si se solicita directamente. La configuración se genera después de compilar React, no se incluye en JavaScript, no se guarda en Git y no se genera un `.env` público. La codificación base64 dentro de ese PHP solo evita problemas de comillas; no es cifrado. Su protección depende de PHP y de la denegación HTTP de la carpeta privada.

La clave interna de CSRF y límites se genera aleatoriamente durante cada despliegue. Después de un despliegue, recarga la página para renovar el token CSRF. El token de sesión sigue validándose contra MariaDB.

La subida sobrescribe los archivos compilados y conserva los demás archivos remotos, salvo la lista explícita del proyecto anterior. Se resuelve el alias `/public_html` de Hostinger y se comprueba que el destino sea exactamente su subcarpeta `Daniel/inventarioIt`. La limpieza rechaza enlaces simbólicos y elimina únicamente los archivos identificados. No se ha habilitado borrado completo del destino.

## Base y usuario existentes

La base `u909553968_inventarioIt` ya tiene las migraciones 001 y 002: 23 tablas y una vista. **No volver a importarlas.** El usuario `Grammer` ya fue confirmado activo y con rol `ADMIN`. La nueva API usa su hash Argon2id existente; no lo cambia ni lo vuelve a crear.

La API incluye:

- `GET api/health`: verifica conexión y tablas, devuelve solo estado.
- `POST api/auth/login`: inicio de sesión.
- `GET api/auth/me`: perfil y token CSRF.
- `POST api/auth/logout`: revocación de sesión.
- `POST api/auth/password`: cambio de contraseña y revocación de todas las sesiones.

## Limpieza programada (cron)

`api/private/maintenance.php` borra las sesiones vencidas o revocadas hace más de 7 días y los contadores de intentos antiguos, en Base vieja y, si existe `config-nueva.php`, también en Base nueva. Se publica con cada deploy dentro de `api/private`, que niega el acceso HTTP, y solo se ejecuta por línea de comandos. La caducidad de sesiones se aplica aunque no corra; la limpieza solo evita que esas tablas crezcan.

Para programarla en hPanel (**Avanzado → Cron Jobs**):

1. En el Administrador de archivos, abre `public_html/Daniel/inventarioIt/api/private/` y copia la ruta absoluta de `maintenance.php` (empieza con `/home/u909553968/`).
2. Crea una tarea de tipo **Personalizado** con el comando `/usr/bin/php <ruta absoluta>/maintenance.php`, una vez al día en un horario de poco uso (por ejemplo, minuto 17, hora 3).
3. Revisa la salida de la primera ejecución en el historial del cron. Debe mostrar una línea por base; si alguna dice «no se pudo completar», la tarea termina con código 1.

En desarrollo, `php scripts/maintenance.php` ejecuta la misma limpieza con la configuración privada local.

## Resumen diario de pendientes (cron)

`api/private/alerts.php` envía por correo a los administradores activos de Base nueva que tengan correo capturado el mismo resumen del tablero «Requiere atención»: resguardos sin firmar, licencias vencidas y por vencer, responsables sin nómina y equipos de 4 años o más. Solo lleva cifras y enlaces, sin datos personales, y no envía nada si no hay pendientes. Usa el buzón de resguardos (`CUSTODY_SMTP_USER` y `CUSTODY_SMTP_PASS`); sin él termina con código 1.

En hPanel (**Avanzado → Cron Jobs**) crea una tarea **Personalizada** con `/usr/bin/php <ruta absoluta>/alerts.php`, una vez al día en la mañana, y revisa la salida de la primera ejecución. Los administradores capturan su correo en **Admins**.

## Respaldo diario (cron)

`api/private/backup.php` guarda un SQL comprimido de la Base nueva y un zip de los PDF firmados en `api/private/respaldos/` y conserva los 14 más recientes. Se programa en hPanel como las otras tareas, con `/usr/bin/php <ruta absoluta>/backup.php`. Detalles y recuperación en [puesta-en-marcha.md](puesta-en-marcha.md).

## Comprobar migraciones en ambas bases

Las migraciones se importan a mano en phpMyAdmin, una vez por base. Para confirmar la 022 (firma de actas de devolución) y la 023 (envío de actas por correo), abre cada base en phpMyAdmin y ejecuta en la pestaña SQL:

```sql
SELECT TABLE_NAME FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME IN ('actas_devolucion_firmas', 'actas_devolucion_firma_asignaciones', 'actas_devolucion_correos');
```

- Tres filas: ambas migraciones están importadas.
- Sin `actas_devolucion_firmas` ni `actas_devolucion_firma_asignaciones`: falta la 022. Impórtala antes que la 023, que depende de ella.
- Sin `actas_devolucion_correos`: falta la 023.

Las dos usan `CREATE TABLE IF NOT EXISTS`, así que importarlas de nuevo no duplica nada. Mientras falten, la aplicación sigue funcionando y solo desactiva la firma por enlace y el envío de actas por correo.
