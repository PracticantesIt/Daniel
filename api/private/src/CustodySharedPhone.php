<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

function sharedPhoneWord(string $xml, CustodyFields $fields): string
{
    $namespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    $document = new \DOMDocument();
    if (!$document->loadXML($xml, LIBXML_NONET)) { throw new \RuntimeException('CUSTODY_SHARED_XML'); }
    $xpath = new \DOMXPath($document);
    $xpath->registerNamespace('w',$namespace);
    $table = $xpath->query('/w:document/w:body/w:tbl')->item(0);
    $body = $table?->parentNode;
    if ($body === null) { throw new \RuntimeException('CUSTODY_SHARED_TABLE'); }

    $element = static function (string $name, array $attributes = []) use ($document,$namespace): \DOMElement {
        $node = $document->createElementNS($namespace,'w:'.$name);
        foreach ($attributes as $key=>$value) { $node->setAttributeNS($namespace,'w:'.$key,(string)$value); }
        return $node;
    };
    $paragraph = static function (string $value, int $size = 21, bool $bold = false, bool $center = false, int $after = 0) use ($document,$element): \DOMElement {
        $node = $element('p');
        $properties = $node->appendChild($element('pPr'));
        $properties->appendChild($element('spacing',['after'=>$after,'before'=>0,'line'=>230,'lineRule'=>'auto']));
        if ($center) { $properties->appendChild($element('jc',['val'=>'center'])); }
        $run = $node->appendChild($element('r'));
        $style = $run->appendChild($element('rPr'));
        $style->appendChild($element('rFonts',['ascii'=>'Arial','hAnsi'=>'Arial']));
        if ($bold) { $style->appendChild($element('b')); }
        $style->appendChild($element('sz',['val'=>$size]));
        $text = $run->appendChild($element('t'));
        $text->appendChild($document->createTextNode($value));
        return $node;
    };
    $setCell = static function (string $path,array $lines) use ($xpath,$table,$paragraph): void {
        $cell = $xpath->query($path,$table)->item(0);
        if (!$cell) { throw new \RuntimeException('CUSTODY_SHARED_CELL'); }
        while ($old = $xpath->query('w:p',$cell)->item(0)) { $cell->removeChild($old); }
        foreach ($lines as [$value,$bold]) { $cell->appendChild($paragraph($value,21,$bold)); }
    };
    $equipment = $fields->equipment;
    $model = [[$fields->model,true]];
    if ($equipment->imeis) { $model[] = ['('.implode(', ',$equipment->imeis).')',true]; }
    $setCell('w:tr[1]/w:tc[2]',$model);
    $accessories = array_map('trim',explode(';',$equipment->accessories ?: '—',3));
    foreach (array_pad($accessories,3,'') as $index=>$accessory) {
        $setCell('w:tr[2]/w:tc['.($index+2).']',[[$accessory,false]]);
    }
    $setCell('w:tr[3]/w:tc[1]', [['Condiciones',false],['Número: '.($equipment->line ?: 'N/A'),false]]);
    $setCell('w:tr[3]/w:tc[2]', [[$equipment->condition,false]]);

    $children = iterator_to_array($xpath->query('w:p',$body));
    $afterTable = array_values(array_filter($children, static fn (\DOMNode $node): bool =>
        (bool)$xpath->query('preceding-sibling::w:tbl',$node)->length));
    // La plantilla firmada por hash tiene doce párrafos de firmas y dos de nota.
    if (count($afterTable) !== 14) { throw new \RuntimeException('CUSTODY_SHARED_SIGNATURE'); }
    $textAt = static fn (int $index): string => trim((string)$afterTable[$index]->textContent);
    $assignedName = $textAt(5);
    $assignedArea = $textAt(6);
    foreach (array_slice($afterTable,0,12) as $node) { $body->removeChild($node); }
    $next = $afterTable[12];
    $body->insertBefore($paragraph('',5,false,false,90),$next);
    $signatures = $body->insertBefore($element('tbl'),$next);
    $properties = $signatures->appendChild($element('tblPr'));
    $properties->appendChild($element('tblW',['w'=>9360,'type'=>'dxa']));
    $properties->appendChild($element('tblLayout',['type'=>'fixed']));
    $grid = $signatures->appendChild($element('tblGrid'));
    $width = (int)floor(5520 / count($equipment->signers));
    $grid->appendChild($element('gridCol',['w'=>3840]));
    foreach ($equipment->signers as $_) { $grid->appendChild($element('gridCol',['w'=>$width])); }
    $cell = static function (\DOMElement $row,int $width,int $span=1) use ($element): \DOMElement {
        $node = $row->appendChild($element('tc'));
        $properties = $node->appendChild($element('tcPr'));
        $properties->appendChild($element('tcW',['w'=>$width,'type'=>'dxa']));
        if ($span>1) { $properties->appendChild($element('gridSpan',['val'=>$span])); }
        return $node;
    };
    $row = $signatures->appendChild($element('tr'));
    $cell($row,3840)->appendChild($paragraph('Asignado por:',23,true,true,390));
    $cell($row,5520,count($equipment->signers))->appendChild($paragraph('Recibido por:',23,true,true,390));
    $row = $signatures->appendChild($element('tr'));
    $row->appendChild($element('trPr'))->appendChild($element('cantSplit'));
    $assigned = $cell($row,3840);
    $assigned->appendChild($paragraph('_______________________',19,false,true));
    $assigned->appendChild($paragraph($assignedName,21,false,true));
    $assigned->appendChild($paragraph($assignedArea,20,true,true));
    foreach ($equipment->signers as $person) {
        $recipient = $cell($row,$width);
        $recipient->appendChild($paragraph('____________',18,false,true));
        $recipient->appendChild($paragraph($person['name'],19,false,true));
        if ($person['area'] !== '') { $recipient->appendChild($paragraph($person['area'],18,true,true)); }
    }
    $body->insertBefore($paragraph('',10,false,false,140),$next);
    $result = $document->saveXML();
    if (!is_string($result)) { throw new \RuntimeException('CUSTODY_SHARED_XML'); }
    return $result;
}
