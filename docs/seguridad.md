# Seguridad

## Seguridad

- Argon2id: 64 MiB, tres iteraciones y paralelismo uno. No hay contraseñas predeterminadas en el código.
- Cookie HttpOnly, SameSite=Strict y Secure en producción, limitada a `/Daniel/inventarioIt/`.
- Tokens aleatorios de 256 bits; MariaDB conserva únicamente su hash SHA-256.
- La sesión persiste al cerrar el navegador. La cookie y su registro en MariaDB tienen una vigencia renovable de 400 días. Al abrir el inventario se renuevan juntos. En una pestaña abierta, la primera consulta correcta que detecta que pasó un día desde la última renovación solicita otra. El cierre manual, el cambio de contraseña y la desactivación de la cuenta revocan el acceso. La última actividad se registra como máximo una vez por minuto, de modo que el límite de 30 minutos de inactividad tiene esa tolerancia.
- CSRF ligado a la sesión; origen exacto para cambios, sin CORS abierto ni dependencia de cabeceras de proxy no confiables.
- PDO con consultas preparadas nativas; operaciones de autenticación y auditoría dentro de transacciones.
- Contadores persistentes por usuario e IP; no se guardan esos identificadores en claro en los contadores.
- Respuestas genéricas de credenciales y errores sin SQL, contraseñas ni tokens.
- La creación inicial ya se realizó por administración de base; no existe registro público.

La limpieza de sesiones antiguas y contadores de ambas bases está en `api/private/maintenance.php`, que solo se ejecuta por CLI y se publica con cada deploy. Los pasos para programarla con un cron de Hostinger están en [despliegue.md](despliegue.md#limpieza-programada-cron). La caducidad de sesiones se aplica aunque no se haya ejecutado la limpieza.

Referencias: [PHP password_hash](https://www.php.net/manual/en/function.password-hash.php), [PHP password_verify](https://www.php.net/manual/en/function.password-verify.php), [PDO](https://www.php.net/manual/en/class.pdo.php), [FTP Deploy Action](https://github.com/SamKirkland/FTP-Deploy-Action).
