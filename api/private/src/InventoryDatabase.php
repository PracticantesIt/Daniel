<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

function inventoryDatabase(string $path, array $old, callable $loadNew): array
{
    if (!str_starts_with($path,'/nueva/')) { return [$path,$old]; }
    $new = $loadNew();
    if (!is_array($new) || strlen($new['session_secret'] ?? '') < 48
        || empty($new['db']['database']) || empty($new['db']['user'])
        || strcasecmp($new['db']['database'],$old['db']['database']) === 0
        || strcasecmp($new['db']['user'],$old['db']['user']) === 0) {
        throw new HttpFailure(503,'Base nueva pendiente de configuración. Contacta a TI para completar la configuración.');
    }
    // Keep the original cookie, origin and paths for Base vieja.
    $config = array_replace($old, [
        'db'=>$new['db'], 'session_secret'=>$new['session_secret'], 'database_key'=>'nueva',
        'cookie_path'=>$old['base_path'].'api/nueva/',
        'initial_admin'=>$new['initial_admin'] ?? null,
    ]);
    $config['db']['signed_directory'] = dirname(__DIR__).'/documentos-firmados-nueva';
    return [substr($path,strlen('/nueva')),$config];
}
