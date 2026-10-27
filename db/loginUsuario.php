<?php

require_once __DIR__ . '/autenticacion.php';
require_once __DIR__ . '/db_daniel.php';

function volverALogin(string $error): void
{
    $rutaLogin = $_SESSION['ruta_login'] ?? '../lib/LoginUsuario.php';
    if (!is_string($rutaLogin) || $rutaLogin === '' || $rutaLogin[0] !== '/' || substr($rutaLogin, 0, 2) === '//') {
        $rutaLogin = '../lib/LoginUsuario.php';
    }
    header('Location: ' . $rutaLogin . '?error=' . rawurlencode($error), true, 303);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    header('Allow: POST');
    http_response_code(405);
    exit('Método no permitido.');
}

if (!validarTokenCsrf()) {
    volverALogin('sesion');
}

$accion = $_POST['accion'] ?? '';

if ($accion === 'salir') {
    $rutaLogin = $_SESSION['ruta_login'] ?? '../lib/LoginUsuario.php';
    if (!is_string($rutaLogin) || $rutaLogin === '' || $rutaLogin[0] !== '/' || substr($rutaLogin, 0, 2) === '//') {
        $rutaLogin = '../lib/LoginUsuario.php';
    }

    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $parametros = session_get_cookie_params();
        setcookie(session_name(), '', [
            'expires' => time() - 42000,
            'path' => $parametros['path'],
            'domain' => $parametros['domain'],
            'secure' => $parametros['secure'],
            'httponly' => $parametros['httponly'],
            'samesite' => 'Lax',
        ]);
    }
    session_destroy();
    header('Location: ' . $rutaLogin, true, 303);
    exit;
}

if ($accion !== 'iniciar') {
    volverALogin('credenciales');
}

$usuario = $_POST['usuario'] ?? null;
$contrasena = $_POST['contrasena'] ?? null;
if (
    !is_string($usuario)
    || !is_string($contrasena)
    || trim($usuario) === ''
    || $contrasena === ''
) {
    volverALogin('credenciales');
}

try {
    $conector = new LocalConector();
    $conexion = $conector->conectar();
    $consulta = $conexion->prepare(
        'SELECT `id`, `nombre`, `contrasena` FROM `usuarios` WHERE `nombre` = ? LIMIT 1'
    );
    $usuarioLimpio = trim($usuario);
    $consulta->bind_param('s', $usuarioLimpio);
    $consulta->execute();
    $consulta->bind_result($id, $nombreGuardado, $hashGuardado);
    $encontrado = $consulta->fetch();
    $consulta->close();

    if (!$encontrado) {
        $conexion->close();
        volverALogin('credenciales');
    }

    $informacionHash = password_get_info($hashGuardado);
    $esTextoPlano = ($informacionHash['algoName'] ?? 'unknown') === 'unknown';
    $contrasenaValida = $esTextoPlano
        ? hash_equals($hashGuardado, $contrasena)
        : password_verify($contrasena, $hashGuardado);

    if (!$contrasenaValida) {
        $conexion->close();
        volverALogin('credenciales');
    }

    if ($esTextoPlano || password_needs_rehash($hashGuardado, PASSWORD_DEFAULT)) {
        $nuevoHash = password_hash($contrasena, PASSWORD_DEFAULT);
        if ($nuevoHash === false) {
            throw new RuntimeException('No se pudo generar el hash de la contraseña.');
        }
        $actualizar = $conexion->prepare(
            'UPDATE `usuarios` SET `contrasena` = ? WHERE `id` = ?'
        );
        $actualizar->bind_param('si', $nuevoHash, $id);
        $actualizar->execute();
        $actualizar->close();
    }

    $conexion->close();
    session_regenerate_id(true);
    $_SESSION['usuario_id'] = (int) $id;
    $_SESSION['usuario_nombre'] = $nombreGuardado;
    unset($_SESSION['token_csrf']);
    tokenCsrf();

    header('Location: ../lib/VistaUsuario.php', true, 303);
    exit;
} catch (Throwable $error) {
    error_log('Error al iniciar sesión: ' . $error->getMessage());
    volverALogin('servidor');
}
