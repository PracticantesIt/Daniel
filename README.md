# GRAMMER · Inventario IT

Proyecto React + Node.js + MariaDB. Fase 2: inicio de sesión, sesión persistente revocable, cierre de sesión y cambio de contraseña. La interfaz usa el logo original, azul y blanco. El CRUD de equipos corresponde a la fase 3.

## 1. Abrir el proyecto

La carpeta reutilizada es:

    C:\Users\extern.daniel.zamora\OneDrive - GRAMMER AG\Desktop\Daniel

Abre esa carpeta en VS Code y usa su terminal. Se conserva el repositorio Git y su remoto original. El código PHP anterior fue retirado del repositorio de trabajo y respaldado fuera de él.

Necesitas Node.js 22.13 o posterior, con npm. Comprueba:

    node --version
    npm --version

Si no está instalado, utiliza una versión LTS compatible desde https://nodejs.org/en/download/.

## 2. Base de datos

Las migraciones 001 y 002 ya se importaron en `u909553968_inventarioIt`, MariaDB 11.8.9. **No las vuelvas a importar.** La segunda añadió sesiones_usuario y auth_limites: hay 23 tablas y la vista original. No crea contraseñas predeterminadas.

## 3. Configurar el entorno local

    npm ci
    node scripts/setup-env.js

El segundo comando crea .env si no existe, con una clave de sesión aleatoria. Si ya existe, lo conserva. Abre .env en VS Code y completa DB_HOST, DB_PORT, DB_USER, DB_PASS y DB_NAME con tus datos privados. No los pegues en el chat, no los subas a Git y no publiques .env.

Para conectarte desde tu PC a la base de Hostinger necesitas el host remoto indicado por Hostinger, autorizar tu IP y disponer de TLS con un certificado válido (DB_SSL=true). Si necesitas una CA específica, usa DB_SSL_CA con la ruta al certificado. No desactives la validación de certificados. Otra opción es un túnel privado autorizado y conexión local. 127.0.0.1 desde tu PC apunta a tu PC, no a Hostinger.

Para pruebas locales completas puedes usar una MariaDB local separada, importando allí 001 y 002; no mezclarla con la base de Hostinger. El proyecto no instala ni inicia un motor de base de datos.

Configuración local del sitio:

    APP_ORIGIN=http://localhost:5173
    APP_BASE_PATH=/Daniel/inventarioIt/
    NODE_ENV=development

APP_ORIGIN es el origen exacto sin barra final. Si abres 127.0.0.1 en vez de localhost, debes cambiarlo para coincidir. No uses comodines. APP_BASE_PATH debe comenzar y terminar con /.

Comprueba la conexión y las tablas:

    npm run db:check

## 4. Crear el primer administrador

    npm run admin:create

El comando pide usuario, correo opcional y contraseña oculta con confirmación. Exige 15–128 caracteres, genera Argon2id y crea cuenta, rol ADMIN y evento de auditoría dentro de una transacción. No sobrescribe usuarios existentes ni imprime la contraseña o su hash.

La cuenta de base utilizada para este paso necesita INSERT en usuarios y usuario_roles, SELECT en roles e INSERT en auditoria_eventos. Después configura una cuenta de ejecución con permisos mínimos para la API; no otorgar permisos de migración a esa cuenta si el plan permite separarlos. La API no contiene un endpoint público de registro.

## 5. Ejecutar desde VS Code

    npm run dev

Abre:

    http://localhost:5173/Daniel/inventarioIt/

Vite sirve React; las llamadas a /Daniel/inventarioIt/api se envían a Node.js en el puerto 3001. La API solo arranca si la configuración y las tablas de autenticación están disponibles. Sin base configurada, el login no funciona; no existe un modo de acceso simulado.

Usa la cuenta creada en el paso 4. Después del login aparece Mi cuenta, con cambio de contraseña y cierre de sesión.

## 6. Verificaciones

    npm test
    npm run build

Las pruebas HTTP usan un repositorio de prueba en memoria y el algoritmo Argon2id real. Comprueban acceso, cookies, CSRF, origen, revocación, cambio de contraseña, límites y manejo de errores. No prueban por sí solas la ejecución del SQL en MariaDB: la conexión y el flujo completo contra tu base se verifican con db:check y un inicio de sesión real.

Para servir también React desde Node.js:

    npm run build
    npm start

En ese caso APP_ORIGIN debe coincidir con el origen que abres (por ejemplo http://localhost:3001 en local). APP_BASE_PATH debe coincidir en la compilación y el servidor.

## 7. Despliegue en Hostinger

Se usa el dominio existente **grammermx.com** y la carpeta indicada en el administrador de archivos de Hostinger:

- Carpeta de destino: `/public_html/Daniel/inventarioIt/`.
- Dirección pública: `https://grammermx.com/Daniel/inventarioIt/`.
- Ruta base de React y del servidor: `/Daniel/inventarioIt/`.

Cada push a `main` ejecuta `.github/workflows/deploy.yml`: instala dependencias, ejecuta las pruebas, compila React y sube el contenido de `dist/` por FTPS a esa carpeta. No necesita una variable adicional para habilitar la publicación ni configurar el dominio en el workflow: utiliza el servidor FTP de los secretos existentes.

El workflow utiliza los secretos existentes `FTP_SERVER`, `FTP_USERNAME` y `FTP_PASSWORD`. El servidor debe admitir FTPS con un certificado válido. El destino es relativo a la raíz visible de esa cuenta FTP; si está restringida a otra carpeta, habrá que ajustar `server-dir` según la ruta que reporte el servidor.

Vite incluye `.htaccess`, que permite las rutas de React dentro de `/Daniel/inventarioIt/`, da prioridad a `index.html` y evita devolver el HTML para peticiones a la API. El despliegue no borra archivos remotos ajenos a su propio registro de sincronización.

Los secretos `DB_HOST`, `DB_USER`, `DB_PASS` y `DB_NAME` se conservan en GitHub. No se incorporan al JavaScript del navegador ni se escribe un `.env` público. Subir por FTP publica la interfaz; **el login necesita que el backend Node.js esté ejecutándose y conectado a MariaDB**. Esto sigue pendiente de configurar y verificar en el hosting existente.

La API debe estar disponible bajo `https://grammermx.com/Daniel/inventarioIt/api`. Su configuración de producción será `APP_ORIGIN=https://grammermx.com`, `APP_BASE_PATH=/Daniel/inventarioIt/`, `NODE_ENV=production`, las variables privadas de base de datos y `SESSION_SECRET`. El proceso se inicia con `npm start`; `PORT` y los proxies de confianza dependen del entorno que lo ejecute. El FTP no inicia ese proceso.

## Seguridad aplicada

- Argon2id, memoria 64 MiB, tres iteraciones y paralelismo 1. La biblioteca genera la sal.
- Contraseñas nunca en logs, SQL de migración o respuestas.
- Cookies HttpOnly, SameSite=Strict y Secure en producción; sin token en localStorage.
- Tokens aleatorios de 256 bits: en base se conserva únicamente SHA-256 del token.
- Sesiones con vencimiento absoluto de 8 horas y 30 minutos de inactividad. Revocación en logout y de todas las sesiones al cambiar la contraseña.
- CSRF ligado a la sesión para cambios autenticados; Origin exacto y JSON también protegen el login.
- Consultas parametrizadas, validación en servidor y transacciones para cambios de autenticación con auditoría.
- Rate limiting persistente: 10 solicitudes por usuario y 30 por IP cada ventana fija de 15 minutos; cambio de contraseña, 5 por cuenta. Considerar los límites de una IP corporativa compartida al ajustar estos valores.
- Errores de credenciales genéricos y hash ficticio para usuarios inexistentes.
- Helmet, CSP, sin caché de API y sin exposición de SQL en errores.
- Eventos de auditoría: login correcto/fallido, logout, cambio de contraseña y creación administrativa. Nunca contienen el hash de contraseña ni tokens.
- Limpieza de sesiones antiguas y contadores cada hora mientras la API corre; también disponible con npm run sessions:clean.
- Un solo origen para frontend y API, sin CORS abierto.

Los roles se devuelven desde la base. El CRUD todavía no tiene endpoints: las autorizaciones específicas ADMIN/TECNICO/LECTOR se aplicarán en cada operación de la fase 3. Recuperación de contraseña por correo y MFA no están implementados; la pantalla remite al administrador de IT.

## Estructura

    client/                 Interfaz React y logo
    server/                 API, configuración, seguridad y repositorio SQL
    scripts/                Configuración local, administrador y comprobación
    database/migrations/    001 existente y 002 nueva
    tests/                  Pruebas HTTP de autenticación
    .github/workflows/       Pruebas y publicación automática por FTPS
    .env.example            Plantilla sin credenciales
    .env                    Datos privados locales, ignorados por Git

Fuentes de referencia: [Argon2id / OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [CSRF / OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html), [Node.js en Hostinger](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/), [FTP Deploy Action](https://github.com/SamKirkland/FTP-Deploy-Action).
