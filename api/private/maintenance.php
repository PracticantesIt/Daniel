<?php
// Limpieza programada: borra sesiones vencidas o revocadas hace más de 7 días y contadores
// de intentos antiguos en Base vieja y, si está configurada, en Base nueva.
// Solo se ejecuta por CLI (cron de Hostinger); la carpeta private niega el acceso HTTP.
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
define('INVENTARIO_BOOTSTRAPPED', true);
require __DIR__ . '/src/Repository.php';
require __DIR__ . '/src/Auth.php';
require __DIR__ . '/src/InventoryDatabase.php';

$failed = false;
try {
    $old = require __DIR__ . '/config.php';
    (new Inventory\DatabaseRepository($old['db']))->cleanup();
    echo "Base vieja: sesiones vencidas y contadores antiguos eliminados.\n";
} catch (Throwable $error) {
    fwrite(STDERR, 'Base vieja: no se pudo completar (' . get_class($error) . ' ' . $error->getCode() . ").\n");
    exit(1);
}
if (is_file(__DIR__ . '/config-nueva.php')) {
    try {
        // Usa la misma validación que la API: base y usuario propios, distintos de Base vieja.
        [, $new] = Inventory\inventoryDatabase('/nueva/', $old, static fn() => require __DIR__ . '/config-nueva.php');
        (new Inventory\DatabaseRepository($new['db']))->cleanup();
        echo "Base nueva: sesiones vencidas y contadores antiguos eliminados.\n";
    } catch (Throwable $error) {
        fwrite(STDERR, 'Base nueva: no se pudo completar (' . get_class($error) . ' ' . $error->getCode() . ").\n");
        $failed = true;
    }
} else {
    echo "Base nueva: sin configuración, se omite.\n";
}
exit($failed ? 1 : 0);
