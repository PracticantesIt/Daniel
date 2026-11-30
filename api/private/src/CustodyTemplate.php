<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }
require_once __DIR__.'/CustodyEquipment.php';

final class Money
{
    public readonly string $value;
    public readonly int $cents;
    public function __construct(mixed $value)
    {
        if (!is_string($value) || !preg_match('/^(0|[1-9][0-9]{0,9})(?:\.([0-9]{1,2}))?$/D', $value, $match)) {
            throw new HttpFailure(400, 'Introduce un precio sin comas y con un máximo de dos decimales.');
        }
        $fraction = str_pad($match[2] ?? '', 2, '0');
        $this->value = $match[1] . '.' . $fraction;
        $this->cents = (int)$match[1] * 100 + (int)$fraction;
    }
    public function documentText(Currency $currency=Currency::MXN): string
    {
        if ($currency===Currency::USD) { return $this->value; }
        [$whole, $fraction] = explode('.', $this->value);
        $grouped = preg_replace('/\B(?=(?:[0-9]{3})+(?![0-9]))/', ',', $whole);
        return $grouped . ($fraction === '00' ? '' : '.' . $fraction);
    }
}
final class CustodyFields
{
    public function __construct(public readonly string $date, public readonly Money $amount, public readonly string $model, public readonly ?CustodyEquipment $equipment=null) {}
    public static function parse(array $body): self
    {
        $date = $body['date'] ?? null;
        if (!is_string($date) || !preg_match('/^(20[0-9]{2})-([0-9]{2})-([0-9]{2})$/D', $date, $m) || !checkdate((int)$m[2], (int)$m[3], (int)$m[1])) {
            throw new HttpFailure(400, 'Selecciona una fecha válida entre 2000 y 2099.');
        }
        return new self($date, new Money($body['amount'] ?? null), dataText($body['model'] ?? null, 150));
    }
}
final class DocumentDownload
{
    public function __construct(
        public readonly string $bytes,
        public readonly string $filename,
        public readonly ?string $documentId = null,
        public readonly string $contentType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        public readonly bool $inline = false,
    ) {}
}
final class CustodyTemplate
{
    public function __construct(private ?string $source = null, private ?string $manifestPath = null) {}
    public function sourceHash(): string { return $this->manifest()['sourceSha256']; }
    public function currency(): Currency { return Currency::parse($this->manifest()['defaults']['currency']??'MXN'); }
    public function forEquipmentType(string $type): self
    {
        if($this->source!==null||$this->manifestPath!==null||$type==='TELEFONO')return$this;
        return new self(dirname(__DIR__).'/templates/resguardo-computo.docx',dirname(__DIR__).'/templates/resguardo-computo.json');
    }
    private function manifest(): array
    {
        $path = $this->manifestPath ?? dirname(__DIR__) . '/templates/resguardo-celular.json';
        $manifest = json_decode((string)file_get_contents($path), true, 32, JSON_THROW_ON_ERROR);
        if (!is_array($manifest) || !in_array($manifest['version']??'',['resguardo-celular-v1','resguardo-computo-v1'],true)) { throw new \RuntimeException('CUSTODY_MANIFEST'); }
        return $manifest;
    }

    private function titleAlignmentOffset(string $xml,int $offset): int
    {
        $before=substr($xml,0,$offset);
        $start=strrpos($before,'<w:pPr>');
        if ($start===false || strrpos($before,'</w:p>')>$start ||
            !preg_match('/<w:rPr(?=\s|>)|<w:sectPr(?=\s|>)|<\/w:pPr>/', $before, $match, PREG_OFFSET_CAPTURE,$start)) {
            throw new \RuntimeException('CUSTODY_SIGNATURE_PARAGRAPH');
        }
        return $match[0][1];
    }

    private function sharedBody(CustodyFields $fields): string
    {
        $equipment = $fields->equipment;
        $paragraph = static function (string $value, int $size = 20, bool $bold = false): string {
            $text = htmlspecialchars($value, ENT_XML1 | ENT_QUOTES, 'UTF-8');
            return '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="230" w:lineRule="auto"/></w:pPr><w:r><w:rPr>'
                . ($bold ? '<w:b/>' : '') . '<w:sz w:val="'.$size.'"/></w:rPr><w:t xml:space="preserve">'.$text.'</w:t></w:r></w:p>';
        };
        $phone = $equipment->type === 'TELEFONO';
        $identifier = $phone ? implode(', ',$equipment->imeis) : $equipment->serial;
        $names = count($equipment->signers) <= 4 ? implode(', ',array_column($equipment->signers,'name')) : 'Las personas enlistadas';
        $body = $paragraph('GRAMMER  |  IT QUERÉTARO',24,true)
            . $paragraph($phone ? 'Resguardo compartido de teléfono celular' : 'Resguardo compartido de equipo',30,true)
            . $paragraph('Fecha de entrega  '.$fields->date)
            . $paragraph('Modelo  '.$fields->model,22,true)
            . $paragraph(($phone ? 'IMEI  ' : 'Serie  ').($identifier !== '' ? $identifier : 'Sin registro'))
            . $paragraph('Precio  '.$this->currency()->value.' $'.$fields->amount->documentText($this->currency()))
            . $paragraph('Condición  '.$equipment->condition)
            . $paragraph('Accesorios  '.($equipment->accessories ?: 'Sin registro'))
            . $paragraph($names.' confirman que recibieron el equipo descrito para realizar sus actividades de trabajo.')
            . $paragraph('Entregó por TI  ______________________________________',20,true)
            . $paragraph('Recibieron el equipo',22,true);
        $columns = count($equipment->signers) <= 2 ? 2 : (count($equipment->signers) <= 18 ? 3 : 5);
        $width = (int)floor(10800 / $columns);
        $body .= '<w:tbl><w:tblPr><w:tblW w:w="10800" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>'
            . str_repeat('<w:gridCol w:w="'.$width.'"/>',$columns).'</w:tblGrid>';
        foreach (array_chunk($equipment->signers,$columns) as $row) {
            $body .= '<w:tr><w:trPr><w:cantSplit/></w:trPr>';
            foreach (array_pad($row,$columns,null) as $person) {
                $body .= '<w:tc><w:tcPr><w:tcW w:type="dxa" w:w="'.$width.'"/></w:tcPr>';
                $body .= $person === null ? '<w:p/>' : $paragraph(' ')
                    . $paragraph('_________________',16)
                    . $paragraph($person['name'],$columns > 3 ? 14 : 18,true)
                    . ($person['area'] ? $paragraph($person['area'],16) : '');
                $body .= '</w:tc>';
            }
            $body .= '</w:tr>';
        }
        return '<w:body>'.$body.'</w:tbl><w:sectPr><w:pgSz w:w="12240" w:h="15840"/>'
            . '<w:pgMar w:top="630" w:right="720" w:bottom="630" w:left="720"/></w:sectPr></w:body>';
    }

    public function render(CustodyFields $fields): string
    {
        if (!class_exists(\ZipArchive::class)) { throw new \RuntimeException('ZIP_UNAVAILABLE'); }
        $manifest = $this->manifest();
        $source = $this->source ?? dirname(__DIR__) . '/templates/resguardo-celular.docx';
        $bytes = file_get_contents($source);
        if (!is_string($bytes) || !hash_equals($manifest['sourceSha256'], hash('sha256', $bytes))) { throw new \RuntimeException('CUSTODY_TEMPLATE_INTEGRITY'); }
        $temporary = tempnam(sys_get_temp_dir(), 'inv-doc-');
        if ($temporary === false) { throw new \RuntimeException('CUSTODY_TEMP'); }
        $zip = new \ZipArchive();
        $opened = false;
        try {
            chmod($temporary, 0600);
            if (file_put_contents($temporary, $bytes) !== strlen($bytes) || $zip->open($temporary) !== true) { throw new \RuntimeException('CUSTODY_ZIP'); }
            $opened = true;
            $xml = $zip->getFromName($manifest['part']);
            if (!is_string($xml) || !hash_equals($manifest['documentXmlSha256'], hash('sha256', $xml))) { throw new \RuntimeException('CUSTODY_XML_INTEGRITY'); }
            preg_match_all('/<w:t(?:\s[^>]*)?>(.*?)<\/w:t>/s', $xml, $matches, PREG_OFFSET_CAPTURE);
            if (count($matches[1]) !== $manifest['textNodeCount']) { throw new \RuntimeException('CUSTODY_NODES'); }
            $months = ['ENERO','FEBRERO','MARZO','ABRIL','MAYO','JUNIO','JULIO','AGOSTO','SEPTIEMBRE','OCTUBRE','NOVIEMBRE','DICIEMBRE'];
            [$year, $month, $day] = explode('-', $fields->date);
            $amount = $fields->amount->documentText($this->currency());
            $modelSlots = $manifest['slots']['model'];
            $models = $fields->model === $manifest['defaults']['model'] ? array_column($modelSlots, 'expected') : array_merge([$fields->model], array_fill(0, count($modelSlots)-1, ''));
            $paddingCount=count($manifest['slots']['datePadding']);$defaultMonth=substr($manifest['defaults']['date'],5,2);
            $padding=$paddingCount>1&&$month===$defaultMonth?array_column($manifest['slots']['datePadding'],'expected'):array_merge(array_fill(0,$paddingCount-1,''),[str_repeat(' ',$manifest['monthPadding'][(int)$month-1])]);
            // The original uses spaces to position the date. Longer months need fewer
            // of those spaces to keep the full date on its original single line.
            $values = ['datePadding'=>$padding, 'day'=>[$day], 'month'=>[$months[(int)$month-1]], 'yearPrefix'=>[($manifest['yearPrefix']??' DEL ').substr($year,0,3)], 'yearTail'=>[substr($year,3)],
                'amountLead'=>[substr($amount,0,1)], 'amountTail'=>[substr($amount,1)], 'amountMain'=>[$amount.' '], 'amountObservation'=>[$amount.(!empty($manifest['amountTrailingSpace'])?' ':'')],
                'amountSuffix'=>[str_ends_with($fields->amount->value,'.00') ? '.-' : ''], 'model'=>$models];
            $slots=$manifest['slots'];
            if($fields->equipment!==null&&isset($manifest['dataSlots'])){$slots=array_merge($slots,$manifest['dataSlots']);$values=array_merge($values,$fields->equipment->values($manifest));}
            $people = $fields->equipment?->signers ?? [];
            $sharedPhone = $fields->equipment?->type === 'TELEFONO' && count($people) >= 2 && count($people) <= 4;
            if ($sharedPhone) {
                $names = array_column($people,'name');
                $last = array_pop($names);
                $values['recipient'] = [implode(', ',$names).(preg_match('/^i(?![aeou])|^hi(?![aeou])/iu',$last) ? ' e ' : ' y ').$last];
            }
            $edits = [];
            foreach ($slots as $key=>$entries) {
                foreach ($entries as $position=>$slot) {
                    [$text,$offset] = $matches[1][$slot['index']];
                    $decoded=html_entity_decode($text, ENT_XML1|ENT_QUOTES, 'UTF-8');
                    if(isset($slot['expectedSha256'])?!hash_equals($slot['expectedSha256'],hash('sha256',$decoded)):$decoded!==$slot['expected']) { throw new \RuntimeException('CUSTODY_SLOT'); }
                    $replacement = htmlspecialchars($values[$key][$position], ENT_XML1|ENT_QUOTES, 'UTF-8');
                    if ($key === 'recipientHeader') {
                        $replacement = '</w:t><w:br w:type="column"/><w:t xml:space="preserve">' . $replacement;
                    }
                    if ($key === 'jobTitle') {
                        // The phone signature shares a paragraph with the title. Keep the title on its own line.
                        $lines = $manifest['version'] === 'resguardo-celular-v1' ? "\n" . $replacement : $replacement;
                        $replacement = str_replace("\n", '</w:t><w:br/><w:t xml:space="preserve">', $lines);
                        if ($manifest['version'] === 'resguardo-computo-v1') {
                            $edits[$this->titleAlignmentOffset($xml,$offset)] = [0,'<w:jc w:val="center"/>'];
                        }
                    }
                    if ($replacement !== $text) { $edits[$offset] = [strlen($text),$replacement]; }
                }
            }
            if ($people && !$sharedPhone) {
                $xml = preg_replace_callback('~<w:body(?:\s[^>]*)?>.*?</w:body>~s',fn(): string => $this->sharedBody($fields),$xml,1,$replaced);
                if ($replaced !== 1) { throw new \RuntimeException('CUSTODY_SHARED_BODY'); }
            } else {
                if ($edits === []) { return $bytes; }
                krsort($edits, SORT_NUMERIC);
                foreach ($edits as $offset=>[$length,$replacement]) { $xml = substr_replace($xml,$replacement,$offset,$length); }
                if ($sharedPhone) {
                    require_once __DIR__.'/CustodySharedPhone.php';
                    $xml = sharedPhoneWord($xml,$fields);
                }
            }
            if (!$zip->addFromString($manifest['part'],$xml) || !$zip->close()) { throw new \RuntimeException('CUSTODY_SAVE'); }
            $opened = false;
            $result = file_get_contents($temporary);
            if (!is_string($result)) { throw new \RuntimeException('CUSTODY_READ'); }
            return $result;
        } finally {
            if ($opened) { $zip->close(); }
            if (is_file($temporary)) { unlink($temporary); }
        }
    }
}
