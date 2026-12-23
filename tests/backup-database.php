<?php
declare(strict_types=1);
require __DIR__.'/support.php';
require dirname(__DIR__).'/api/private/src/Backup.php';
if (!getenv('TEST_DB_HOST')) { echo "Respaldo pendiente de MariaDB de pruebas.\n"; exit; }
if (getenv('TEST_DB_NAME')!=='inventario_test') { throw new RuntimeException('Solo se permite inventario_test.'); }
$db=['host'=>getenv('TEST_DB_HOST'),'port'=>(int)(getenv('TEST_DB_PORT')?:3306),'user'=>getenv('TEST_DB_USER'),'password'=>getenv('TEST_DB_PASS'),'database'=>'inventario_test'];
$admin=new PDO('mysql:host='.$db['host'].';port='.$db['port'].';charset=utf8mb4',$db['user'],$db['password'],[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$restoreName='inventario_test_respaldo';
$file=tempnam(sys_get_temp_dir(),'respaldo').'.sql.gz';
try {
    scenario('MariaDB respaldo: exporta tablas y vistas y restaura una copia idéntica', function () use ($db,$admin,$restoreName,$file) {
        $source=Inventory\backupPdo($db);
        // Una fila con bytes binarios, comillas y saltos de línea comprueba el escape de valores.
        $source->exec("DELETE FROM auditoria_eventos WHERE accion='PRUEBA_RESPALDO'");
        $source->prepare('INSERT INTO auditoria_eventos (accion,entidad,motivo) VALUES (?,?,?)')->execute(['PRUEBA_RESPALDO','respaldo',"línea 1\nlínea 'dos' \"tres\" \\ fin"]);
        $out=gzopen($file,'wb9');
        $summary=Inventory\writeDatabaseBackup($source,$out,'prueba');
        gzclose($out);
        check($summary['tables']>=40 && $summary['rows']>0,'El respaldo recorre las tablas con datos.');
        check(Inventory\backupIsComplete($file),'El respaldo termina con su marca final.');
        $text=implode('',gzfile($file));
        check(!str_contains($text,'password_hash') || !preg_match('/INSERT INTO `sesiones_usuario`/',$text),'Las sesiones solo llevan estructura.');
        check(!str_contains($text,'DEFINER='),'Las vistas se respaldan sin creador fijo.');
        $truncated=tempnam(sys_get_temp_dir(),'cortado').'.sql.gz';
        $part=gzopen($truncated,'wb9'); gzwrite($part,substr($text,0,max(10,intdiv(strlen($text),2)))); gzclose($part);
        check(!Inventory\backupIsComplete($truncated),'Un respaldo cortado se detecta como incompleto.');
        unlink($truncated);

        $admin->exec("DROP DATABASE IF EXISTS `$restoreName`");
        $admin->exec("CREATE DATABASE `$restoreName` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
        try {
            $target=new PDO('mysql:host='.$db['host'].';port='.$db['port'].';dbname='.$restoreName.';charset=utf8mb4',$db['user'],$db['password'],[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
            $target->exec($text);
            $tables=$source->query("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA='inventario_test' AND TABLE_TYPE='BASE TABLE'")->fetchAll(PDO::FETCH_COLUMN);
            foreach ($tables as $table) {
                $restored=(int)$target->query("SELECT COUNT(*) FROM `$table`")->fetchColumn();
                $expected=in_array($table,Inventory\BACKUP_STRUCTURE_ONLY,true) ? 0 : (int)$source->query("SELECT COUNT(*) FROM `$table`")->fetchColumn();
                check($restored===$expected,"La tabla $table se restauró con $restored filas y se esperaban $expected.");
                if (!in_array($table,Inventory\BACKUP_STRUCTURE_ONLY,true)) {
                    $a=$source->query("CHECKSUM TABLE `$table`")->fetch(PDO::FETCH_NUM)[1];
                    $b=$target->query("CHECKSUM TABLE `$table`")->fetch(PDO::FETCH_NUM)[1];
                    check($a===$b,"La tabla $table cambió al restaurarse.");
                }
            }
            $views=fn(PDO $pdo,string $schema)=>$pdo->query("SELECT TABLE_NAME FROM information_schema.VIEWS WHERE TABLE_SCHEMA='$schema' ORDER BY 1")->fetchAll(PDO::FETCH_COLUMN);
            check($views($source,'inventario_test')===$views($target,$restoreName) && $views($target,$restoreName)!==[],'Las vistas se restauran.');
            $note=$target->query("SELECT motivo FROM auditoria_eventos WHERE accion='PRUEBA_RESPALDO'")->fetchColumn();
            check($note==="línea 1\nlínea 'dos' \"tres\" \\ fin",'Comillas, saltos y diagonales sobreviven al respaldo.');
        } finally {
            $admin->exec("DROP DATABASE IF EXISTS `$restoreName`");
            $source->exec("DELETE FROM auditoria_eventos WHERE accion='PRUEBA_RESPALDO'");
        }
    });
    scenario('MariaDB respaldo: conserva los más recientes y borra los antiguos', function () {
        $dir=sys_get_temp_dir().'/respaldos-'.bin2hex(random_bytes(4)); mkdir($dir);
        foreach (['20260101','20260102','20260103','20260104'] as $day) { file_put_contents("$dir/inventario-nueva-$day-000000.sql.gz",'x'); }
        file_put_contents("$dir/otro.txt",'x');
        check(Inventory\pruneBackups($dir,'inventario-nueva-*.sql.gz',2)===2,'Borra los dos más antiguos.');
        check(array_map('basename',glob("$dir/inventario-nueva-*"))===['inventario-nueva-20260103-000000.sql.gz','inventario-nueva-20260104-000000.sql.gz'],'Quedan los dos más recientes.');
        check(is_file("$dir/otro.txt"),'No toca archivos de otro patrón.');
        array_map('unlink',glob("$dir/*")); rmdir($dir);
    });
} finally { @unlink($file); }
echo "2 escenarios de respaldo con MariaDB aprobados.\n";
