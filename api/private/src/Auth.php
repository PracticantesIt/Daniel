<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

final class HttpFailure extends \RuntimeException
{
    public function __construct(public int $status, string $message, public array $headers = []) { parent::__construct($message); }
}
const SESSION_COOKIE_DAYS = 400;

function base64url(string $value): string { return rtrim(strtr(base64_encode($value), '+/', '-_'), '='); }
function publicUser(array $user): array { return ['id' => (string) $user['id'], 'nombre_usuario' => $user['nombre_usuario'], 'roles' => $user['roles'] ?? []]; }
function validPassword(mixed $value): bool
{
    if (!is_string($value) || strlen($value) > 512) { return false; }
    $length = preg_match_all('/./us', $value);
    return $length !== false && $length >= 8 && $length <= 128;
}
function createPassword(string $password): string
{
    return password_hash($password, PASSWORD_ARGON2ID, ['memory_cost' => 65536, 'time_cost' => 3, 'threads' => 1]);
}
function csrf(array $config, string $token): string { return base64url(hash_hmac('sha256', $token, $config['session_secret'], true)); }
function cookieName(array $config): string
{
    $name = $config['production'] ? '__Secure-grammer_session' : 'grammer_session';
    return ($config['database_key'] ?? '') === 'nueva' ? $name . '_nueva' : $name;
}
function cookieHeader(array $config, string $token, bool $clear = false): string
{
    return cookieName($config) . '=' . $token . '; Path=' . ($config['cookie_path'] ?? $config['base_path']) . '; Max-Age=' . ($clear ? 0 : SESSION_COOKIE_DAYS * 86400)
        . ($clear ? '; Expires=Thu, 01 Jan 1970 00:00:00 GMT' : '')
        . ($config['production'] ? '; Secure' : '') . '; HttpOnly; SameSite=Strict';
}
function origin(array $config, array $request): string
{
    if (!empty($config['origin'])) { return $config['origin']; }
    $host = $request['host'] ?? '';
    if (!is_string($host) || !preg_match('/^(?:[a-zA-Z0-9.-]+|\[[a-fA-F0-9:]+\])(?::[0-9]{1,5})?$/D', $host)) {
        throw new HttpFailure(400, 'Solicitud invalida.');
    }
    return ($config['production'] ? 'https://' : 'http://') . $host;
}
function limit(AuthRepository $repo, array $config, string $scope, string $value, int $maximum): void
{
    $key = hash_hmac('sha256', 'rate:' . $scope . ':' . $value, $config['session_secret'], true);
    if (!$repo->consumeLimit($key, (int) floor(time() / 900), $maximum)) {
        throw new HttpFailure(429, 'Demasiados intentos. Espera unos minutos antes de volver a intentar.', ['Retry-After' => (string) (900 - time() % 900)]);
    }
}
function fields(array $body, array $keys): bool
{
    if (count($body) !== count($keys)) { return false; }
    foreach ($keys as $key) { if (!isset($body[$key]) || !is_string($body[$key])) { return false; } }
    return true;
}
function passwordInput(mixed $value): bool { return is_string($value) && strlen($value) > 0 && strlen($value) <= 512; }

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

function handle(array $request, AuthRepository $repo, array $config, ?callable $logger = null): array
{
    $requestId = bin2hex(random_bytes(16));
    $headers = ['Content-Type' => 'application/json; charset=utf-8', 'Cache-Control' => 'no-store',
        'X-Request-Id' => $requestId, 'X-Content-Type-Options' => 'nosniff', 'X-Frame-Options' => 'DENY',
        'Content-Security-Policy' => "default-src 'none'; frame-ancestors 'none'", 'Referrer-Policy' => 'same-origin'];
    $status = 200;
    try {
        $method = $request['method'];
        $path = $request['path'];
        ['body' => $body, 'signedUpload' => $signedUpload, 'returnForm' => $returnForm,
            'movementUpload' => $movementUpload, 'generatedUpload' => $generatedUpload] = readRequestBody($request, $config);
        if (!defined('PASSWORD_ARGON2ID')) { throw new \RuntimeException('ARGON2_UNAVAILABLE'); }
        $token = $request['cookies'][cookieName($config)] ?? null;
        if (!is_string($token) || !preg_match('/^[A-Za-z0-9_-]{43}$/D', $token)) { $token = null; }

        if ($method === 'GET' && $path === '/health') {
            $repo->ping();
            $payload = ['status' => 'ok'];
        } elseif ($method === 'POST' && preg_match('#^/confirmaciones(-acta)?/(revisar|documento|aceptar)$#D',$path,$confirmation)) {
            if (!$repo instanceof AssetRepository) { throw new \RuntimeException('ASSET_REPOSITORY'); }
            queryFields($request['query'] ?? [],[]);
            $returnAct = $confirmation[1] === '-acta';
            $scope = $returnAct ? 'return-confirm' : 'custody-confirm';
            limit($repo,$config,$scope.'-ip',$request['ip'] ?? 'unknown',60);
            if (is_string($body['token'] ?? null) && strlen($body['token'])===43) {
                limit($repo,$config,$scope.'-link',$body['token'],18);
            }
            $payload = handleConfirmationLink($confirmation[2],$returnAct,$body,$repo,$requestId);
        } elseif ($method === 'POST' && $path === '/auth/login') {
            limit($repo, $config, 'login-ip', $request['ip'] ?? 'unknown', 30);
            if (!fields($body, ['username', 'password']) || !passwordInput($body['password'])) { throw new HttpFailure(400, 'Revisa el usuario y la contraseña.'); }
            $username = strtolower(trim($body['username']));
            if (!preg_match('/^[A-Za-z0-9._-]{1,64}$/D', $username)) { throw new HttpFailure(400, 'Revisa el usuario y la contraseña.'); }
            limit($repo, $config, 'login-user', $username, 10);
            $user = $repo->findUser($username);
            $initial = ($config['database_key'] ?? null) === 'nueva' ? ($config['initial_admin'] ?? null) : null;
            $initialHash = $initial && $initial['username'] === $username ? $initial['hash'] : null;
            $valid = password_verify($body['password'],$user['password_hash'] ?? $initialHash ?? $config['dummy_hash']);
            if (!$user && $valid && $initialHash !== null && $repo instanceof DatabaseRepository) {
                $user = $repo->initializeNewDatabaseAdmin($username,$initialHash,$requestId);
            }
            if (!$user || !$valid || !$user['activo'] || $user['bloqueado']) {
                $repo->loginFailure($username, $requestId);
                throw new HttpFailure(401, 'Usuario o contraseña incorrectos.');
            }
            $nextToken = base64url(random_bytes(32));
            $current = $repo->startSession($user, hash('sha256', $nextToken, true), $token === null ? null : hash('sha256', $token, true), $requestId);
            if ($current === null) { throw new HttpFailure(401, 'Usuario o contraseña incorrectos.'); }
            $headers['Set-Cookie'] = cookieHeader($config, $nextToken);
            $payload = ['user' => publicUser($current), 'csrfToken' => csrf($config, $nextToken)];
        } elseif ($path === '/prices' || str_starts_with($path, '/prices/') || $path === '/custody' || str_starts_with($path, '/custody/') || preg_match('#^/equipment/[1-9][0-9]{0,19}/custody$#D', $path)) {
            $user = $token === null ? null : $repo->findSession(hash('sha256', $token, true));
            if ($user === null) { throw new HttpFailure(401, 'Inicia sesión para continuar.'); }
            $editor = array_intersect(['ADMIN','TECNICO'], $user['roles']) !== [];
            if (!$editor && ($method !== 'GET' || !($path === '/prices' || str_starts_with($path, '/prices/')))) { throw new HttpFailure(403, 'Tu cuenta solo tiene permiso de consulta.'); }
            if ($method !== 'GET') {
                if (!hash_equals(csrf($config, $token), $request['headers']['x-csrf-token'] ?? '')) { throw new HttpFailure(403, 'La validación de seguridad expiró. Actualiza la página.'); }
                limit($repo, $config, 'custody-write', (string)$user['id'], 60);
            }
            if (!$repo instanceof CustodyRepository) { throw new \RuntimeException('CUSTODY_REPOSITORY'); }
            if ($generatedUpload) {
                queryFields($request['query'] ?? [],[]);
                $bytes = isset($request['readUpload']) ? $request['readUpload']() : $request['body'];
                $repo->archiveCustodyPdf(new UserId((string)$user['id']),new EntityId(explode('/',$path)[2]),$bytes,$requestId);
                $status = 204;
                $payload = null;
            } else {
                [$status,$payload] = handleCustody($method,$path,$request['query'] ?? [],$body,$repo,new UserId((string)$user['id']),$requestId);
            }
        } elseif ($path === '/catalogs' || str_starts_with($path, '/catalogs/')) {
            $user = $token === null ? null : $repo->findSession(hash('sha256', $token, true));
            if ($user === null) { throw new HttpFailure(401, 'Inicia sesión para continuar.'); }
            if ($method === 'GET' && $path === '/catalogs') {
                if (!$repo instanceof CatalogRepository) { throw new \RuntimeException('CATALOG_REPOSITORY'); }
                $payload = $repo->catalogs();
            }
            elseif ($method === 'POST' && $path === '/catalogs/models') {
                if (array_intersect(['ADMIN', 'TECNICO'], $user['roles']) === []) { throw new HttpFailure(403, 'Tu cuenta no tiene permiso para agregar modelos.'); }
                if (!hash_equals(csrf($config, $token), $request['headers']['x-csrf-token'] ?? '')) { throw new HttpFailure(403, 'La validación de seguridad expiró. Actualiza la página.'); }
                limit($repo, $config, 'catalogs-write', (string) $user['id'], 60);
                if (!$repo instanceof CatalogWriter) { throw new \RuntimeException('CATALOG_WRITER'); }
                $payload = $repo->createModel(new UserId((string) $user['id']), ModelInput::parse($body), $requestId);
                $status = $payload->created ? 201 : 200;
            } elseif ($method !== 'GET') {
                if (array_intersect(['ADMIN','TECNICO'],$user['roles'])===[]) { throw new HttpFailure(403,'Tu cuenta solo tiene permiso de consulta.'); }
                if (!hash_equals(csrf($config,$token),$request['headers']['x-csrf-token']??'')) { throw new HttpFailure(403,'La validación de seguridad expiró. Actualiza la página.'); }
                limit($repo,$config,'catalogs-write',(string)$user['id'],60);
                if (!$repo instanceof CatalogManager) { throw new \RuntimeException('CATALOG_MANAGER'); }
                [$status,$payload]=handleCatalogManagement($method,$path,$body,$repo,new UserId((string)$user['id']),$requestId);
            } else { throw new HttpFailure(404, 'Recurso no encontrado.'); }
        } elseif ($path === '/dashboard' || $path === '/equipment' || str_starts_with($path, '/equipment/') || $path === '/history' || str_starts_with($path, '/history/') || $path === '/knowledge' || str_starts_with($path, '/knowledge/')
            || $path === '/assets' || str_starts_with($path, '/assets/') || $path === '/tracking' || str_starts_with($path, '/tracking/')) {
            $user = $token === null ? null : $repo->findSession(hash('sha256', $token, true));
            if ($user === null) { throw new HttpFailure(401, 'Inicia sesión para continuar.'); }
            $editor = array_intersect(['ADMIN','TECNICO'], $user['roles']) !== [];
            if ($method !== 'GET') {
                if (!$editor) { throw new HttpFailure(403, 'Tu cuenta solo tiene permiso de consulta.'); }
                if (!hash_equals(csrf($config, $token), $request['headers']['x-csrf-token'] ?? '')) { throw new HttpFailure(403, 'La validación de seguridad expiró. Actualiza la página.'); }
                limit($repo, $config, 'inventory-write', (string)$user['id'], 120);
            }
            $actor = new UserId((string)$user['id']);
            if ($path === '/assets' || str_starts_with($path, '/assets/')) {
                if (!$repo instanceof AssetRepository) { throw new \RuntimeException('ASSET_REPOSITORY'); }
                if (returnSignatureRoute($path,$returnSignature)) {
                    if (!$editor) { throw new HttpFailure(403,'Tu cuenta solo tiene permiso de consulta.'); }
                    queryFields($request['query'] ?? [],[]);
                    [$status,$payload] = handleReturnSignature($method,$returnSignature,$returnForm ? $request['returnFields'] : $body,
                        $returnForm ? $request['readReturnPdf']() : null,$repo,$actor,$requestId);
                    if (is_array($payload) && isset($payload['mailSchema'])) {
                        $payload['mailReady'] = $payload['mailSchema'] && custodyMailTransport($config)!==null;
                    }
                } elseif ($method==='POST' && preg_match('#^/assets/(?:custody/([1-9][0-9]{0,19})/confirmations|actas-firma/([1-9][0-9]{0,19}))/email$#D',$path,$confirmation)) {
                    queryFields($request['query'] ?? [],[]);
                    $returnAct = isset($confirmation[2]);
                    exactFields($body,$returnAct ? ['email'] : ['assignmentId','email']);
                    $transport = custodyMailTransport($config);
                    if ($transport===null) { throw new HttpFailure(503,'El envío por correo no está disponible desde el servidor.'); }
                    limit($repo,$config,'custody-mail',(string)$actor->value,16);
                    $appOrigin = origin($config,$request);
                    $deliver = static function (array $delivery) use ($config,$transport,$appOrigin,$returnAct): void {
                        $url = custodyMailLink($appOrigin,$config['base_path'],$config['database_key'] ?? 'vieja',
                            $delivery['token'],$delivery['requiresPayroll'],$returnAct);
                        sendCustodyMail($config,$transport,$delivery,$url,$returnAct);
                    };
                    $address = $body['email']===null ? null : custodyMailAddress($body['email']);
                    $payload = $returnAct
                        ? $repo->emailReturnSignature($actor,new EntityId($confirmation[2]),$address,$deliver,$requestId)
                        : $repo->emailCustodyLink($actor,new EntityId($confirmation[1]),EntityId::parse($body['assignmentId']),
                            $address,$deliver,$requestId);
                } elseif ($signedUpload) {
                    queryFields($request['query'] ?? [],[]);
                    $assignment = new EntityId(explode('/',$path)[3]);
                    $bytes = isset($request['readUpload']) ? $request['readUpload']() : $request['body'];
                    $status = 201;
                    $payload = match (true) {
                        $movementUpload => $repo->uploadMovementEvidence($actor,$assignment,$bytes,$requestId),
                        str_starts_with($path,'/assets/custody/') => $repo->uploadSignedDocument($actor,$assignment,$bytes,$requestId),
                        default => $repo->uploadSignedCustody($actor,$assignment,$bytes,$requestId),
                    };
                } elseif ($returnForm) {
                    queryFields($request['query'] ?? [],[]);
                    $body = $request['returnFields'] ?? [];
                    $pdf = $request['readReturnPdf']();
                    $body['printed'] = ($body['printed'] ?? null) === '1';
                    $parts = ['',explode('/',$path)[3],'complete'];
                    [$status,$payload] = str_starts_with($path,'/assets/responsibles/')
                        ? handleReturnGroup($method,$parts,$body,$repo,$actor,$requestId,$pdf)
                        : handleAssetReturns($method,$parts,$body,$repo,$actor,$requestId,$pdf);
                } else {
                    [$status, $payload] = handleAssets($method, $path, $request['query'] ?? [], $body, $repo, $actor, $editor, $requestId);
                    if (is_array($payload) && isset($payload['mailSchema'])) {
                        $payload['mailReady'] = $payload['mailSchema'] && custodyMailTransport($config)!==null;
                    }
                }
            } elseif ($path === '/tracking' || str_starts_with($path, '/tracking/')) {
                if (!$repo instanceof EquipmentTrackingRepository) { throw new \RuntimeException('TRACKING_REPOSITORY'); }
                [$status, $payload] = handleEquipmentTracking($method, $path, $request['query'] ?? [], $repo);
            } elseif ($path === '/history' || str_starts_with($path, '/history/')) {
                if (!$repo instanceof HistoryRepository) { throw new \RuntimeException('HISTORY_REPOSITORY'); }
                [$status, $payload] = handleHistory($method, $path, $request['query'] ?? [], $repo, in_array('ADMIN',$user['roles'],true));
            } elseif ($path === '/knowledge' || str_starts_with($path, '/knowledge/')) {
                if (!$repo instanceof KnowledgeRepository) { throw new \RuntimeException('KNOWLEDGE_REPOSITORY'); }
                [$status, $payload] = handleKnowledge($method, $path, $request['query'] ?? [], $body, $repo, $actor, $editor, $requestId);
            } else {
                if (!$repo instanceof EquipmentRepository) { throw new \RuntimeException('EQUIPMENT_REPOSITORY'); }
                [$status, $payload] = handleEquipment($method, $path, $request['query'] ?? [], $body, $repo, $actor, $requestId);
            }
        } elseif ($path === '/admins' || str_starts_with($path, '/admins/')) {
            $user = $token === null ? null : $repo->findSession(hash('sha256', $token, true));
            if ($user === null) { throw new HttpFailure(401, 'Inicia sesión para continuar.'); }
            if (!in_array('ADMIN', $user['roles'], true)) { throw new HttpFailure(403, 'Solo los administradores pueden acceder a este módulo.'); }
            if ($method !== 'GET') {
                if (!hash_equals(csrf($config, $token), $request['headers']['x-csrf-token'] ?? '')) { throw new HttpFailure(403, 'La validación de seguridad expiró. Actualiza la página.'); }
                limit($repo, $config, 'admins-write', (string) $user['id'], 30);
            }
            if (!$repo instanceof AdminRepository) { throw new \RuntimeException('ADMIN_REPOSITORY'); }
            [$status, $payload] = handleAdmins($method, $path, $request['query'] ?? [], $body, $repo, new UserId((string) $user['id']), $requestId);
        } elseif (($method === 'GET' && $path === '/auth/me') || ($method === 'POST' && in_array($path, ['/auth/logout', '/auth/password'], true))) {
            $user = $token === null ? null : $repo->findSession(hash('sha256', $token, true), $path === '/auth/me');
            if ($user === null) {
                if ($path === '/auth/logout') { $headers['Set-Cookie'] = cookieHeader($config, '', true); }
                throw new HttpFailure(401, 'Inicia sesión para continuar.');
            }
            if ($method === 'POST' && !hash_equals(csrf($config, $token), $request['headers']['x-csrf-token'] ?? '')) { throw new HttpFailure(403, 'La validación de seguridad expiró. Actualiza la página.'); }
            if ($path === '/auth/me') {
                $headers['Set-Cookie'] = cookieHeader($config, $token);
                $payload = ['user' => publicUser($user), 'csrfToken' => csrf($config, $token)];
            } elseif ($path === '/auth/logout') {
                $repo->endSession(hash('sha256', $token, true), $user, $requestId);
                $headers['Set-Cookie'] = cookieHeader($config, '', true);
                $status = 204; $payload = null;
            } else {
                limit($repo, $config, 'password', (string) $user['id'], 5);
                if (!fields($body, ['currentPassword', 'newPassword']) || !passwordInput($body['currentPassword']) || !validPassword($body['newPassword'])) { throw new HttpFailure(400, 'La nueva contraseña debe tener entre 8 y 128 caracteres.'); }
                if ($body['currentPassword'] === $body['newPassword']) { throw new HttpFailure(400, 'Elige una contraseña diferente a la actual.'); }
                $current = $repo->findUser($user['nombre_usuario']);
                if (!$current || !password_verify($body['currentPassword'], $current['password_hash'])) { throw new HttpFailure(400, 'La contraseña actual no es correcta.'); }
                if (!$repo->changePassword((string) $user['id'], $current['password_hash'], createPassword($body['newPassword']), $requestId)) { throw new HttpFailure(409, 'La cuenta cambió durante la operación. Vuelve a iniciar sesión.'); }
                $headers['Set-Cookie'] = cookieHeader($config, '', true);
                $payload = ['message' => 'Contraseña actualizada. Inicia sesión nuevamente.'];
            }
        } else { throw new HttpFailure(404, 'Recurso no encontrado.'); }
    } catch (HttpFailure $error) {
        if ($logger !== null && $error->status >= 500) {
            $logger(['requestId'=>$requestId,'code'=>(string)$error->getCode(),'type'=>get_class($error),'status'=>$error->status]);
        }
        $status = $error->status;
        $headers = array_merge($headers, $error->headers);
        $payload = ['message' => $error->getMessage()];
    } catch (\Throwable $error) {
        if ($logger !== null) { $logger(['requestId' => $requestId, 'code' => (string) $error->getCode(), 'type' => get_class($error)]); }
        $status = 503;
        $payload = ['message' => 'El servicio no está disponible temporalmente. Intenta nuevamente.', 'requestId' => $requestId];
    }
    if ($status >= 200 && $status < 300 && !empty($user['renewal_due']) && !isset($headers['Set-Cookie'])) {
        $headers['X-Session-Renew'] = '1';
    }
    if ($payload instanceof DocumentDownload) {
        $headers['Content-Type'] = $payload->contentType;
        $headers['Content-Disposition'] = ($payload->inline ? 'inline' : 'attachment') . '; filename="'.$payload->filename.'"';
        $headers['Content-Length'] = (string)strlen($payload->bytes);
    }
    return ['status' => $status, 'headers' => $headers, 'body' => $payload];
}
