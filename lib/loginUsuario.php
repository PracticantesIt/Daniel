<?php

require_once __DIR__ . '/../db/autenticacion.php';

$rutaLogin = parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH);
if (is_string($rutaLogin) && isset($rutaLogin[0]) && $rutaLogin[0] === '/' && substr($rutaLogin, 0, 2) !== '//') {
    $_SESSION['ruta_login'] = $rutaLogin;
}

if (isset($_SESSION['usuario_id'])) {
    header('Location: VistaUsuario.php');
    exit;
}

$errores = [
    'credenciales' => 'Usuario o contraseña incorrectos.',
    'servidor' => 'No se pudo iniciar sesión. Inténtalo más tarde.',
    'sesion' => 'La sesión expiró. Inténtalo de nuevo.',
];
$codigoError = $_GET['error'] ?? '';
$mensajeError = is_string($codigoError) ? ($errores[$codigoError] ?? '') : '';
?>
<!doctype html>
<html lang="es">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Iniciar sesión</title>
    <style>
        * { box-sizing: border-box; }
        body {
            min-height: 100vh;
            margin: 0;
            display: grid;
            place-items: center;
            padding: 24px;
            background: #f3f4f6;
            color: #1f2937;
            font: 16px/1.5 system-ui, sans-serif;
        }
        main {
            width: min(100%, 380px);
            padding: 28px;
            border-radius: 12px;
            background: #fff;
            box-shadow: 0 8px 24px #00000012;
        }
        h1 { margin: 0 0 20px; font-size: 1.5rem; }
        label { display: block; margin: 14px 0 6px; font-weight: 600; }
        input, button {
            width: 100%;
            min-height: 44px;
            padding: 10px 12px;
            border: 1px solid #d1d5db;
            border-radius: 7px;
            font: inherit;
        }
        button {
            margin-top: 20px;
            border: 0;
            background: #2563eb;
            color: #fff;
            cursor: pointer;
            font-weight: 600;
        }
        .error { color: #b91c1c; }
    </style>
</head>
<body>
    <main>
        <h1>Iniciar sesión</h1>
        <form action="../db/loginUsuario.php" method="post">
            <input type="hidden" name="accion" value="iniciar">
            <input type="hidden" name="token_csrf" value="<?= htmlspecialchars(tokenCsrf(), ENT_QUOTES, 'UTF-8') ?>">

            <label for="usuario">Usuario</label>
            <input id="usuario" name="usuario" type="text" maxlength="100" autocomplete="username" required>

            <label for="contrasena">Contraseña</label>
            <input id="contrasena" name="contrasena" type="password" autocomplete="current-password" required>

            <button type="submit">Entrar</button>
        </form>
        <?php if ($mensajeError !== ''): ?>
            <p class="error" role="alert"><?= htmlspecialchars($mensajeError, ENT_QUOTES, 'UTF-8') ?></p>
        <?php endif; ?>
    </main>
</body>
</html>
