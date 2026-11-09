<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

final class CustodyPdfTemplate
{
    public function __construct(private ?string $directory = null) {}
    public function payload(string $type='TELEFONO',?string $hash=null,bool $withPhoneRecipient=false): array
    {
        $directory = $this->directory ?? dirname(__DIR__).'/templates';
        $prefix=$type==='TELEFONO'?'resguardo-celular':'resguardo-computo';
        if($hash!==null){
            if(!preg_match('/^[a-f0-9]{64}$/D',$hash))throw new HttpFailure(400,'Referencia de plantilla inválida.');
            $prefix='';foreach(['resguardo-celular','resguardo-computo']as$candidate){$candidateManifest=$directory.'/'.$candidate.'-pdf-manifest.json';if(is_file($candidateManifest)){$m=json_decode((string)file_get_contents($candidateManifest),true,16,JSON_THROW_ON_ERROR);if(hash_equals($m['sourceWordSha256'],$hash)){$prefix=$candidate;break;}}}
            if($prefix==='')throw new HttpFailure(409,'La plantilla original ya no está disponible. Descarga la copia Word del resguardo.');
        }
        if ($withPhoneRecipient && $prefix==='resguardo-celular') { $prefix.='-responsable'; }
        $manifest = json_decode((string)file_get_contents($directory.'/'.$prefix.'-pdf-manifest.json'),true,16,JSON_THROW_ON_ERROR);
        $pdf = file_get_contents($directory.'/'.$prefix.'-base.pdf');
        $layoutBytes = file_get_contents($directory.'/'.$prefix.'-pdf-layout.json');
        if (!is_string($pdf) || !str_starts_with($pdf,'%PDF-') || strlen($pdf)>2097152 || !is_string($layoutBytes) || strlen($layoutBytes)>65536 ||
            !hash_equals($manifest['pdfSha256'],hash('sha256',$pdf)) || !hash_equals($manifest['layoutSha256'],hash('sha256',$layoutBytes))) {
            throw new \RuntimeException('CUSTODY_PDF_TEMPLATE_INTEGRITY');
        }
        return ['version'=>'custody-pdf-v1','templateHash'=>$manifest['sourceWordSha256'],'pdf'=>base64_encode($pdf),
            'layout'=>json_decode($layoutBytes,true,32,JSON_THROW_ON_ERROR)];
    }
}
