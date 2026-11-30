<?php
declare(strict_types=1);
ini_set('display_errors', '0');
define('INVENTARIO_BOOTSTRAPPED', true);

try {
    require __DIR__ . '/private/src/Repository.php';
    require __DIR__ . '/private/src/Auth.php';
    if (!is_file(__DIR__ . '/private/config.php')) { throw new RuntimeException('CONFIG_NOT_PRESENT'); }
    $config = require __DIR__ . '/private/config.php';
    if (!is_array($config) || strlen($config['session_secret'] ?? '') < 48 ||
        !preg_match('#^/(?:[a-zA-Z0-9_-]+/)*$#D', $config['base_path'] ?? '')) { throw new RuntimeException('CONFIG'); }
    $urlPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
    $prefix = $config['base_path'] . 'api';
    $route = is_string($urlPath) && str_starts_with($urlPath, $prefix . '/') ? substr($urlPath, strlen($prefix)) : '';
    $upload = ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST'
        && (Inventory\signedUploadPath($route) || Inventory\movementEvidencePath($route));
    $input = $upload ? false : fopen('php://input', 'rb');
    $request = ['method' => $_SERVER['REQUEST_METHOD'] ?? 'GET', 'path' => $route, 'host' => $_SERVER['HTTP_HOST'] ?? '',
        'ip' => $_SERVER['REMOTE_ADDR'] ?? 'unknown', 'cookies' => $_COOKIE, 'query' => $_GET,
        'body' => $input === false ? '' : stream_get_contents($input, 131073),
        'readUpload' => $upload ? static function (): string {
            $input = fopen('php://input','rb');
            if (!$input) { throw new RuntimeException('PDF_INPUT'); }
            try { return stream_get_contents($input, Inventory\SIGNED_PDF_LIMIT + 1); }
            finally { fclose($input); }
        } : null,
        'headers' => ['origin' => $_SERVER['HTTP_ORIGIN'] ?? '', 'content-type' => $_SERVER['CONTENT_TYPE'] ?? '', 'x-csrf-token' => $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '']];
    if (is_resource($input)) { fclose($input); }
    $response = Inventory\handle($request, new Inventory\DatabaseRepository($config['db']), $config,
        static fn(array $event) => error_log('Inventario API ' . json_encode($event)));
    http_response_code($response['status']);
    foreach ($response['headers'] as $name => $value) { header($name . ': ' . $value); }
    if ($response['body'] instanceof Inventory\DocumentDownload) { echo $response['body']->bytes; }
    elseif ($response['body'] !== null) { echo json_encode($response['body'], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR); }
} catch (Throwable $error) {
    error_log('Inventario bootstrap ' . get_class($error) . ' ' . $error->getCode());
    http_response_code(503);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo '{"message":"El servicio no esta disponible temporalmente. Intenta nuevamente."}';
}
