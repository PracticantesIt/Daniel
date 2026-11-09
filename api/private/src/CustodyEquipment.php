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
        public readonly string $accessories,public readonly string $accessoryCount) {}
    public static function fromRecord(EquipmentRecord $record): self
    {
        $r=$record->jsonSerialize();$groups=[];
        foreach ($r['components'] as $component) { $name=$component['model'];$groups[$name]=($groups[$name]??0)+1; }
        $names=[];foreach($groups as$name=>$count){$names[]=($count>1?$count.' x ':'').$name;}
        $accessories=implode('; ',$names);$quantity=count($r['components'])===0?'':(string)count($r['components']);
        if($accessories===''&&is_string($r['notes'])&&preg_match('/^Equipo adicional informado:\s*(.+)$/im',$r['notes'],$m)){$accessories=trim($m[1]);}
        return new self($r['type'],$r['responsible']??'',$r['serial']??'',$r['hostname']??'',$r['description']??'',$r['stateName'],$accessories,$quantity);
    }
    public function jsonSerialize(): array { return ['type'=>$this->type,'recipient'=>$this->recipient,'serial'=>$this->serial,'hostname'=>$this->hostname,'specifications'=>$this->specifications,'condition'=>$this->condition,'accessories'=>$this->accessories,'accessoryCount'=>$this->accessoryCount]; }
    public function devicePhrase(): string { return match($this->type){'LAPTOP'=>' cómputo portátil (Laptop) para','PC'=>' cómputo de escritorio (PC) para',default=>' cómputo o dispositivo para'}; }
    public function receiptPhrase(): string { return match($this->type){'LAPTOP'=>'Resguardo el siguiente equipo de computo portátil recibido:','PC'=>'Resguardo el siguiente equipo de cómputo de escritorio recibido:',default=>'Resguardo el siguiente dispositivo recibido:'}; }
    /** @return list<string> */
    private static function wrap(string $text,array $widths,float $maximum): array
    {
        $words=preg_split('/\s+/u',trim($text),-1,PREG_SPLIT_NO_EMPTY);$lines=[];$line='';$used=0.0;
        foreach($words as$word){$length=0.0;foreach(preg_split('//u',$word,-1,PREG_SPLIT_NO_EMPTY)as$c)$length+=(float)($widths[$c]??5);
            $space=$line===''?0:(float)($widths[' ']??2.78);
            if($line!==''&&$used+$space+$length>$maximum){$lines[]=$line;$line='';$used=0;$space=0;}
            $line.=($line===''?'':' ').$word;$used+=$space+$length;
        }
        if($line!=='')$lines[]=$line;return$lines;
    }
    public function values(array $manifest): array
    {
        if ($this->type==='TELEFONO') {
            $recipient=$this->recipient!==''?$this->recipient:'Sin asignar';
            return ['recipient'=>[$recipient],'recipientSignature'=>[$recipient]];
        }
        $lines=self::wrap($this->specifications,$manifest['specWidths']??[],162);$spec=[];
        foreach([2,1,1,1,1]as$count){$spec[]=implode(' ',array_splice($lines,0,$count));}$spec[]=implode(' ',$lines);
        $nameWidth=0.0;foreach(preg_split('//u',$this->recipient,-1,PREG_SPLIT_NO_EMPTY)as$c)$nameWidth+=(float)($manifest['specWidths'][$c]??5)*1.2;
        $padding=max(0,(int)floor((427.37-324.01-$nameWidth/2)/3.35));
        return ['recipient'=>[$this->recipient],'recipientSignature'=>[$this->recipient],'signaturePadding'=>[str_repeat(' ',$padding),'',''],
            'jobTitle'=>[''],'jobTitlePadding'=>['','',''],'serial'=>[$this->serial,''],'hostname'=>[$this->hostname],'condition'=>[$this->condition],
            'accessories'=>[$this->accessories,''],'accessoryCount'=>[$this->accessoryCount],'accessoryCondition'=>[''],
            'devicePhrase'=>[$this->devicePhrase()],'receiptPhrase'=>[$this->receiptPhrase()],
            'spec1'=>array_merge([$spec[0]],array_fill(0,7,'')),'spec2'=>array_merge([$spec[1]],array_fill(0,3,'')),
            'spec3'=>[$spec[2],''],'spec4'=>array_merge([$spec[3]],array_fill(0,3,'')),'spec5'=>[$spec[4]],'spec6'=>[$spec[5],'']];
    }
}
