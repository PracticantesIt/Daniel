<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

/** Datos de una solicitud ya validada que comparten los controladores. */
final class RequestContext
{
    public readonly string $method;
    public readonly string $path;
    /** Usuario de la sesión, cuando el controlador la validó. Decide el aviso de renovación. */
    public ?array $user = null;

    /**
     * @param array<string,mixed> $body cuerpo JSON decodificado
     * @param array<string,string> $headers encabezados de la respuesta; los controladores agregan Set-Cookie
     */
    public function __construct(
        public readonly array $request,
        public readonly AuthRepository $repo,
        public readonly array $config,
        public readonly string $requestId,
        public readonly ?string $token,
        public readonly array $body,
        public readonly bool $signedUpload,
        public readonly bool $returnForm,
        public readonly bool $movementUpload,
        public readonly bool $generatedUpload,
        public array $headers,
    ) {
        $this->method = $request['method'];
        $this->path = $request['path'];
    }
}

/**
 * Valida origen, tipo de contenido y tamaño, y devuelve el cuerpo JSON decodificado
 * junto con el tipo de carga detectado para la ruta.
 *
 * @return array{body: array<string,mixed>, signedUpload: bool, returnForm: bool, movementUpload: bool, generatedUpload: bool}
 */
function readRequestBody(array $request, array $config): array
{
    $method = $request['method'];
    $path = $request['path'];
    $body = [];
    $movementUpload = $method === 'POST' && movementEvidencePath($path);
    $generatedUpload = $method === 'POST' && custodyPdfUploadPath($path);
    $signedUpload = $method === 'POST' && (signedUploadPath($path) || $movementUpload || $generatedUpload);
    $returnForm = false;
    if (!in_array($method, ['GET', 'HEAD', 'OPTIONS'], true)) {
        if (($request['headers']['origin'] ?? '') !== origin($config, $request)) { throw new HttpFailure(403, 'Origen de solicitud no permitido.'); }
        $contentType = strtolower(trim(explode(';', $request['headers']['content-type'] ?? '')[0]));
        $returnForm = $method === 'POST' && $contentType === 'multipart/form-data' && returnUploadPath($path);
        if (!$returnForm && $contentType !== ($signedUpload ? SIGNED_PDF_MIME : 'application/json')) {
            throw new HttpFailure(415, $signedUpload ? 'Selecciona un PDF.' : 'Se requiere contenido JSON.');
        }
        if (!$signedUpload && !$returnForm) {
            $maximumBody = match (true) {
                str_starts_with($path, '/assets/responsibles/') => 1048576,
                $path === '/equipment', str_starts_with($path, '/equipment/'),
                $path === '/knowledge', str_starts_with($path, '/knowledge/') => 131072,
                default => 16384,
            };
            if (strlen($request['body']) > $maximumBody) { throw new HttpFailure(413, 'La solicitud es demasiado grande.'); }
            try { $json = json_decode($request['body'], false, 32, JSON_THROW_ON_ERROR); }
            catch (\JsonException) { throw new HttpFailure(400, 'Solicitud JSON invalida.'); }
            if (!is_object($json)) { throw new HttpFailure(400, 'Solicitud JSON invalida.'); }
            $body = get_object_vars($json);
        }
    }
    return ['body' => $body, 'signedUpload' => $signedUpload, 'returnForm' => $returnForm,
        'movementUpload' => $movementUpload, 'generatedUpload' => $generatedUpload];
}

/** La ruta es $root o cuelga de ella. */
function underPath(string $path, string $root): bool { return $path === $root || str_starts_with($path, $root . '/'); }

/**
 * Tabla de rutas en orden de prioridad: gana la primera cuyo filtro acepta el método y la ruta.
 * El resguardo de un equipo (/equipment/{id}/custody) va antes que el resto de /equipment.
 *
 * @return list<array{callable(string,string):bool, callable(RequestContext):array}>
 */
function routes(): array
{
    return [
        [static fn(string $m, string $p): bool => $m === 'GET' && $p === '/health', healthController(...)],
        [static fn(string $m, string $p): bool => $m === 'POST' && preg_match('#^/confirmaciones(-acta)?/(revisar|documento|aceptar)$#D', $p) === 1,
            confirmationController(...)],
        [static fn(string $m, string $p): bool => $m === 'POST' && $p === '/auth/login', loginController(...)],
        [static fn(string $m, string $p): bool => underPath($p, '/prices') || underPath($p, '/custody')
            || preg_match('#^/equipment/[1-9][0-9]{0,19}/custody$#D', $p) === 1, custodyController(...)],
        [static fn(string $m, string $p): bool => underPath($p, '/catalogs'), catalogController(...)],
        [static fn(string $m, string $p): bool => underPath($p, '/assets'), assetController(...)],
        [static fn(string $m, string $p): bool => underPath($p, '/tracking'), trackingController(...)],
        [static fn(string $m, string $p): bool => underPath($p, '/counts'), countController(...)],
        [static fn(string $m, string $p): bool => underPath($p, '/history'), historyController(...)],
        [static fn(string $m, string $p): bool => underPath($p, '/knowledge'), knowledgeController(...)],
        [static fn(string $m, string $p): bool => $p === '/dashboard' || underPath($p, '/equipment'), equipmentController(...)],
        [static fn(string $m, string $p): bool => underPath($p, '/admins'), adminController(...)],
        [static fn(string $m, string $p): bool => ($m === 'GET' && $p === '/auth/me')
            || ($m === 'POST' && in_array($p, ['/auth/logout', '/auth/password'], true)), sessionController(...)],
    ];
}

/** @return array{int, mixed} */
function route(RequestContext $context): array
{
    foreach (routes() as [$matches, $controller]) {
        if ($matches($context->method, $context->path)) { return $controller($context); }
    }
    throw new HttpFailure(404, 'Recurso no encontrado.');
}

function handle(array $request, AuthRepository $repo, array $config, ?callable $logger = null): array
{
    $requestId = bin2hex(random_bytes(16));
    $headers = ['Content-Type' => 'application/json; charset=utf-8', 'Cache-Control' => 'no-store',
        'X-Request-Id' => $requestId, 'X-Content-Type-Options' => 'nosniff', 'X-Frame-Options' => 'DENY',
        'Content-Security-Policy' => "default-src 'none'; frame-ancestors 'none'", 'Referrer-Policy' => 'same-origin'];
    $context = null;
    try {
        ['body' => $body, 'signedUpload' => $signedUpload, 'returnForm' => $returnForm,
            'movementUpload' => $movementUpload, 'generatedUpload' => $generatedUpload] = readRequestBody($request, $config);
        if (!defined('PASSWORD_ARGON2ID')) { throw new \RuntimeException('ARGON2_UNAVAILABLE'); }
        $token = $request['cookies'][cookieName($config)] ?? null;
        if (!is_string($token) || !preg_match('/^[A-Za-z0-9_-]{43}$/D', $token)) { $token = null; }
        $context = new RequestContext($request, $repo, $config, $requestId, $token, $body,
            $signedUpload, $returnForm, $movementUpload, $generatedUpload, $headers);
        [$status, $payload] = route($context);
        $headers = $context->headers;
    } catch (HttpFailure $error) {
        if ($logger !== null && $error->status >= 500) {
            $logger(['requestId'=>$requestId,'code'=>(string)$error->getCode(),'type'=>get_class($error),'status'=>$error->status]);
        }
        $status = $error->status;
        $headers = array_merge($context?->headers ?? $headers, $error->headers);
        $payload = ['message' => $error->getMessage()];
    } catch (\Throwable $error) {
        if ($logger !== null) { $logger(['requestId' => $requestId, 'code' => (string) $error->getCode(), 'type' => get_class($error)]); }
        $status = 503;
        $headers = $context?->headers ?? $headers;
        $payload = ['message' => 'El servicio no está disponible temporalmente. Intenta nuevamente.', 'requestId' => $requestId];
    }
    if ($status >= 200 && $status < 300 && !empty($context?->user['renewal_due']) && !isset($headers['Set-Cookie'])) {
        $headers['X-Session-Renew'] = '1';
    }
    if ($payload instanceof DocumentDownload) {
        $headers['Content-Type'] = $payload->contentType;
        $headers['Content-Disposition'] = ($payload->inline ? 'inline' : 'attachment') . '; filename="'.$payload->filename.'"';
        $headers['Content-Length'] = (string)strlen($payload->bytes);
    }
    return ['status' => $status, 'headers' => $headers, 'body' => $payload];
}
