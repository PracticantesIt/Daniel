<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
define('INVENTARIO_BOOTSTRAPPED', true);
require dirname(__DIR__) . '/api/private/src/Repository.php';
try {
    $config = require dirname(__DIR__) . '/api/private/config.php';
    $repository = new Inventory\DatabaseRepository($config['db']);
    $repository->cleanup();
    echo "Sesiones vencidas y contadores antiguos eliminados.\n";
} catch (Throwable $error) { fwrite(STDERR, 'No se pudo completar: ' . $error->getCode() . "\n"); exit(1); }
