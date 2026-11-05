# Primera entrega: Admins y estructura modular

El módulo independiente **Admins** se abre en `#admins`. Solo las cuentas con rol `ADMIN` ven su acceso y pueden utilizar su API. El servidor vuelve a comprobar el rol en cada solicitud.

Funciones disponibles:

- Listado con búsqueda por usuario/correo, filtro de estado y páginas de 20 cuentas.
- Alta de administradores con contraseña inicial de entre 8 y 128 caracteres, protegida con Argon2id.
- Edición de usuario y correo, activación y desactivación.
- Revocación de sesiones al desactivar una cuenta.
- Protección contra desactivar la cuenta propia y contra cambios simultáneos sobre una misma cuenta.
- Auditoría con actor, datos anteriores y posteriores dentro de la misma transacción. No registra contraseñas, hashes ni tokens.

Las cuentas se desactivan para conservar sus referencias e historial. No se borran físicamente. Un usuario o correo duplicado devuelve un conflicto; no se modifica ni se asciende de rol automáticamente una cuenta existente.

Esta entrega usa las tablas `usuarios`, `roles`, `usuario_roles`, `sesiones_usuario` y `auditoria_eventos` ya importadas. **No requiere otro SQL**. La contraseña ni el estado de las cuentas existentes se cambian durante el despliegue.

## API

- `GET /api/admins?q=&state=all&page=1`: listar administradores.
- `POST /api/admins`: crear con `username`, `email` (texto o null), `active` (booleano) y `password`.
- `PATCH /api/admins/{id}`: editar con `username`, `email`, `active` y `version` obtenida del listado.

Las escrituras requieren sesión de administrador, origen autorizado, JSON y token CSRF. La API aplica un límite de escrituras por cuenta y rechaza campos adicionales. Si la versión cambió, hay que recargar y revisar los datos antes de volver a guardar.

## Tipos y carpetas

React se migró a TypeScript estricto. Las respuestas externas entran como `unknown` y se validan antes de convertirse en objetos de la aplicación.

- `client/src/modules/auth`: login.
- `client/src/modules/admins`: API, lista y formulario de administradores.
- `client/src/shared`: tipos, cliente HTTP, controles y registro de secciones.
- `api/private/src/Admins.php`: DTO con propiedades tipadas, contratos y persistencia de Admins.

Los IDs de la base son `BIGINT UNSIGNED`, cuyo máximo supera los enteros seguros de JavaScript y los enteros con signo de PHP. Se conservan como cadenas decimales validadas: `EntityId` en TypeScript y `UserId` en PHP. Las páginas, cantidades e IDs pequeños de rol usan enteros; el estado activo usa booleanos. No se convierten los IDs grandes a `number`.

`npm run typecheck` comprueba los tipos. Tanto `npm test` como `npm run build` ejecutan esta comprobación; CI además prueba las operaciones contra una base MariaDB efímera llamada `inventario_test`.

## Próximas entregas

La navegación ya reserva secciones independientes para Laptops, PCs, Teléfonos, Otros dispositivos, Histórico, Configuraciones y Bases de conocimiento. Cada una usará la misma presentación de listas, filtros, formularios y estados. Sus operaciones aún no están habilitadas.

El siguiente módulo propuesto es **Laptops**: consulta, alta, edición, asignación e historial, con identificación única por serial y actualización del equipo existente cuando corresponda.
