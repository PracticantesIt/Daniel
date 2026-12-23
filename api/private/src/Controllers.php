<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

/*
 * Un controlador por dominio. Cada uno valida sesión, permisos, CSRF y límites,
 * y delega en el manejador del dominio. Devuelven [estado HTTP, cuerpo].
 */

function healthController(RequestContext $c): array
{
    $c->repo->ping();
    return [200, ['status' => 'ok']];
}

/** Enlaces públicos de confirmación de resguardos y actas, sin sesión. */
function confirmationController(RequestContext $c): array
{
    preg_match('#^/confirmaciones(-acta)?/(revisar|documento|aceptar)$#D', $c->path, $confirmation);
    $repo = $c->repo;
    if (!$repo instanceof AssetRepository) { throw new \RuntimeException('ASSET_REPOSITORY'); }
    queryFields($c->request['query'] ?? [],[]);
    $returnAct = $confirmation[1] === '-acta';
    $scope = $returnAct ? 'return-confirm' : 'custody-confirm';
    limit($repo,$c->config,$scope.'-ip',$c->request['ip'] ?? 'unknown',60);
    if (is_string($c->body['token'] ?? null) && strlen($c->body['token'])===43) {
        limit($repo,$c->config,$scope.'-link',$c->body['token'],18);
    }
    return [200, handleConfirmationLink($confirmation[2],$returnAct,$c->body,$repo,$c->requestId)];
}

function loginController(RequestContext $c): array
{
    $repo = $c->repo;
    $config = $c->config;
    $body = $c->body;
    limit($repo, $config, 'login-ip', $c->request['ip'] ?? 'unknown', 30);
    if (!fields($body, ['username', 'password']) || !passwordInput($body['password'])) { throw new HttpFailure(400, 'Revisa el usuario y la contraseña.'); }
    $username = strtolower(trim($body['username']));
    if (!preg_match('/^[A-Za-z0-9._-]{1,64}$/D', $username)) { throw new HttpFailure(400, 'Revisa el usuario y la contraseña.'); }
    limit($repo, $config, 'login-user', $username, 10);
    $user = $c->user = $repo->findUser($username);
    $initial = ($config['database_key'] ?? null) === 'nueva' ? ($config['initial_admin'] ?? null) : null;
    $initialHash = $initial && $initial['username'] === $username ? $initial['hash'] : null;
    $valid = password_verify($body['password'],$user['password_hash'] ?? $initialHash ?? $config['dummy_hash']);
    if (!$user && $valid && $initialHash !== null && $repo instanceof DatabaseRepository) {
        $user = $c->user = $repo->initializeNewDatabaseAdmin($username,$initialHash,$c->requestId);
    }
    if (!$user || !$valid || !$user['activo'] || $user['bloqueado']) {
        $repo->loginFailure($username, $c->requestId);
        throw new HttpFailure(401, 'Usuario o contraseña incorrectos.');
    }
    $nextToken = base64url(random_bytes(32));
    $current = $repo->startSession($user, hash('sha256', $nextToken, true), $c->token === null ? null : hash('sha256', $c->token, true), $c->requestId);
    if ($current === null) { throw new HttpFailure(401, 'Usuario o contraseña incorrectos.'); }
    $c->headers['Set-Cookie'] = cookieHeader($config, $nextToken);
    return [200, ['user' => publicUser($current), 'csrfToken' => csrf($config, $nextToken)]];
}

/** Sesión actual, cierre de sesión y cambio de contraseña. */
function sessionController(RequestContext $c): array
{
    $repo = $c->repo;
    $config = $c->config;
    $path = $c->path;
    $token = $c->token;
    $user = $c->user = sessionUser($repo, $token, $path === '/auth/me');
    if ($user === null) {
        if ($path === '/auth/logout') { $c->headers['Set-Cookie'] = cookieHeader($config, '', true); }
        throw new HttpFailure(401, 'Inicia sesión para continuar.');
    }
    if ($c->method === 'POST') { requireCsrf($config, $token, $c->request); }
    if ($path === '/auth/me') {
        $c->headers['Set-Cookie'] = cookieHeader($config, $token);
        return [200, ['user' => publicUser($user), 'csrfToken' => csrf($config, $token)]];
    }
    if ($path === '/auth/logout') {
        $repo->endSession(hash('sha256', $token, true), $user, $c->requestId);
        $c->headers['Set-Cookie'] = cookieHeader($config, '', true);
        return [204, null];
    }
    $body = $c->body;
    limit($repo, $config, 'password', (string) $user['id'], 5);
    if (!fields($body, ['currentPassword', 'newPassword'])) { throw new HttpFailure(400, 'Solicitud inválida.'); }
    if (!passwordInput($body['currentPassword']) || !validPassword($body['newPassword'])) { throw new HttpFailure(400, 'La nueva contraseña debe tener entre 8 y 128 caracteres.'); }
    if ($body['currentPassword'] === $body['newPassword']) { throw new HttpFailure(400, 'Elige una contraseña diferente a la actual.'); }
    $current = $repo->findUser($user['nombre_usuario']);
    if (!$current || !password_verify($body['currentPassword'], $current['password_hash'])) { throw new HttpFailure(400, 'La contraseña actual no es correcta.'); }
    if (!$repo->changePassword((string) $user['id'], $current['password_hash'], createPassword($body['newPassword']), $c->requestId)) { throw new HttpFailure(409, 'La cuenta cambió durante la operación. Vuelve a iniciar sesión.'); }
    $c->headers['Set-Cookie'] = cookieHeader($config, '', true);
    return [200, ['message' => 'Contraseña actualizada. Inicia sesión nuevamente.']];
}

/** Precios, resguardos y su PDF generado. Los lectores solo consultan precios. */
function custodyController(RequestContext $c): array
{
    $repo = $c->repo;
    $method = $c->method;
    $path = $c->path;
    $user = $c->user = requireSession($repo, $c->token);
    $prices = $path === '/prices' || str_starts_with($path, '/prices/');
    if (!isEditor($user) && ($method !== 'GET' || !$prices)) { throw new HttpFailure(403, 'Tu cuenta solo tiene permiso de consulta.'); }
    if ($method !== 'GET') {
        requireCsrf($c->config, $c->token, $c->request);
        limit($repo, $c->config, 'custody-write', (string)$user['id'], 60);
    }
    if (!$repo instanceof CustodyRepository) { throw new \RuntimeException('CUSTODY_REPOSITORY'); }
    if ($c->generatedUpload) {
        queryFields($c->request['query'] ?? [],[]);
        $bytes = isset($c->request['readUpload']) ? $c->request['readUpload']() : $c->request['body'];
        $repo->archiveCustodyPdf(new UserId((string)$user['id']),new EntityId(explode('/',$path)[2]),$bytes,$c->requestId);
        return [204, null];
    }
    return handleCustody($method,$path,$c->request['query'] ?? [],$c->body,$repo,new UserId((string)$user['id']),$c->requestId);
}

function catalogController(RequestContext $c): array
{
    $repo = $c->repo;
    $method = $c->method;
    $path = $c->path;
    $user = $c->user = requireSession($repo, $c->token);
    if ($method === 'GET' && $path === '/catalogs') {
        if (!$repo instanceof CatalogRepository) { throw new \RuntimeException('CATALOG_REPOSITORY'); }
        return [200, $repo->catalogs()];
    }
    if ($method === 'POST' && $path === '/catalogs/models') {
        if (!isEditor($user)) { throw new HttpFailure(403, 'Tu cuenta no tiene permiso para agregar modelos.'); }
        requireCsrf($c->config, $c->token, $c->request);
        limit($repo, $c->config, 'catalogs-write', (string) $user['id'], 60);
        if (!$repo instanceof CatalogWriter) { throw new \RuntimeException('CATALOG_WRITER'); }
        $payload = $repo->createModel(new UserId((string) $user['id']), ModelInput::parse($c->body), $c->requestId);
        return [$payload->created ? 201 : 200, $payload];
    }
    if ($method !== 'GET') {
        if (!isEditor($user)) { throw new HttpFailure(403,'Tu cuenta solo tiene permiso de consulta.'); }
        requireCsrf($c->config, $c->token, $c->request);
        limit($repo,$c->config,'catalogs-write',(string)$user['id'],60);
        if (!$repo instanceof CatalogManager) { throw new \RuntimeException('CATALOG_MANAGER'); }
        return handleCatalogManagement($method,$path,$c->body,$repo,new UserId((string)$user['id']),$c->requestId);
    }
    throw new HttpFailure(404, 'Recurso no encontrado.');
}

/** Sesión y permisos comunes a equipos, activos, histórico, seguimiento y conocimiento. */
function inventoryUser(RequestContext $c): array
{
    $user = $c->user = requireSession($c->repo, $c->token);
    if ($c->method !== 'GET') {
        if (!isEditor($user)) { throw new HttpFailure(403, 'Tu cuenta solo tiene permiso de consulta.'); }
        requireCsrf($c->config, $c->token, $c->request);
        limit($c->repo, $c->config, 'inventory-write', (string)$user['id'], 120);
    }
    return $user;
}

/** Activos: firmas y actas, correos de confirmación, PDF firmados, devoluciones y el resto de rutas de activos. */
function assetController(RequestContext $c): array
{
    $user = inventoryUser($c);
    $repo = $c->repo;
    $config = $c->config;
    $method = $c->method;
    $path = $c->path;
    $request = $c->request;
    $requestId = $c->requestId;
    $editor = isEditor($user);
    $actor = new UserId((string)$user['id']);
    if (!$repo instanceof AssetRepository) { throw new \RuntimeException('ASSET_REPOSITORY'); }
    if (returnSignatureRoute($path,$returnSignature)) {
        if (!$editor) { throw new HttpFailure(403,'Tu cuenta solo tiene permiso de consulta.'); }
        queryFields($request['query'] ?? [],[]);
        $result = handleReturnSignature($method,$returnSignature,$c->returnForm ? $request['returnFields'] : $c->body,
            $c->returnForm ? $request['readReturnPdf']() : null,$repo,$actor,$requestId);
        return withMailReady($result, $config);
    }
    if ($method==='POST' && preg_match('#^/assets/(?:custody/([1-9][0-9]{0,19})/confirmations|actas-firma/([1-9][0-9]{0,19}))/email$#D',$path,$confirmation)) {
        queryFields($request['query'] ?? [],[]);
        $body = $c->body;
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
        $sent = $returnAct
            ? $repo->emailReturnSignature($actor,new EntityId($confirmation[2]),$address,$deliver,$requestId)
            : $repo->emailCustodyLink($actor,new EntityId($confirmation[1]),EntityId::parse($body['assignmentId']),
                $address,$deliver,$requestId);
        return [200, $sent+['via'=>$transport]];
    }
    if ($c->signedUpload) {
        queryFields($request['query'] ?? [],[]);
        $assignment = new EntityId(explode('/',$path)[3]);
        $bytes = isset($request['readUpload']) ? $request['readUpload']() : $request['body'];
        return [201, match (true) {
            $c->movementUpload => $repo->uploadMovementEvidence($actor,$assignment,$bytes,$requestId),
            str_starts_with($path,'/assets/custody/') => $repo->uploadSignedDocument($actor,$assignment,$bytes,$requestId),
            default => $repo->uploadSignedCustody($actor,$assignment,$bytes,$requestId),
        }];
    }
    if ($c->returnForm) {
        queryFields($request['query'] ?? [],[]);
        $body = $request['returnFields'] ?? [];
        $pdf = $request['readReturnPdf']();
        $body['printed'] = ($body['printed'] ?? null) === '1';
        $parts = ['',explode('/',$path)[3],'complete'];
        return str_starts_with($path,'/assets/responsibles/')
            ? handleReturnGroup($method,$parts,$body,$repo,$actor,$requestId,$pdf)
            : handleAssetReturns($method,$parts,$body,$repo,$actor,$requestId,$pdf);
    }
    return withMailReady(handleAssets($method, $path, $request['query'] ?? [], $c->body, $repo, $actor, $editor, $requestId), $config);
}

/** Indica si el correo de confirmación puede enviarse cuando la respuesta trae mailSchema. */
function withMailReady(array $result, array $config): array
{
    [$status, $payload] = $result;
    if (is_array($payload) && isset($payload['mailSchema'])) {
        $payload['mailReady'] = $payload['mailSchema'] && custodyMailTransport($config)!==null;
        // Dice qué falta, para que quien administra sepa si es una migración o el buzón del servidor.
        $payload['mailIssue'] = $payload['mailReady'] ? null : (!$payload['mailSchema'] ? 'SCHEMA' : 'TRANSPORT');
    }
    return [$status, $payload];
}

function trackingController(RequestContext $c): array
{
    inventoryUser($c);
    $repo = $c->repo;
    if (!$repo instanceof EquipmentTrackingRepository) { throw new \RuntimeException('TRACKING_REPOSITORY'); }
    return handleEquipmentTracking($c->method, $c->path, $c->request['query'] ?? [], $repo);
}

function countController(RequestContext $c): array
{
    $user = inventoryUser($c);
    $repo = $c->repo;
    if (!$repo instanceof PhysicalCountRepository) { throw new \RuntimeException('COUNT_REPOSITORY'); }
    queryFields($c->request['query'] ?? [], []);
    return handlePhysicalCounts($c->method, $c->path, $c->body, $repo, new UserId((string)$user['id']), $c->requestId);
}

function historyController(RequestContext $c): array
{
    $user = inventoryUser($c);
    $repo = $c->repo;
    if (!$repo instanceof HistoryRepository) { throw new \RuntimeException('HISTORY_REPOSITORY'); }
    return handleHistory($c->method, $c->path, $c->request['query'] ?? [], $repo, in_array('ADMIN',$user['roles'],true));
}

function knowledgeController(RequestContext $c): array
{
    $user = inventoryUser($c);
    $repo = $c->repo;
    if (!$repo instanceof KnowledgeRepository) { throw new \RuntimeException('KNOWLEDGE_REPOSITORY'); }
    return handleKnowledge($c->method, $c->path, $c->request['query'] ?? [], $c->body, $repo,
        new UserId((string)$user['id']), isEditor($user), $c->requestId);
}

/** Equipos y el tablero de inicio. */
function equipmentController(RequestContext $c): array
{
    $user = inventoryUser($c);
    $repo = $c->repo;
    if (!$repo instanceof EquipmentRepository) { throw new \RuntimeException('EQUIPMENT_REPOSITORY'); }
    return handleEquipment($c->method, $c->path, $c->request['query'] ?? [], $c->body, $repo,
        new UserId((string)$user['id']), $c->requestId);
}

function adminController(RequestContext $c): array
{
    $repo = $c->repo;
    $user = $c->user = requireSession($repo, $c->token);
    if (!in_array('ADMIN', $user['roles'], true)) { throw new HttpFailure(403, 'Solo los administradores pueden acceder a este módulo.'); }
    if ($c->method !== 'GET') {
        requireCsrf($c->config, $c->token, $c->request);
        limit($repo, $c->config, 'admins-write', (string) $user['id'], 30);
    }
    if (!$repo instanceof AdminRepository) { throw new \RuntimeException('ADMIN_REPOSITORY'); }
    return handleAdmins($c->method, $c->path, $c->request['query'] ?? [], $c->body, $repo, new UserId((string) $user['id']), $c->requestId);
}
