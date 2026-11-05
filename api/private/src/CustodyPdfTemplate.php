<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

final class CustodyPdfTemplate
{
    public function __construct(private ?string $directory = null) {}
    public function payload(): array
    {
        $directory = $this->directory ?? dirname(__DIR__).'/templates';
        $manifest = json_decode((string)file_get_contents($directory.'/resguardo-celular-pdf-manifest.json'),true,16,JSON_THROW_ON_ERROR);
        $pdf = file_get_contents($directory.'/resguardo-celular-base.pdf');
        $layoutBytes = file_get_contents($directory.'/resguardo-celular-pdf-layout.json');
        if (!is_string($pdf) || !str_starts_with($pdf,'%PDF-') || strlen($pdf)>2097152 || !is_string($layoutBytes) || strlen($layoutBytes)>65536 ||
            !hash_equals($manifest['pdfSha256'],hash('sha256',$pdf)) || !hash_equals($manifest['layoutSha256'],hash('sha256',$layoutBytes))) {
            throw new \RuntimeException('CUSTODY_PDF_TEMPLATE_INTEGRITY');
        }
        return ['version'=>'custody-pdf-v1','templateHash'=>$manifest['sourceWordSha256'],'pdf'=>base64_encode($pdf),
            'layout'=>json_decode($layoutBytes,true,32,JSON_THROW_ON_ERROR)];
    }
}
