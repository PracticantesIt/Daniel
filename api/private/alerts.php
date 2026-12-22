<?php
// Resumen diario de pendientes por correo a los administradores de Base nueva.
// Solo se ejecuta por CLI (cron de Hostinger). No envía nada si no hay pendientes.
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
define('INVENTARIO_BOOTSTRAPPED', true);
require __DIR__ . '/src/Repository.php';
require __DIR__ . '/src/Auth.php';
require __DIR__ . '/src/InventoryDatabase.php';

try {
    $old = require __DIR__ . '/config.php';
    [, $config] = Inventory\inventoryDatabase('/nueva/', $old, static fn() => require __DIR__ . '/config-nueva.php');
    if (is_file(__DIR__ . '/custody-mail.php')) { $config['custody_mail'] = require __DIR__ . '/custody-mail.php'; }
    $transport = Inventory\custodyMailTransport($config);
    if ($transport === null) { fwrite(STDERR, "Correo no disponible: configura el buzón de resguardos.\n"); exit(1); }
    $repo = new Inventory\DatabaseRepository($config['db']);
    $message = Inventory\attentionDigestMessage($repo->dashboard()['attention'], rtrim((string)($config['origin'] ?? 'https://grammermx.com'), '/') . $config['base_path']);
    if ($message === null) { echo "Sin pendientes: no se envía correo.\n"; exit(0); }
    $recipients = $repo->attentionRecipients();
    if ($recipients === []) { fwrite(STDERR, "Hay pendientes, pero ningún administrador activo tiene correo.\n"); exit(1); }
    $failed = 0;
    foreach ($recipients as $email) {
        try { Inventory\deliverMail($config, $transport, $email, $message); }
        catch (Throwable $error) { $failed++; }
    }
    echo 'Resumen enviado a ' . (count($recipients) - $failed) . " administrador(es).\n";
    exit($failed > 0 ? 1 : 0);
} catch (Throwable $error) {
    fwrite(STDERR, 'No se pudo enviar el resumen (' . get_class($error) . ' ' . $error->getCode() . ").\n");
    exit(1);
}
