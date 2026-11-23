# GRAMMER · Inventario IT

React + PHP + MariaDB para el hosting y el deploy FTP existentes. Login, sesiones revocables y modulo independiente de Admins para altas, edicion y activacion de administradores. React usa TypeScript estricto. La navegacion reserva las siete secciones del inventario; sus CRUD se desarrollaran en entregas posteriores. Consulta [la guia de Admins](docs/admins.md).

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

## Desarrollo en VS Code

Requisitos: Node.js 22.13+ con npm y PHP 8.3+ con PDO MySQL y Argon2id.

```powershell
npm ci
node scripts/setup-env.js
```

Para pruebas locales completas, completa el `.env` privado con una base de desarrollo. Si PHP no está en PATH, establece `PHP_BINARY` con la ruta de `php.exe`. Los secretos de GitHub no se descargan a tu PC. Desde tu PC, `127.0.0.1` apunta a tu equipo; una base remota necesita acceso autorizado y TLS verificado (`DB_SSL=true` y `DB_SSL_CA`) o un túnel privado.

```powershell
npm run dev
```

React se sirve en `http://localhost:5173/Daniel/inventarioIt/` y Vite envía las llamadas API a PHP en `127.0.0.1:3001`. `npm run dev:web` permite revisar solo la interfaz sin conexión local a la base.

```powershell
npm test
npm run build
```

La compilación local incluye el código PHP pero no credenciales. `npm run deploy:config` genera la configuración privada a partir de variables de entorno; el workflow se encarga de ese paso con GitHub Secrets.

## Verificación

Las pruebas cubren interoperabilidad Argon2id con Node, cookies, CSRF, origen, revocación, cambios de contraseña, límites, errores y configuración privada. CI verifica en MariaDB la reanudación tras meses de inactividad, la renovación de sesiones, la auditoría, las transacciones y las consultas parametrizadas. Utiliza la base efímera `inventario_test`.

Después del deploy se comprueba el login real con la cuenta existente y se verifica que la carpeta privada no sea accesible por HTTP. Un resultado local correcto no demuestra por sí solo que el deploy o la conexión de Hostinger hayan terminado.

## Seguridad

- Argon2id: 64 MiB, tres iteraciones y paralelismo uno. No hay contraseñas predeterminadas en el código.
- Cookie HttpOnly, SameSite=Strict y Secure en producción, limitada a `/Daniel/inventarioIt/`.
- Tokens aleatorios de 256 bits; MariaDB conserva únicamente su hash SHA-256.
- La sesión persiste al cerrar el navegador. La cookie y su registro en MariaDB tienen una vigencia renovable de 400 días. Al abrir el inventario se renuevan juntos. En una pestaña abierta, la primera consulta correcta que detecta que pasó un día desde la última renovación solicita otra. El cierre manual, el cambio de contraseña y la desactivación de la cuenta revocan el acceso.
- CSRF ligado a la sesión; origen exacto para cambios, sin CORS abierto ni dependencia de cabeceras de proxy no confiables.
- PDO con consultas preparadas nativas; operaciones de autenticación y auditoría dentro de transacciones.
- Contadores persistentes por usuario e IP; no se guardan esos identificadores en claro en los contadores.
- Respuestas genéricas de credenciales y errores sin SQL, contraseñas ni tokens.
- La creación inicial ya se realizó por administración de base; no existe registro público.

La limpieza de sesiones antiguas y contadores puede ejecutarse desde CLI con `php scripts/maintenance.php` usando una configuración privada local. En el hosting se puede programar esa limpieza con una tarea PHP protegida o una tarea CLI; todavía no se ha creado un cron. La caducidad de sesiones se aplica aunque no se haya ejecutado la limpieza.

## Archivos

- `client/`: React, estilos y logo original.
- `api/index.php`: entrada HTTP de la API.
- `api/private/src/`: autenticación y acceso a datos.
- `api/private/config.php`: configuración local privada, ignorada por Git.
- `scripts/`: compilación, configuración, desarrollo y mantenimiento.
- `tests/`: pruebas PHP y Node, más integración con MariaDB.
- `database/migrations/`: esquema ya importado; no contiene la cuenta ni su contraseña.

Referencias: [PHP password_hash](https://www.php.net/manual/en/function.password-hash.php), [PHP password_verify](https://www.php.net/manual/en/function.password-verify.php), [PDO](https://www.php.net/manual/en/class.pdo.php), [FTP Deploy Action](https://github.com/SamKirkland/FTP-Deploy-Action).
