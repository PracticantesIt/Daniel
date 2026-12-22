<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

const ASSET_WORKBOOK_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function workbookText(?string $value): string
{
    return htmlspecialchars($value ?? '', ENT_XML1 | ENT_QUOTES | ENT_SUBSTITUTE | ENT_DISALLOWED, 'UTF-8');
}

function assetExcelColumn(int $number): string
{
    $column = '';
    while ($number > 0) {
        $number--;
        $column = chr(65 + ($number % 26)) . $column;
        $number = intdiv($number, 26);
    }
    return $column;
}

/** Convierte 'AAAA-MM-DD' o 'AAAA-MM-DD HH:MM[:SS]' en número de serie de Excel; null si no es una fecha válida. */
function workbookDateSerial(string $value): ?array
{
    if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/D', $value, $m)) { return null; }
    $hour = (int)($m[4] ?? 0); $minute = (int)($m[5] ?? 0); $second = (int)($m[6] ?? 0);
    if ((int)$m[1] < 1901 || !checkdate((int)$m[2], (int)$m[3], (int)$m[1]) || $hour > 23 || $minute > 59 || $second > 59) { return null; }
    $days = intdiv(gmmktime(0, 0, 0, (int)$m[2], (int)$m[3], (int)$m[1]) - gmmktime(0, 0, 0, 12, 30, 1899), 86400);
    $fraction = ($hour * 3600 + $minute * 60 + $second) / 86400;
    return [rtrim(rtrim(sprintf('%.10F', $days + $fraction), '0'), '.'), isset($m[4])];
}

function assetWorksheet(array $columns, iterable $rows): string
{
    $lastColumn = assetExcelColumn(count($columns));
    $priority = 0;
    $dateColumns = [];
    foreach ($columns as $index => $column) {
        if (preg_match('/fecha|desde|hasta|\(UTC\)|inicio|fin de|vencimiento|verificación|asignada|liberada|renovación|^registro|compra|llegada/iu', $column)
            && !preg_match('/evidencia|referencia|código|serie|cuenta/iu', $column)) { $dateColumns[$index] = true; }
    }
    $xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        . '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>'
        . '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
        . '<sheetFormatPr defaultRowHeight="16"/><cols>';
    foreach ($columns as $index => $column) {
        $width = match ($column) {
            'Indicador' => 54,
            'Cantidad', 'Marca', 'Tipo', 'Estado', 'Origen' => 15,
            'Activo', 'Modelo', 'Detalle', 'Evidencia', 'Evidencia de recepción', 'Activos de apoyo', 'IMEI' => 34,
            'Custodio', 'Propietario', 'Ubicación', 'Área', 'Resultado' => 24,
            default => 19,
        };
        $index++;
        $xml .= '<col min="' . $index . '" max="' . $index . '" width="' . $width . '" customWidth="1"/>';
    }
    $xml .= '</cols><sheetData>';
    $writeRow = static function (int $number, array $values) use ($dateColumns): string {
        $section = count($values) === 1 && is_string($values[0]) && str_starts_with($values[0], '§');
        if ($section) { $values = [substr($values[0], 2)]; }
        $row = '<row r="' . $number . '"' . ($number === 1 ? ' ht="34" customHeight="1"' : '') . '>';
        $style = $number === 1 ? 1 : ($section ? 3 : 2);
        foreach ($values as $i => $value) {
            if ($value === null) {
                if (!$section && $number > 1) { $row .= '<c r="' . assetExcelColumn($i + 1) . $number . '" s="2"/>'; }
                continue;
            }
            $ref = assetExcelColumn($i + 1) . $number;
            if (is_int($value)) {
                $row .= '<c r="' . $ref . '" s="2"><v>' . $value . '</v></c>';
                continue;
            }
            if ($number > 1 && isset($dateColumns[$i]) && is_string($value) && ($date = workbookDateSerial($value)) !== null) {
                $row .= '<c r="' . $ref . '" s="' . ($date[1] ? 5 : 4) . '"><v>' . $date[0] . '</v></c>';
                continue;
            }
            $row .= '<c r="' . $ref . '" t="inlineStr" s="' . $style
                . '"><is><t xml:space="preserve">' . workbookText($value) . '</t></is></c>';
        }
        return $row . '</row>';
    };
    $number = 1;
    $xml .= $writeRow($number, $columns);
    foreach ($rows as $row) { $xml .= $writeRow(++$number, $row); }
    $xml .= '</sheetData>';
    if (!in_array('Indicador', $columns, true)) { $xml .= '<autoFilter ref="A1:' . $lastColumn . $number . '"/>'; }
    $status = array_search('Estado', $columns, true);
    if ($status !== false && $number > 1) {
        $range = assetExcelColumn($status + 1) . '2:' . assetExcelColumn($status + 1) . $number;
        $xml .= '<conditionalFormatting sqref="' . $range . '">';
        foreach (['Baja'=>0,'Extraviado'=>0,'Dañado'=>0,'Mantenimiento'=>1,'Por confirmar'=>1,'Operativo'=>2,'Activo'=>2] as $label => $dxf) {
            $xml .= '<cfRule type="cellIs" dxfId="' . $dxf . '" priority="' . (++$priority) . '" operator="equal"><formula>"' . $label . '"</formula></cfRule>';
        }
        $xml .= '</conditionalFormatting>';
    }
    return $xml . '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>'
        . '<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>';
}

function workbookAssetStatus(array $asset): string
{
    return match ($asset['status']) {
        'LEGADO_0' => match ($asset['type']) {
            'TELEFONO' => 'Por confirmar',
            'OTRO' => 'Baja',
            default => 'Almacén',
        },
        'LEGADO_1', 'OPERATIVO' => 'Operativo',
        'LEGADO_2', 'MANTENIMIENTO' => 'Mantenimiento',
        'LEGADO_3', 'BAJA' => 'Baja',
        'ALMACEN' => 'Almacén',
        'ACTIVO' => 'Activo',
        'DANADO' => 'Dañado',
        'EXTRAVIADO' => 'Extraviado',
        default => $asset['status'],
    };
}

function workbookAssetSupport(array $links): ?string
{
    if ($links === []) { return null; }
    $text = implode("\n",$links);
    if (strlen($text) <= 32000) { return $text; }
    $lastLine = strrpos(substr($text,0,32000),"\n");
    return substr($text,0,$lastLine === false ? 0 : $lastLine) . "\nConsulta todos los vínculos en la ficha del activo.";
}

function assetWorkbook(array $report, string $kind = 'equipos'): DocumentDownload
{
    if (!in_array($kind, ['equipos','licencias'], true)) { throw new \InvalidArgumentException('ASSET_WORKBOOK_KIND'); }
    $managed = array_column($report['licenses'] ?? [],null,'id');
    $assetRows = static function (bool $unassigned = false) use ($report,$managed): iterable {
        foreach ($report['assets'] as $asset) {
            if ($unassigned && ($asset['kind'] !== 'equipo' || $asset['custodian'] !== null || workbookAssetStatus($asset) === 'Baja')) { continue; }
            $license = $asset['kind'] === 'catalogo' && $asset['category'] === 'SOFTWARE' ? ($managed[$asset['id']] ?? null) : null;
            yield [
                $asset['id'],$asset['kind'] === 'equipo' ? 'Equipo' : 'Catálogo',$asset['code'],$asset['name'],
                $asset['type'] ?? $asset['category'],$asset['brand'],$asset['kind'] === 'equipo' ? $asset['name'] : null,$asset['type'] === 'TELEFONO' ? null : $asset['serial'],$asset['imeis'],
                ($asset['responsibles'] ?? []) !== [] ? implode(', ',array_column($asset['responsibles'],'name')) : $asset['custodian'],
                $asset['department'],$asset['location'],$asset['purchaseDate'],$asset['owner'],workbookAssetStatus($asset),
                $asset['classification'],$asset['confidentiality'],$asset['integrity'],$asset['availability'],$asset['lastVerified'],
                $asset['kind'] === 'catalogo' ? workbookAssetSupport($report['support'][$asset['id']] ?? []) : null,
                $asset['followup'] === 'nuevo' ? 'Nuevo desde 18/11/2026' : 'Registro anterior',
                $asset['registeredAt'],$asset['arrivalDate'],$license ? $license['provider'] : $asset['provider'],
                $license ? $license['start'] : $asset['licenseStart'],$license ? $license['end'] : $asset['licenseEnd'],
                $license ? $license['reference'] : $asset['contractReference'],
            ];
        }
    };
    $licenseRows = static function () use ($report,$managed): iterable {
        foreach ($report['assets'] as $asset) {
            if ($asset['category'] !== 'SOFTWARE' || $asset['kind'] !== 'catalogo') { continue; }
            $current = $managed[$asset['id']] ?? null;
            if ($current) {
                yield [$asset['id'],$asset['code'],$asset['name'],$current['manager'],$current['owner'],$current['area'],$current['provider'],
                    $current['start'],$current['end'],$current['reference'],$asset['followup']==='nuevo' ? 'Nuevo' : 'Registro anterior',
                    $asset['registeredAt'],$asset['arrivalDate'],$current['status'],$current['edition'],$current['mode'],
                    $current['term'],$current['coverage'],$current['seats'],$current['assigned'],$current['available'],
                    $current['scheduledRenewal'] ?? null];
                continue;
            }
            yield [
                $asset['id'],$asset['code'],$asset['name'],$asset['custodian'],$asset['owner'],$asset['department'],
                $asset['provider'],$asset['licenseStart'],$asset['licenseEnd'],$asset['contractReference'],
                $asset['followup'] === 'nuevo' ? 'Nuevo desde 18/11/2026' : 'Registro anterior',
                $asset['registeredAt'],$asset['arrivalDate'],workbookAssetStatus($asset),
            ];
        }
    };
    $licenseAssignments = static function () use ($report): iterable {
        foreach ($report['licenseAssignments'] ?? [] as $a) {
            $devices = array_map(static fn(array $device): string => $device['name'] . ' · ' . ($device['detail'] ?? 'ID '.$device['id']),
                $a['installations'] ?? []);
            yield [$a['code'],$a['name'],$a['targetMode'],$a['target'],$a['assignedAt'],$a['assignedBy'],$a['assignReference'],
                $a['releasedAt'],$a['releasedBy'],$a['releaseReference'],$a['account'] ?? null,implode("\n",$devices)];
        }
    };
    $licensePeriods = static function () use ($report): iterable {
        foreach ($report['licensePeriods'] ?? [] as $p) {
            yield [$p['code'],$p['name'],$p['term'],$p['start'],$p['end'],$p['seats'],$p['provider'],$p['reference'],$p['created'],$p['actor']];
        }
    };
    $receipts = [];
    foreach ($report['movements'] as $movement) {
        if ($movement['type'] === 'RECEPCION' && $movement['assignmentId'] !== null) {
            $receipts[$movement['assignmentId']] ??= $movement;
        }
    }
    $assignmentRows = static function (bool $current) use ($report, $receipts): iterable {
        foreach ($report['assignments'] as $assignment) {
            if ($current && $assignment['until'] !== null) { continue; }
            $receipt = $receipts[$assignment['id']] ?? null;
            yield [
                $assignment['id'],$assignment['equipmentId'],$assignment['code'],$assignment['model'],$assignment['responsible'],
                $assignment['area'],$assignment['location'],$assignment['from'],$assignment['until'],$assignment['deliveredBy'],
                $assignment['closedBy'],$receipt['date'] ?? null,$receipt['evidence'] ?? null,$report['signed'][$assignment['id']] ?? null,
            ];
        }
        if ($current) {
            foreach ($report['assets'] as $asset) {
                if ($asset['kind'] === 'catalogo' && $asset['custodian'] !== null && $asset['status'] !== 'BAJA') {
                    yield [null,$asset['id'],$asset['code'],$asset['name'],$asset['custodian'],$asset['department'],$asset['location']];
                }
            }
        }
    };
    $transferRows = static function () use ($report, $receipts): iterable {
        $previousByAssignment = [];
        $groups = [];
        foreach ($report['assignments'] as $assignment) {
            if ($assignment['responsibleId'] !== null) { $groups[$assignment['equipmentId']][] = $assignment; }
        }
        foreach ($groups as $assignments) {
            usort($assignments,static fn(array $a,array $b): int => strcmp($a['from'],$b['from']));
            $closed = array_values(array_filter($assignments,static fn(array $row): bool => $row['until'] !== null));
            usort($closed,static fn(array $a,array $b): int => strcmp($a['until'],$b['until']));
            $different = [];
            foreach ($closed as $index=>$row) {
                $different[$index] = $index === 0 ? -1 :
                    ($closed[$index-1]['responsibleId'] === $row['responsibleId'] ? $different[$index-1] : $index-1);
            }
            $open = false; $furthestEnd = null;
            for ($start=0,$length=count($assignments); $start<$length;) {
                $when=$assignments[$start]['from'];
                $end=$start+1;
                while ($end<$length && $assignments[$end]['from']===$when) { $end++; }
                $alreadyShared=$open || ($furthestEnd!==null && strcmp($furthestEnd,$when)>0);
                if (!$alreadyShared) {
                    $low=0; $high=count($closed)-1; $candidate=-1;
                    while ($low<=$high) {
                        $middle=intdiv($low+$high,2);
                        if (strcmp($closed[$middle]['until'],$when)<=0) { $candidate=$middle; $low=$middle+1; }
                        else { $high=$middle-1; }
                    }
                    for ($index=$start;$index<$end;$index++) {
                        $previous=$candidate;
                        if ($previous>=0 && $closed[$previous]['responsibleId']===$assignments[$index]['responsibleId']) {
                            $previous=$different[$previous];
                        }
                        if ($previous>=0) { $previousByAssignment[$assignments[$index]['id']]=$closed[$previous]; }
                    }
                }
                for ($index=$start;$index<$end;$index++) {
                    $until=$assignments[$index]['until'];
                    if ($until===null) { $open=true; }
                    elseif ($furthestEnd===null || strcmp($until,$furthestEnd)>0) { $furthestEnd=$until; }
                }
                $start=$end;
            }
        }
        foreach ($report['assignments'] as $assignment) {
            $previous = $previousByAssignment[$assignment['id']] ?? null;
            if ($previous === null) { continue; }
            $receipt = $receipts[$assignment['id']] ?? null;
            yield [
                $assignment['equipmentId'],$assignment['code'],$assignment['model'],
                $previous['responsible'],$assignment['responsible'],$previous['area'],$assignment['area'],
                $previous['location'],$assignment['location'],$assignment['from'],
                $previous['id'],$assignment['id'],$assignment['deliveredBy'],
                $receipt['date'] ?? null,$receipt['evidence'] ?? null,$report['signed'][$assignment['id']] ?? null,
            ];
        }
    };
    $eventRows = static function (string $type) use ($report): iterable {
        foreach ($report['movements'] as $movement) {
            if ($movement['type'] === $type) {
                yield [
                    $movement['id'],$movement['assetId'],$movement['kind'] === 'equipo' ? 'Equipo' : 'Catálogo',
                    $movement['code'],$movement['name'],$movement['date'],$movement['outcome'],$movement['custodian'],
                    $movement['actor'],$movement['detail'],$movement['evidence'],$movement['assignmentId'],
                    ...($type === 'DISPOSICION' ? [
                        $movement['disposal']['authorizedBy'] ?? null,$movement['disposal']['authorization'] ?? null,
                        $movement['disposal']['wipeMethod'] ?? null,$movement['disposal']['wipeEvidence'] ?? null,
                        $movement['disposal']['disposedBy'] ?? null,
                    ] : []),
                ];
            }
        }
    };
    $traceRows = static function () use ($report): iterable {
        foreach ($report['trace'] as $entry) {
            yield [
                $entry['assetId'],$entry['kind'],$entry['name'],$entry['typeLabel'],$entry['date'],$entry['recordedAt'],
                $entry['actor'],$entry['outcome'],$entry['from'],$entry['to'],$entry['oldLocation'],$entry['newLocation'],
                $entry['detail'],$entry['evidence'],
            ];
        }
    };
    $assetColumns = ['ID','Origen','Código','Activo','Tipo','Marca','Modelo','Serie','IMEI','Custodio','Área','Ubicación','Fecha de compra',
        'Propietario','Estado','Clasificación','Confidencialidad','Integridad','Disponibilidad','Última verificación','Activos de apoyo',
        'Etapa de seguimiento','Registro en el sistema (UTC)','Fecha real de llegada','Proveedor','Inicio de vigencia','Fin de vigencia','Referencia del contrato'];
    $licenseColumns = ['ID','Código','Licencia o software','Responsable','Propietario','Área','Proveedor','Inicio de vigencia',
        'Fin de vigencia','Referencia del contrato','Etapa de seguimiento','Registro en el sistema (UTC)','Fecha real de llegada','Estado',
        'Edición','Modalidad','Vigencia contractual','Cobertura','Cupos','Asignados','Disponibles','Renovación programada'];
    $assignmentColumns = ['ID asignación','ID activo','Código','Modelo','Custodio','Área','Ubicación','Desde (UTC)','Hasta (UTC)','Entregó','Cerró','Fecha recepción','Evidencia de recepción','ID PDF firmado'];
    $transferColumns = ['ID activo','Código','Modelo','Custodio anterior','Custodio nuevo','Área anterior','Área nueva',
        'Ubicación anterior','Ubicación nueva','Fecha de transferencia (UTC)','ID asignación anterior','ID asignación nueva',
        'Entregó','Fecha recepción','Evidencia de recepción','ID PDF firmado'];
    $eventColumns = ['ID movimiento','ID activo','Origen','Código','Activo','Fecha','Resultado','Custodio','Registró','Detalle','Evidencia','ID asignación'];
    $summaryRows = static function () use ($report): iterable {
        $byStatus = $byType = [];
        $equipment = $catalog = $unassigned = 0;
        foreach ($report['assets'] as $asset) {
            if ($asset['kind'] !== 'equipo') { $catalog++; continue; }
            $equipment++;
            $state = workbookAssetStatus($asset);
            $byStatus[$state] = ($byStatus[$state] ?? 0) + 1;
            $type = (string)($asset['type'] ?? 'Sin tipo');
            $byType[$type] = ($byType[$type] ?? 0) + 1;
            if ($asset['custodian'] === null && $state !== 'Baja') { $unassigned++; }
        }
        ksort($byStatus); ksort($byType);
        yield ['§ Inventario de equipos'];
        yield ['Equipos registrados',$equipment];
        yield ['Equipos sin responsable (sin contar bajas)',$unassigned];
        yield ['Activos de catálogo (información y apoyo)',$catalog];
        yield ['§ Equipos por estado'];
        foreach ($byStatus as $name => $count) { yield [$name,$count]; }
        yield ['§ Equipos por tipo'];
        foreach ($byType as $name => $count) { yield [$name,$count]; }
        yield ['§ Registros del ciclo de vida'];
        yield ['Asignaciones vigentes',count(array_filter($report['assignments'] ?? [],static fn(array $row): bool => $row['until'] === null))];
        yield ['Generado (UTC)',gmdate('Y-m-d H:i')];
    };
    $sheets = [
        ['Resumen',['Indicador','Cantidad'],$summaryRows()],
        ['Activos',$assetColumns,$assetRows()],
        ['Asignaciones',$assignmentColumns,$assignmentRows(true)],
        ['Transferencias',$transferColumns,$transferRows()],
        ['Devoluciones',$eventColumns,$eventRows('DEVOLUCION')],
        ['Disposición',[...$eventColumns,'Autorizó','Autorización','Método de borrado','Evidencia de borrado','Responsable de disposición'],
            $eventRows('DISPOSICION')],
        ['Verificación anual',$eventColumns,$eventRows('VERIFICACION')],
        ['Sin responsable',$assetColumns,$assetRows(true)],
        ['Movimientos',['ID activo','Origen','Activo','Movimiento','Fecha','Registro (UTC)','Registró','Resultado','Custodio anterior',
            'Custodio nuevo','Ubicación anterior','Ubicación nueva','Detalle','Evidencia'],$traceRows()],
        ['Histórico de asignaciones',$assignmentColumns,$assignmentRows(false)],
    ];
    if ($kind === 'licencias') {
        $sheets = [['Licencias',$licenseColumns,$licenseRows()]];
    }
    if ($kind === 'licencias' && isset($report['licenses'])) {
        $sheets[] = ['Asignaciones de licencias',['Código','Licencia','Modalidad','Destino','Asignada (UTC)','Asignó','Referencia de asignación',
            'Liberada (UTC)','Liberó','Referencia de retiro','Cuenta','Equipos instalados'],$licenseAssignments()];
        $sheets[] = ['Periodos de licencias',['Código','Licencia','Vigencia contractual','Inicio','Vencimiento','Cupos','Proveedor','Referencia',
            'Registro (UTC)','Registró'],$licensePeriods()];
    }

    $file = tempnam(sys_get_temp_dir(), 'grammer-activos-');
    if ($file === false) { throw new \RuntimeException('ASSET_WORKBOOK_TEMP'); }
    $zip = new \ZipArchive();
    try {
        if ($zip->open($file, \ZipArchive::OVERWRITE) !== true) { throw new \RuntimeException('ASSET_WORKBOOK_OPEN'); }
        $prologue = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
        $package = 'http://schemas.openxmlformats.org/package/2006/';
        $office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
        $main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
        $mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
        $book = $prologue . '<workbook xmlns="' . $main . '" xmlns:r="' . $office . '"><bookViews><workbookView/></bookViews><sheets>';
        $rel = $prologue . '<Relationships xmlns="' . $package . 'relationships">'
            . '<Relationship Id="styles" Type="' . $office . '/styles" Target="styles.xml"/>';
        $types = $prologue . '<Types xmlns="' . $package . 'content-types">'
            . '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            . '<Default Extension="xml" ContentType="application/xml"/>'
            . '<Override PartName="/xl/workbook.xml" ContentType="' . $mime . 'sheet.main+xml"/>'
            . '<Override PartName="/xl/styles.xml" ContentType="' . $mime . 'styles+xml"/>';
        foreach ($sheets as $index => [$name,$columns,$rows]) {
            $number = $index + 1;
            $path = 'worksheets/sheet' . $number . '.xml';
            $book .= '<sheet name="' . workbookText($name) . '" sheetId="' . $number . '" r:id="sheet' . $number . '"/>';
            $rel .= '<Relationship Id="sheet' . $number . '" Type="' . $office . '/worksheet" Target="' . $path . '"/>';
            $types .= '<Override PartName="/xl/' . $path . '" ContentType="' . $mime . 'worksheet+xml"/>';
            if (!$zip->addFromString('xl/' . $path, assetWorksheet($columns, $rows))) {
                throw new \RuntimeException('ASSET_WORKBOOK_SHEET');
            }
        }
        $styles = $prologue . '<styleSheet xmlns="' . $main . '">'
            . '<numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy hh:mm"/></numFmts>'
            . '<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font>'
            . '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>'
            . '<font><b/><sz val="12"/><color rgb="FF123C60"/><name val="Calibri"/></font></fonts>'
            . '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
            . '<fill><patternFill patternType="solid"><fgColor rgb="FF123C60"/><bgColor indexed="64"/></patternFill></fill>'
            . '<fill><patternFill patternType="solid"><fgColor rgb="FFDCE9F5"/><bgColor indexed="64"/></patternFill></fill></fills>'
            . '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>'
            . '<border><left style="thin"><color rgb="FFBFC8D2"/></left><right style="thin"><color rgb="FFBFC8D2"/></right>'
            . '<top style="thin"><color rgb="FFBFC8D2"/></top><bottom style="thin"><color rgb="FFBFC8D2"/></bottom><diagonal/></border></borders>'
            . '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            . '<cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
            . '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>'
            . '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>'
            . '<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>'
            . '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf>'
            . '<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf></cellXfs>'
            . '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
            . '<dxfs count="3">'
            . '<dxf><font><b/><color rgb="FF9C0006"/></font><fill><patternFill><bgColor rgb="FFFFC7CE"/></patternFill></fill></dxf>'
            . '<dxf><font><color rgb="FF9C5700"/></font><fill><patternFill><bgColor rgb="FFFFEB9C"/></patternFill></fill></dxf>'
            . '<dxf><font><color rgb="FF006100"/></font><fill><patternFill><bgColor rgb="FFC6EFCE"/></patternFill></fill></dxf>'
            . '</dxfs></styleSheet>';
        $parts = [
            '[Content_Types].xml'=>$types . '</Types>',
            '_rels/.rels'=>$prologue . '<Relationships xmlns="' . $package . 'relationships"><Relationship Id="workbook" Type="'
                . $office . '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
            'xl/workbook.xml'=>$book . '</sheets></workbook>',
            'xl/_rels/workbook.xml.rels'=>$rel . '</Relationships>',
            'xl/styles.xml'=>$styles,
        ];
        foreach ($parts as $path => $xml) {
            if (!$zip->addFromString($path, $xml)) { throw new \RuntimeException('ASSET_WORKBOOK_PART'); }
        }
        if (!$zip->close()) { throw new \RuntimeException('ASSET_WORKBOOK_CLOSE'); }
        $bytes = file_get_contents($file);
        if ($bytes === false || $bytes === '') { throw new \RuntimeException('ASSET_WORKBOOK_READ'); }
        return new DocumentDownload($bytes, 'inventario-' . $kind . '-' . gmdate('Y-m-d') . '.xlsx', null, ASSET_WORKBOOK_MIME);
    } finally {
        unset($zip);
        unlink($file);
    }
}
