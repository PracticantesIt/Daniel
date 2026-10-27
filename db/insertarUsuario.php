<?php

require_once __DIR__ . '/autenticacion.php';

function responderJson(int $estado, array $datos): void
{
    http_response_code($estado);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, private');
    echo json_encode($datos, JSON_UNESCAPED_UNICODE);
    exit;
}

function volverAVista(string $estado): void
{
    header('Location: ../lib/VistaUsuario.php?estado=' . rawurlencode($estado), true, 303);
    exit;
}

if (!isset($_SESSION['usuario_id'])) {
    if ($_SERVER['REQUEST_METHOD'] === 'GET' || in_array($_POST['accion'] ?? '', ['editar', 'eliminar'], true)) {
        responderJson(401, ['success' => false, 'message' => 'Inicia sesión para continuar.']);
    }
    header('Location: ../lib/LoginUsuario.php', true, 303);
    exit;
}

require_once __DIR__ . '/db_daniel.php';

if ($_SERVER['REQUEST_METHOD'] === 'GET' && ($_GET['accion'] ?? '') === 'token') {
    responderJson(200, ['success' => true, 'token_csrf' => tokenCsrf()]);
}

try {
    $conector = new LocalConector();
    $conexion = $conector->conectar();

    if ($_SERVER['REQUEST_METHOD'] === 'GET' && ($_GET['accion'] ?? '') === 'listar') {
        $resultado = $conexion->query(
            'SELECT `id`, `nombre` FROM `usuarios` ORDER BY `id` DESC'
        );
        $usuarios = $resultado->fetch_all(MYSQLI_ASSOC);
        $resultado->free();
        $conexion->close();

        responderJson(200, ['success' => true, 'usuarios' => $usuarios]);
    }

    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        header('Allow: GET, POST');
        $conexion->close();
        responderJson(405, ['success' => false, 'message' => 'Método no permitido.']);
    }

    $accion = $_POST['accion'] ?? 'insertar';

    if (!validarTokenCsrf()) {
        $conexion->close();
        if (in_array($accion, ['editar', 'eliminar'], true)) {
            responderJson(403, ['success' => false, 'message' => 'La sesión expiró. Recarga la página e inténtalo otra vez.']);
        }
        header('Location: ../lib/VistaUsuario.php?estado=error', true, 303);
        exit;
    }

    if ($accion === 'eliminar') {
        $id = filter_var($_POST['id'] ?? null, FILTER_VALIDATE_INT, [
            'options' => ['min_range' => 1],
        ]);
        if ($id === false || $id === null) {
            $conexion->close();
            responderJson(400, ['success' => false, 'message' => 'El identificador no es válido.']);
        }

        $consulta = $conexion->prepare('DELETE FROM `usuarios` WHERE `id` = ?');
        $consulta->bind_param('i', $id);
        $consulta->execute();
        $eliminados = $consulta->affected_rows;
        $consulta->close();
        $conexion->close();

        if ($eliminados === 0) {
            responderJson(404, ['success' => false, 'message' => 'No se encontró ese usuario.']);
        }

        responderJson(200, ['success' => true, 'message' => 'Usuario eliminado correctamente.']);
    }

    $usuario = $_POST['usuario'] ?? null;
    $contrasena = $_POST['contrasena'] ?? null;

    if (!is_string($usuario) || !is_string($contrasena)) {
        $conexion->close();
        if ($accion === 'editar') {
            responderJson(400, ['success' => false, 'message' => 'Escribe un usuario válido.']);
        }
        volverAVista('datos');
    }

    $usuario = trim($usuario);
    if (
        $usuario === ''
        || strlen($usuario) > 100
        || ($accion === 'insertar' && $contrasena === '')
    ) {
        $conexion->close();
        if ($accion === 'editar') {
            responderJson(400, ['success' => false, 'message' => 'Escribe un usuario válido.']);
        }
        volverAVista('datos');
    }

    if ($accion === 'editar') {
        $id = filter_var($_POST['id'] ?? null, FILTER_VALIDATE_INT, [
            'options' => ['min_range' => 1],
        ]);
        if ($id === false || $id === null) {
            $conexion->close();
            responderJson(400, ['success' => false, 'message' => 'El identificador no es válido.']);
        }

        if ($contrasena === '') {
            $consulta = $conexion->prepare(
                'UPDATE `usuarios` SET `nombre` = ? WHERE `id` = ?'
            );
            $consulta->bind_param('si', $usuario, $id);
        } else {
            $hashContrasena = password_hash($contrasena, PASSWORD_DEFAULT);
            if ($hashContrasena === false) {
                throw new RuntimeException('No se pudo generar el hash de la contraseña.');
            }
            $consulta = $conexion->prepare(
                'UPDATE `usuarios` SET `nombre` = ?, `contrasena` = ? WHERE `id` = ?'
            );
            $consulta->bind_param('ssi', $usuario, $hashContrasena, $id);
        }
        $consulta->execute();
        $consulta->close();

        if ($conexion->affected_rows === 0) {
            $buscar = $conexion->prepare('SELECT 1 FROM `usuarios` WHERE `id` = ?');
            $buscar->bind_param('i', $id);
            $buscar->execute();
            $buscar->store_result();
            $existe = $buscar->num_rows > 0;
            $buscar->close();
            if (!$existe) {
                $conexion->close();
                responderJson(404, ['success' => false, 'message' => 'No se encontró ese usuario.']);
            }
        }

        $conexion->close();
        responderJson(200, ['success' => true, 'message' => 'Cambios guardados correctamente.']);
    }

    if ($accion !== 'insertar') {
        $conexion->close();
        responderJson(400, ['success' => false, 'message' => 'La acción solicitada no es válida.']);
    }

    $consulta = $conexion->prepare(
        'INSERT INTO `usuarios` (`nombre`, `contrasena`) VALUES (?, ?)'
    );
    $hashContrasena = password_hash($contrasena, PASSWORD_DEFAULT);
    if ($hashContrasena === false) {
        throw new RuntimeException('No se pudo generar el hash de la contraseña.');
    }
    $consulta->bind_param('ss', $usuario, $hashContrasena);
    $consulta->execute();
    $consulta->close();
    $conexion->close();

    volverAVista('insertado');
} catch (Throwable $error) {
    if (isset($conexion) && $conexion instanceof mysqli) {
        $conexion->close();
    }
    error_log('Error en la operación de usuarios: ' . $error->getMessage());

    if ($_SERVER['REQUEST_METHOD'] === 'POST' && in_array($_POST['accion'] ?? '', ['editar', 'eliminar'], true)) {
        responderJson(500, ['success' => false, 'message' => 'No se pudo completar la operación.']);
    }
    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        responderJson(500, ['success' => false, 'message' => 'No se pudieron cargar los usuarios.']);
    }
    volverAVista('error');
}
