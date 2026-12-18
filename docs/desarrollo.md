# Desarrollo local y pruebas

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
