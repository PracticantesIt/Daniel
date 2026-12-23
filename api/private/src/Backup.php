<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

/**
 * Respaldo lógico en SQL de una base MariaDB, sin depender de mysqldump (el hosting compartido
 * no siempre lo ofrece). Escribe estructura y datos de tablas y vistas.
 * Las sesiones y los contadores de intentos solo llevan estructura: no se respaldan credenciales vivas.
 */
const BACKUP_STRUCTURE_ONLY = ['sesiones_usuario', 'auth_limites'];
const BACKUP_END_MARK = '-- Fin del respaldo';

function backupPdo(array $db): \PDO
{
    foreach (['host', 'user', 'password', 'database'] as $key) {
        if (!is_string($db[$key] ?? null) || $db[$key] === '' || preg_match('/[;\x00]/', $db[$key])) { throw new \RuntimeException('DB_CONFIG'); }
    }
    $options = [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION, \PDO::ATTR_EMULATE_PREPARES => false,
        \PDO::ATTR_DEFAULT_FETCH_MODE => \PDO::FETCH_ASSOC, \PDO::ATTR_TIMEOUT => 30,
        \PDO::MYSQL_ATTR_USE_BUFFERED_QUERY => false];
    if ($db['ssl'] ?? false) {
        if (empty($db['ssl_ca'])) { throw new \RuntimeException('DB_SSL_CA'); }
        $options[\PDO::MYSQL_ATTR_SSL_CA] = $db['ssl_ca'];
        $options[\PDO::MYSQL_ATTR_SSL_VERIFY_SERVER_CERT] = true;
    }
    $pdo = new \PDO('mysql:host=' . $db['host'] . ';port=' . (int)($db['port'] ?? 3306) . ';dbname=' . $db['database'] . ';charset=utf8mb4',
        $db['user'], $db['password'], $options);
    $pdo->exec("SET SESSION time_zone = '+00:00'");
    return $pdo;
}

/** @param resource $out Flujo ya abierto (por ejemplo, gzopen). */
function writeDatabaseBackup(\PDO $pdo, $out, string $label): array
{
    $write = static function (string $text) use ($out): void {
        if (@gzwrite($out, $text) === false) { throw new \RuntimeException('BACKUP_WRITE'); }
    };
    $database = (string)$pdo->query('SELECT DATABASE()')->fetchColumn();
    $tables = [];
    $views = [];
    foreach ($pdo->query('SHOW FULL TABLES')->fetchAll(\PDO::FETCH_NUM) as [$name, $type]) {
        if ($type === 'VIEW') { $views[] = $name; } else { $tables[] = $name; }
    }
    sort($tables);
    sort($views);
    $write("-- Respaldo de {$label}\n-- Generado: " . gmdate('Y-m-d H:i:s') . " UTC\n");
    $write("SET NAMES utf8mb4;\nSET time_zone = '+00:00';\nSET FOREIGN_KEY_CHECKS = 0;\nSET UNIQUE_CHECKS = 0;\nSET sql_mode = 'NO_AUTO_VALUE_ON_ZERO';\n\n");
    $rowsTotal = 0;
    foreach ($tables as $table) {
        $quoted = '`' . str_replace('`', '``', $table) . '`';
        $create = $pdo->query('SHOW CREATE TABLE ' . $quoted)->fetch(\PDO::FETCH_NUM)[1];
        $write("DROP TABLE IF EXISTS {$quoted};\n{$create};\n\n");
        if (in_array($table, BACKUP_STRUCTURE_ONLY, true)) { continue; }
        // Las columnas generadas se recalculan al importar; no se pueden insertar.
        $columns = $pdo->prepare('SELECT COLUMN_NAME,DATA_TYPE FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND (EXTRA IS NULL OR EXTRA NOT LIKE ?) ORDER BY ORDINAL_POSITION');
        $columns->execute([$database, $table, '%GENERATED%']);
        $columns = $columns->fetchAll();
        if ($columns === []) { continue; }
        $binary = [];
        $names = [];
        foreach ($columns as $column) {
            $names[] = '`' . str_replace('`', '``', $column['COLUMN_NAME']) . '`';
            $binary[] = in_array(strtolower($column['DATA_TYPE']), ['binary', 'varbinary', 'blob', 'tinyblob', 'mediumblob', 'longblob'], true);
        }
        $head = 'INSERT INTO ' . $quoted . ' (' . implode(',', $names) . ") VALUES\n";
        $rows = $pdo->query('SELECT ' . implode(',', $names) . ' FROM ' . $quoted);
        $batch = [];
        $flush = static function () use (&$batch, $head, $write): void {
            if ($batch !== []) { $write($head . implode(",\n", $batch) . ";\n"); $batch = []; }
        };
        while (($row = $rows->fetch(\PDO::FETCH_NUM)) !== false) {
            $values = [];
            foreach ($row as $i => $value) {
                if ($value === null) { $values[] = 'NULL'; }
                elseif ($binary[$i]) { $values[] = $value === '' ? "''" : '0x' . bin2hex((string)$value); }
                elseif (is_int($value) || is_float($value)) { $values[] = (string)$value; }
                else { $values[] = $pdo->quote((string)$value); }
            }
            $batch[] = '(' . implode(',', $values) . ')';
            $rowsTotal++;
            if (count($batch) >= 200) { $flush(); }
        }
        $rows->closeCursor();
        $flush();
        $write("\n");
    }
    foreach ($views as $view) {
        $quoted = '`' . str_replace('`', '``', $view) . '`';
        $create = (string)$pdo->query('SHOW CREATE VIEW ' . $quoted)->fetch(\PDO::FETCH_NUM)[1];
        // El creador original no existe en otro servidor: se quita para poder restaurar en cualquier base.
        $create = preg_replace('/\bDEFINER=`[^`]*`@`[^`]*`\s*/', '', $create);
        $create = preg_replace('/\bSQL SECURITY DEFINER\b/', 'SQL SECURITY INVOKER', (string)$create);
        $write("DROP VIEW IF EXISTS {$quoted};\n{$create};\n\n");
    }
    $write("SET FOREIGN_KEY_CHECKS = 1;\nSET UNIQUE_CHECKS = 1;\n" . BACKUP_END_MARK . "\n");
    return ['tables' => count($tables), 'views' => count($views), 'rows' => $rowsTotal];
}

/** Comprueba que un respaldo .sql.gz esté completo (termina con la marca final). */
function backupIsComplete(string $path): bool
{
    $handle = @gzopen($path, 'rb');
    if ($handle === false) { return false; }
    $tail = '';
    while (!gzeof($handle)) {
        $chunk = gzread($handle, 65536);
        if ($chunk === false) { gzclose($handle); return false; }
        $tail = substr($tail . $chunk, -256);
    }
    gzclose($handle);
    return str_contains($tail, BACKUP_END_MARK);
}

/** Borra los respaldos más antiguos de un patrón y conserva los $keep más recientes. */
function pruneBackups(string $directory, string $pattern, int $keep): int
{
    $files = glob(rtrim($directory, '/') . '/' . $pattern) ?: [];
    rsort($files);
    $removed = 0;
    foreach (array_slice($files, max(1, $keep)) as $file) {
        if (is_file($file) && !is_link($file) && @unlink($file)) { $removed++; }
    }
    return $removed;
}
