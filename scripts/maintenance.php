<?php
// Limpieza local con la configuración privada del repositorio. En el hosting se usa
// api/private/maintenance.php directamente desde el cron.
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require dirname(__DIR__) . '/api/private/maintenance.php';
