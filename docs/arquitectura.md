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
| `client/src/shared/` | Código común: cliente de la API, estado de sesión, selector de base, componentes de interfaz, generación de PDF, etiquetas QR y Zebra, y los extras (ayudante, Pacman, Snake). |
| `client/src/*.css` | Hojas de estilo globales; los módulos de activos tienen CSS propio junto a su código. |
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
- **Modelos:** los archivos `*Model.ts` contienen tipos y reglas de cada módulo; los `*Pdf.ts` y `shared/pdf*.ts` generan documentos en el navegador con `pdf-lib`.
- **Estilos:** `tokens.css` se importa primero y define la marca (`--blue`, `--navy`), las superficies `--ui-*` y las escalas `--radius-*`, `--text-*` y `--space-*`. Usa esas variables en estilos nuevos en lugar de valores sueltos.
- **Temas:** modo claro/oscuro con `theme.css` y `public/theme.js`; densidad de tablas guardada en el navegador.

## Backend

- **Punto de entrada:** `api/index.php` construye un arreglo `$request` y llama a `Inventory\handle()`, que devuelve estado, cabeceras y cuerpo.
- **Despachador:** `Inventory\handle()` vive en `Auth.php` y resuelve todas las rutas con una cadena `if/elseif`. Antes, `readRequestBody()` valida origen, tipo de contenido y tamaño, y decodifica el JSON; después se validan sesión y CSRF.
- **Repositorio:** `Repository.php` declara `DatabaseRepository`, que implementa una interfaz por dominio (`AdminRepository`, `EquipmentRepository`, `AssetRepository`, `CustodyRepository`, `HistoryRepository`, `KnowledgeRepository`, `LicenseRepository`, …) y compone su código con traits (`ManagesEquipment`, `ManagesAssets`, `ManagesCustody`, …).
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

- `Inventory\handle()` concentra rutas, validación de entrada y respuestas en `Auth.php` (308 líneas), que además depende de funciones de todos los dominios. Conviene separar un router de tabla de rutas y un controlador por dominio.
- Clases PHP grandes: `Assets.php` (829 líneas), `Equipment.php` (742), `Licenses.php` (525) y `AssetReturns.php` (466) mezclan validación, reglas y SQL.
- Componentes React grandes: `EquipmentEditor.tsx` (726 líneas), `EquipmentPage.tsx` (662), `AssetAuditViews.tsx` (435) y `FloatingAssistant.tsx` (418).
- Hay unas 3,450 líneas de CSS en 17 archivos, con `modules.css` (1,003) como el mayor. Los tokens ya están en `tokens.css`, pero la mayoría de las reglas todavía usan valores sueltos (radios de 6 a 20 px y variantes casi iguales de azul claro).
