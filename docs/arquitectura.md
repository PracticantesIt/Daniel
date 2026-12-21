# Arquitectura

Inventario IT es una aplicación de una sola página (React) que consume una API JSON (PHP) sobre MariaDB. Se publica como archivos estáticos más PHP en un hosting compartido; no requiere Node.js en el servidor.

```text
Navegador ── React (client/) ── fetch + cookie + CSRF ──▶ api/index.php ──▶ Inventory\handle()
                                                                              │
                                                  DatabaseRepository (traits por dominio)
                                                                              │
                                                       MariaDB: Base vieja  |  Base nueva
```

## Estructura del repositorio

| Carpeta | Contenido |
|---|---|
| `client/src/App.tsx` | Estructura de la aplicación: sesión, menú, cambio de módulo y carga diferida de páginas con precarga. |
| `client/src/modules/<dominio>/` | Una carpeta por área funcional: `admins`, `assets` (activos, licencias, devoluciones, resguardos), `auth`, `catalogs`, `equipment`, `history`, `knowledge`. |
| `client/src/shared/` | Código común: cliente de la API, estado de sesión, selector de base, componentes de interfaz, generación de PDF, etiquetas QR y Zebra, y el ayudante (`FloatingAssistant.tsx` y sus partes). Los minijuegos Pacman y Snake, con sus motores y estilos, están en `shared/arcade/`. |
| `client/src/styles/` | Hojas globales por capa: `tokens.css`, `base.css` (reset y login), `components.css` (espacio de trabajo y controles) y `theme.css` (modo oscuro y superficies de vidrio). |
| `client/src/*.css` | `modules.css` (estilos de los módulos), `catalog-choice.css` y `clippy.css` (ayudante). Los minijuegos y los módulos de activos tienen CSS propio junto a su código. |
| `api/index.php` | Entrada HTTP. Carga la configuración privada, elige la base (vieja o nueva), arma la solicitud y escribe la respuesta. |
| `api/private/src/` | Lógica PHP, un archivo por dominio. Acceso HTTP denegado por `.htaccess`. |
| `api/private/templates/` | Plantillas JSON y manifiestos de los PDF de resguardo (cómputo y celular). |
| `database/migrations/` | Esquema numerado e incremental. |
| `database/seeds/` | Catálogos importados del programa anterior. |
| `scripts/` | Compilación, despliegue FTPS, arranque de desarrollo, mantenimiento y generación del esquema de Base nueva. |
| `tests/` | Pruebas PHP (con MariaDB de prueba) y Node (renderizado, exportación, despliegue). |
| `docs/` | Documentación; empieza por el [índice](README.md). |

## Frontend

- **Navegación:** por hash (`#admins`, etc.). `shared/modules.ts` define las secciones.
- **Carga diferida:** cada página pesada se importa con `lazy` y se precarga antes de abrir la sección (`createPagePreloader` y `preloadSection` en `App.tsx`).
- **Cliente de la API:** `shared/api.ts` añade el token CSRF, aplica un tiempo máximo de 20 s y traduce errores a `ApiError`. La ruta cambia entre `api/` y `api/nueva/` según la base elegida (`shared/inventoryDatabase.ts`).
- **Componentes y hooks:** las páginas grandes separan el estado y las llamadas a la API en hooks `use*.ts` y la presentación en subcomponentes de la misma carpeta. Por ejemplo, `EquipmentPage.tsx` usa `useEquipmentList.ts` (búsqueda, página, disponibles, exportación) y `EquipmentEditor.tsx` usa `useEquipmentForm.ts`, `useResponsibleLookup.ts` y `useDestinationChoices.ts`. Sigue ese patrón cuando un componente crezca.
- **Modelos:** los archivos `*Model.ts` contienen tipos y reglas de cada módulo; los `*Pdf.ts` y `shared/pdf*.ts` generan documentos en el navegador con `pdf-lib`.
- **Estilos:** `styles/tokens.css` define la marca (`--blue`, `--navy`), las superficies `--ui-*`, el foco (`--focus-ring-color`), las alturas de control (`--control-height`, `--control-height-sm`), `--disabled-opacity` y las escalas `--radius-*`, `--text-*` y `--space-*`. Usa esas variables en estilos nuevos en lugar de valores sueltos.
- **Orden de carga:** `modules.css` llega primero porque lo importa `App.tsx`; después van las hojas de `main.tsx` en su orden. Con especificidad igual gana la última, así que mover reglas entre hojas puede cambiar estilos: compara el estilo calculado antes y después.
- **Temas:** modo claro/oscuro con `styles/theme.css` y `public/theme.js`; densidad de tablas guardada en el navegador. Las reglas oscuras usan listas `:is()` cuya especificidad es la del selector más específico: al quitar uno, verifica que no baje.

## Backend

- **Punto de entrada:** `api/index.php` construye un arreglo `$request` y llama a `Inventory\handle()`, que devuelve estado, cabeceras y cuerpo.
- **Enrutador:** `Router.php` contiene `Inventory\handle()`. Primero `readRequestBody()` valida origen, tipo de contenido y tamaño, y decodifica el JSON. Después `routes()` recorre la tabla de rutas en orden y llama al primer controlador que acepta el método y la ruta. Una ruta nueva se agrega a esa tabla, cuidando el orden: `/equipment/{id}/custody` va antes que el resto de `/equipment`.
- **Controladores:** `Controllers.php` tiene uno por dominio (`assetController`, `equipmentController`, `adminController`, …). Cada uno valida la sesión con `requireSession()`, los permisos con `isEditor()`, el token CSRF con `requireCsrf()` (en `Auth.php`) y aplica el límite de escrituras antes de delegar en el manejador del dominio. Reciben un `RequestContext` y devuelven `[estado, cuerpo]`.
- **Repositorio:** `Repository.php` declara `DatabaseRepository`, que implementa una interfaz por dominio (`AdminRepository`, `EquipmentRepository`, `AssetRepository`, `CustodyRepository`, `HistoryRepository`, `KnowledgeRepository`, `LicenseRepository`, …) y compone su código con traits (`ManagesEquipment`, `ManagesAssets`, `ManagesCustody`, …). Los dominios grandes reparten su trait en otros más pequeños que el principal incluye con `use`: consultas (`QueriesEquipment`, `ListsAssets`, `QueriesLicenses`), escrituras auxiliares (`AssignsEquipment`, `ManagesAssetMovements`) y la entrada validada (`EquipmentInputs.php`, `AssetInputs.php`, `LicenseInputs.php`). Las rutas y la validación de cada dominio quedan en funciones `handle*()`, como `handleAssetReturns()` en `AssetReturnRoutes.php`.
- **Verificar una división:** al mover métodos entre traits, compara con `ReflectionClass` el texto de cada método de `DatabaseRepository` antes y después; debe ser idéntico.
- **Dos bases:** `InventoryDatabase.php` decide por la ruta si la solicitud usa la Base vieja (`/api/...`) o la Base nueva (`/api/nueva/...`) y carga la configuración correspondiente. Ver [bases-inventario.md](bases-inventario.md).
- **Compatibilidad:** el hosting ejecuta PHP 8.1; no uses sintaxis posterior (`readonly class`, tipos DNF, etc.). CI prueba con 8.1.
- **Auditoría:** cada cambio y su registro de auditoría se escriben en la misma transacción.

## Convenciones

- **Commits** en español, en modo imperativo breve (`Agrega…`, `Corrige…`). Está indicado en `AGENTS.md`.
- **Migraciones:** numeración consecutiva de tres dígitos, nunca se editan una vez importadas. La **012 no existe** a propósito: la 013 se documenta como independiente de ella.
- **Despliegue:** un push a `main` ejecuta pruebas, compila y publica. Si las pruebas o la compilación fallan, no se publica. Ver [despliegue.md](despliegue.md).
- **TypeScript estricto** y PHP con `declare(strict_types=1)`.

## Puntos a mejorar conocidos

Medidas tomadas el 18 de diciembre de 2026, para orientar el trabajo de refactorización:

- Sesión (21 de diciembre de 2026): `findSession()` obtiene usuario y roles en una sola consulta y solo escribe `ultima_actividad_en` cuando pasó más de un minuto (`SESSION_ACTIVITY_SECONDS`), para que las solicitudes simultáneas de una pantalla no compitan por la misma fila.
- Resumen de equipos: `dashboard()` devuelve `assigned` y `review`, que se traslapan en los equipos en mantenimiento con responsable; `assignedReview` cuenta ese traslape. Quien repita el reparto por etapas debe usar `lifecycleStages()` y no sumar `assigned + review` directamente.
- PHP (fase 4 terminada el 18 de diciembre de 2026): `handle()` pasó a una tabla de rutas con un controlador por dominio, y se dividieron `Assets.php` (de 829 a 314 líneas), `Equipment.php` (742 a 263), `Licenses.php` (525 a 289) y `AssetReturns.php` (466 a 340). Los archivos más grandes rondan las 340 líneas. Los traits siguen mezclando reglas y SQL; separar repositorios de servicios sería el siguiente paso.
- Componentes React (fase 3 terminada el 18 de diciembre de 2026): se dividieron `EquipmentEditor.tsx` (de 726 a 139 líneas), `EquipmentPage.tsx` (662 a 333), `AssetAuditViews.tsx` (en `AssetTraceView.tsx` y `SignedCustodySection.tsx`), `FloatingAssistant.tsx` (418 a 214) y `CatalogsPage.tsx` (405 a 249). Los archivos más grandes que quedan rondan las 380 líneas (`AssetDepartures.tsx`, `PricesPanel.tsx`, `HistoryPage.tsx`).
- CSS (fase 2 terminada el 18 de diciembre de 2026): 3,322 líneas en 16 archivos. Radios, azules claros, foco, alturas de control y estados hover/deshabilitado ya usan tokens; se eliminó el CSS de 37 clases sin uso. El rediseño agregó `styles/rediseno.css` (364 líneas) sobre las capas anteriores. Pendiente: `modules.css` (919) y `styles/components.css` (972) siguen siendo grandes, `components.css` define varias veces los mismos selectores (por ejemplo `.workspace .nav-group a`) y gana el último, y muchas reglas oscuras de `styles/theme.css` se podrían sustituir por variables en los propios componentes.
