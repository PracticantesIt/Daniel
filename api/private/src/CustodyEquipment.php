<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

enum Currency: string
{
    case MXN='MXN'; case USD='USD';
    public static function parse(mixed $value): self
    {
        if (!is_string($value) || self::tryFrom($value)===null) { throw new HttpFailure(400,'Selecciona una moneda válida: MXN o USD.'); }
        return self::from($value);
    }
}
final class CustodyEquipment implements \JsonSerializable
{
    public function __construct(public readonly string $type,public readonly string $recipient,public readonly string $serial,
        public readonly string $hostname,public readonly string $specifications,public readonly string $condition,
        public readonly string $accessories,public readonly string $accessoryCount,public readonly string $jobTitle='',
        public readonly array $signers=[],public readonly array $imeis=[],public readonly string $line='') {}
    public static function fromRecord(EquipmentRecord $record,array $signers=[]): self
    {
        $r=$record->jsonSerialize();$groups=[];
        foreach ($r['components'] as $component) { $name=$component['model'];$groups[$name]=($groups[$name]??0)+1; }
        $names=[];foreach($groups as$name=>$count){$names[]=($count>1?$count.' x ':'').$name;}
        $accessories=implode('; ',$names);$quantity=count($r['components'])===0?'':(string)count($r['components']);
        if ($accessories==='') { $accessories=$r['reportedAccessories']??''; }
        $area=$r['area']??'';
        $jobTitle=empty($r['responsible'])||$area==='Sin área registrada'?'':$area;
        $number=$r['line']??'';
        $line=preg_match('/^\+52([1-9][0-9]{9})$/D',$number,$matches)===1?$matches[1]:$number;
        return new self($r['type'],$r['responsible']??'',$r['serial']??'',$r['hostname']??'',$r['description']??'',$r['stateName'],$accessories,$quantity,$jobTitle,$signers,$signers ? array_column($r['imeis'],'value') : [],$signers ? $line : '');
    }
    /** Reconstruye la captura guardada del equipo para volver a generar el documento sin leer datos vivos. */
    public static function fromSnapshot(array $data): self
    {
        $text = static fn(string $key): string => is_string($data[$key] ?? null) ? $data[$key] : '';
        return new self($text('type'),$text('recipient'),$text('serial'),$text('hostname'),$text('specifications'),
            $text('condition'),$text('accessories'),$text('accessoryCount'),$text('jobTitle'),
            is_array($data['signers'] ?? null) ? $data['signers'] : [],is_array($data['imeis'] ?? null) ? $data['imeis'] : [],$text('line'));
    }
    public function jsonSerialize(): array { return ['type'=>$this->type,'recipient'=>$this->recipient,'jobTitle'=>$this->jobTitle,'serial'=>$this->serial,'hostname'=>$this->hostname,'specifications'=>$this->specifications,'condition'=>$this->condition,'accessories'=>$this->accessories,'accessoryCount'=>$this->accessoryCount,'signers'=>$this->signers,'imeis'=>$this->imeis,'line'=>$this->line]; }
    public function devicePhrase(): string { return match($this->type){'LAPTOP'=>' cómputo portátil (Laptop) para','PC'=>' cómputo de escritorio (PC) para',default=>' cómputo o dispositivo para'}; }
    public function receiptPhrase(): string { return match($this->type){'LAPTOP'=>'Resguardo el siguiente equipo de computo portátil recibido:','PC'=>'Resguardo el siguiente equipo de cómputo de escritorio recibido:',default=>'Resguardo el siguiente dispositivo recibido:'}; }
    private static function textWidth(string $text,array $widths): float
    {
        $width=0.0;
        foreach (preg_split('//u',$text,-1,PREG_SPLIT_NO_EMPTY) as $character) {
            $width += (float)($widths[$character]??5);
        }
        return $width;
    }

    private static function signaturePadding(string $text,array $widths): string
    {
        if ($text==='') { return ''; }
        return str_repeat(' ',max(0,(int)floor((427.37-324.01-self::textWidth($text,$widths)*0.6)/3.35)));
    }

    /** @return list<string> */
    private static function wrap(string $text,array $widths,float $maximum): array
    {
        $words=preg_split('/\s+/u',trim($text),-1,PREG_SPLIT_NO_EMPTY);$lines=[];$line='';$used=0.0;
        foreach($words as$word){$length=self::textWidth($word,$widths);
            $space=$line===''?0:(float)($widths[' ']??2.78);
            if($line!==''&&$used+$space+$length>$maximum){$lines[]=$line;$line='';$used=0;$space=0;}
            $line.=($line===''?'':' ').$word;$used+=$space+$length;
        }
        if($line!=='')$lines[]=$line;return$lines;
    }
    public function values(array $manifest): array
    {
        $widths=$manifest['specWidths']??[];
        $titleLines=self::wrap($this->jobTitle,$widths,150);
        if ($this->type==='TELEFONO') {
            $recipient=$this->recipient!==''?$this->recipient:'Sin asignar';
            return ['recipient'=>[$recipient],'recipientHeader'=>['Recibido por:'],'recipientSignature'=>[$recipient],
                'jobTitle'=>[implode("\n",$titleLines)],'jobTitlePadding'=>array_fill(0,7,'')];
        }
        $lines=self::wrap($this->specifications,$widths,162);$spec=[];
        foreach([2,1,1,1,1]as$count){$spec[]=implode(' ',array_splice($lines,0,$count));}$spec[]=implode(' ',$lines);
        return ['recipient'=>[$this->recipient],'recipientHeader'=>['Recibido por:'],'recipientSignature'=>[$this->recipient],
            'signaturePadding'=>[self::signaturePadding($this->recipient,$widths),'',''],
            'jobTitle'=>[implode("\n",$titleLines)],'jobTitlePadding'=>['','',''],
            'serial'=>[$this->serial,''],'hostname'=>[$this->hostname],'condition'=>[$this->condition],
            'accessories'=>[$this->accessories,''],'accessoryCount'=>[$this->accessoryCount],'accessoryCondition'=>[''],
            'devicePhrase'=>[$this->devicePhrase()],'receiptPhrase'=>[$this->receiptPhrase()],
            'spec1'=>array_merge([$spec[0]],array_fill(0,7,'')),'spec2'=>array_merge([$spec[1]],array_fill(0,3,'')),
            'spec3'=>[$spec[2],''],'spec4'=>array_merge([$spec[3]],array_fill(0,3,'')),'spec5'=>[$spec[4]],'spec6'=>[$spec[5],'']];
    }
}
