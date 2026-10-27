<?php

ini_set('session.use_strict_mode', '1');
ini_set('session.use_only_cookies', '1');

$httpsActivo = isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
session_set_cookie_params([
    'httponly' => true,
    'secure' => $httpsActivo,
    'samesite' => 'Lax',
    'path' => '/',
]);

if (session_status() !== PHP_SESSION_ACTIVE) {
    session_start();
}

function tokenCsrf(): string
{
    if (!isset($_SESSION['token_csrf']) || !is_string($_SESSION['token_csrf'])) {
        $_SESSION['token_csrf'] = bin2hex(random_bytes(32));
    }

    return $_SESSION['token_csrf'];
}

function validarTokenCsrf(): bool
{
    return isset($_SESSION['token_csrf'], $_POST['token_csrf'])
        && is_string($_SESSION['token_csrf'])
        && is_string($_POST['token_csrf'])
        && hash_equals($_SESSION['token_csrf'], $_POST['token_csrf']);
}
