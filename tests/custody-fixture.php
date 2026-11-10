<?php
declare(strict_types=1);
// Synthetic document only: no employee data or real Word template enters Git/CI.
function custodyFixture(string $kind='celular'): array
{
    $dir=sys_get_temp_dir().'/inv-custody-test-'.bin2hex(random_bytes(8));
    if(!mkdir($dir,0700)){throw new RuntimeException('fixture directory');}
    if(!in_array($kind,['celular','computo'],true))throw new RuntimeException('fixture kind');
    $manifest=json_decode(file_get_contents(dirname(__DIR__).'/api/private/templates/resguardo-'.$kind.'.json'),true,32,JSON_THROW_ON_ERROR);
    $texts=array_fill(0,$manifest['textNodeCount'],'Texto fijo de prueba');
    foreach($manifest['slots']as$slots){foreach($slots as$slot){$texts[$slot['index']]=$slot['expected'];}}
    if(isset($manifest['dataSlots']))foreach($manifest['dataSlots']as$key=>&$slots){foreach($slots as&$slot){$slot['expected']='Original sintético '.$key;unset($slot['expectedSha256']);$texts[$slot['index']]=$slot['expected'];}unset($slot);}unset($slots);
    $xml='<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>';
    foreach($texts as$t){$xml.='<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">'.htmlspecialchars($t,ENT_XML1|ENT_QUOTES,'UTF-8').'</w:t></w:r>';}
    $xml.='</w:p><w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>';
    $zip=new ZipArchive();check($zip->open($dir.'/source.docx',ZipArchive::CREATE|ZipArchive::OVERWRITE)===true,'fixture ZIP');
    $zip->addFromString('word/document.xml',$xml);$zip->addFromString('word/styles.xml','Estilos fijos');$zip->addFromString('word/media/logo.bin',random_bytes(64));$zip->close();
    $manifest['sourceSha256']=hash_file('sha256',$dir.'/source.docx');$manifest['documentXmlSha256']=hash('sha256',$xml);
    file_put_contents($dir.'/manifest.json',json_encode($manifest,JSON_THROW_ON_ERROR));
    return ['dir'=>$dir,'source'=>$dir.'/source.docx','manifest'=>$dir.'/manifest.json','data'=>$manifest,'template'=>new Inventory\CustodyTemplate($dir.'/source.docx',$dir.'/manifest.json')];
}
function removeCustodyFixture(array $fixture): void
{
    $dir=$fixture['dir'];
    if(dirname($dir)!==sys_get_temp_dir()||!str_starts_with(basename($dir),'inv-custody-test-')){throw new RuntimeException('fixture cleanup');}
    foreach(scandir($dir)as$name){if($name==='.'||$name==='..')continue;$file=$dir.'/'.$name;if(!is_file($file)){throw new RuntimeException('unexpected fixture path');}unlink($file);}rmdir($dir);
}
