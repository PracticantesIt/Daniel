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
