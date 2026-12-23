<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

/** Etiquetas del resumen: cada cifra del tablero «Requiere atención» con su sección. */
const ATTENTION_LABELS = [
    'unsignedCustodies'=>['Resguardos sin firmar','#activos?tab=signed'],
    'openDepartures'=>['Bajas de personal abiertas','#activos?tab=departures'],
    'licensesExpired'=>['Licencias vencidas','#licencias'],
    'licensesDue'=>['Licencias por vencer en 90 días','#licencias'],
    'withoutPayroll'=>['Responsables con equipo y sin nómina','#activos?tab=reports&report=payroll'],
    'agingEquipment'=>['Equipos con 4 años o más desde la compra','#activos?tab=reports&report=purchases'],
];

/** Devuelve null cuando no hay nada pendiente: no se envía un correo vacío. Solo incluye cifras, nunca datos personales. */
function attentionDigestMessage(array $attention, string $appUrl): ?array
{
    $lines = [];
    foreach (ATTENTION_LABELS as $key=>[$label,$anchor]) {
        $count = $attention[$key] ?? null;
        if (is_int($count) && $count > 0) {
            $lines[] = '- '.$label.': '.$count.($key==='unsignedCustodies' && ($attention['unsignedOverWeek'] ?? 0) > 0
                ? ' ('.$attention['unsignedOverWeek'].' con más de 7 días)' : '')."\r\n  ".$appUrl.$anchor;
        }
    }
    if ($lines === []) { return null; }
    $text = "Resumen diario del inventario de TI. Estos pendientes requieren atención:\r\n\r\n"
        .implode("\r\n",$lines)."\r\n\r\nIT Querétaro · Grammer\r\n";
    return [
        'subject'=>'=?UTF-8?B?'.base64_encode('Inventario de TI: pendientes por atender').'?=',
        'content'=>chunk_split(base64_encode($text),76,"\r\n"),
        'headers'=>['MIME-Version'=>'1.0','Content-Type'=>'text/plain; charset=UTF-8','Content-Transfer-Encoding'=>'base64'],
    ];
}

trait ReadsAttentionRecipients
{
    /** Correos de los administradores activos que capturaron uno. */
    public function attentionRecipients(): array
    {
        return array_values(array_filter($this->query("SELECT u.correo FROM usuarios u
            WHERE u.activo=1 AND u.correo IS NOT NULL AND EXISTS (SELECT 1 FROM usuario_roles ur JOIN roles r ON r.id=ur.rol_id
                WHERE ur.usuario_id=u.id AND r.codigo='ADMIN') ORDER BY u.id")->fetchAll(\PDO::FETCH_COLUMN)));
    }
}
