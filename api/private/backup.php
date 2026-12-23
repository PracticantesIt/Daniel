<?php
// Respaldo diario de la Base nueva: SQL comprimido y, si hay, copia de los PDF firmados.
// Solo se ejecuta por CLI (cron de Hostinger). Los archivos quedan en api/private/respaldos/,
// carpeta con acceso HTTP denegado. Conserva los 14 más recientes de cada tipo.
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
define('INVENTARIO_BOOTSTRAPPED', true);
require __DIR__ . '/src/Repository.php';
require __DIR__ . '/src/Auth.php';
require __DIR__ . '/src/InventoryDatabase.php';
require __DIR__ . '/src/Backup.php';

const BACKUP_KEEP = 14;
try {
    if (!function_exists('gzopen')) { throw new RuntimeException('ZLIB'); }
    $old = require __DIR__ . '/config.php';
    [, $config] = Inventory\inventoryDatabase('/nueva/', $old, static fn() => require __DIR__ . '/config-nueva.php');
    $directory = __DIR__ . '/respaldos';
    if (!is_dir($directory) && !mkdir($directory, 0700) && !is_dir($directory)) { throw new RuntimeException('DIR'); }
    if (!is_file($directory . '/.htaccess')) { file_put_contents($directory . '/.htaccess', "Require all denied\n"); }
    $stamp = gmdate('Ymd-His');
    $final = $directory . '/inventario-nueva-' . $stamp . '.sql.gz';
    $partial = $final . '.part';
    $out = gzopen($partial, 'wb9');
    if ($out === false) { throw new RuntimeException('OPEN'); }
    try { $summary = Inventory\writeDatabaseBackup(Inventory\backupPdo($config['db']), $out, 'Base nueva'); }
    finally { gzclose($out); }
    chmod($partial, 0600);
    if (!Inventory\backupIsComplete($partial)) { @unlink($partial); throw new RuntimeException('INCOMPLETE'); }
    rename($partial, $final);
    echo 'Base respaldada: ' . $summary['tables'] . ' tablas, ' . $summary['rows'] . ' filas -> ' . basename($final) . "\n";
    $pdfs = $config['db']['signed_directory'] ?? null;
    $files = is_string($pdfs) && is_dir($pdfs) ? (glob($pdfs . '/*.pdf') ?: []) : [];
    if ($files !== [] && class_exists('ZipArchive')) {
        $zipPath = $directory . '/documentos-firmados-' . $stamp . '.zip';
        $zip = new ZipArchive();
        if ($zip->open($zipPath, ZipArchive::CREATE | ZipArchive::EXCL) !== true) { throw new RuntimeException('ZIP'); }
        foreach ($files as $file) { if (is_file($file) && !is_link($file)) { $zip->addFile($file, basename($file)); } }
        if (!$zip->close()) { throw new RuntimeException('ZIP_CLOSE'); }
        chmod($zipPath, 0600);
        echo 'PDF firmados respaldados: ' . count($files) . " archivo(s).\n";
    } elseif ($files !== []) {
        fwrite(STDERR, "Aviso: este PHP no tiene ZipArchive; los PDF firmados no se respaldaron.\n");
    }
    $removed = Inventory\pruneBackups($directory, 'inventario-nueva-*.sql.gz', BACKUP_KEEP)
        + Inventory\pruneBackups($directory, 'documentos-firmados-*.zip', BACKUP_KEEP);
    if ($removed > 0) { echo "Respaldos antiguos eliminados: {$removed}.\n"; }
    exit(0);
} catch (Throwable $error) {
    fwrite(STDERR, 'No se pudo respaldar (' . get_class($error) . ' ' . $error->getMessage() . ").\n");
    exit(1);
}
