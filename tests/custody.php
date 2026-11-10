<?php
declare(strict_types=1);
require __DIR__.'/support.php';
require __DIR__.'/custody-fixture.php';
$fixture=custodyFixture();
try {
    scenario('Resguardo: importe decimal exacto, límites y entradas inválidas',function(){
        foreach(['0'=>'0.00','6.5'=>'6.50','6999'=>'6999.00','9999999999.99'=>'9999999999.99']as$value=>$expected){check((new Inventory\Money((string)$value))->value===$expected,'normalización');}
        check((new Inventory\Money('6999.50'))->documentText()==='6,999.50','formato');
        foreach([6999,6.5,'-1','1e3','6,999','1.001','10000000000','00.50','NaN',null]as$value){try{new Inventory\Money($value);throw new RuntimeException('aceptado');}catch(Inventory\HttpFailure $e){check($e->status===400,'400');}}
        foreach(['2026-02-29','2026-13-01','2026-01-00','1999-12-31','2026-1-1']as$date){try{Inventory\CustodyFields::parse(['date'=>$date,'amount'=>'1','model'=>'Modelo']);throw new RuntimeException('fecha aceptada');}catch(Inventory\HttpFailure $e){check($e->status===400,'400');}}
    });
    scenario('Resguardo: los valores originales producen exactamente el mismo archivo',function()use($fixture){
        $result=$fixture['template']->render(Inventory\CustodyFields::parse($fixture['data']['defaults']));
        check(hash('sha256',$result)===$fixture['data']['sourceSha256'],'hash idéntico');
    });
    scenario('Resguardo: solo cambian los nodos autorizados y se conservan todos los otros miembros',function()use($fixture){
        $base=Inventory\CustodyFields::parse(['date'=>'2027-09-30','amount'=>'123456.78','model'=>'Modelo <azul> & "64GB"']);
        $recipient=new Inventory\CustodyEquipment('TELEFONO','Ana María Núñez & Díaz','','','','','','','Ingeniería & Diseño');
        $fields=new Inventory\CustodyFields($base->date,$base->amount,$base->model,$recipient);
        $result=$fixture['template']->render($fields);$target=$fixture['dir'].'/result.docx';file_put_contents($target,$result);
        $a=new ZipArchive();$b=new ZipArchive();$a->open($fixture['source']);$b->open($target);
        try{
            check($a->numFiles===$b->numFiles,'mismos miembros');
            for($i=0;$i<$a->numFiles;$i++){$name=$a->getNameIndex($i);check($name===$b->getNameIndex($i),'mismo nombre');if($name!=='word/document.xml')check($a->getFromName($name)===$b->getFromName($name),'parte intacta '.$name);}
            $original=$a->getFromName('word/document.xml');$changed=$b->getFromName('word/document.xml');
            check(substr_count($changed,'123,456.78')===1&&str_contains($changed,'<w:t xml:space="preserve">1</w:t>')&&str_contains($changed,'23,456.78'),'mismo precio en ambas ubicaciones');
            check(str_contains($changed,'SEPTIEMBRE')&&str_contains($changed,'Modelo &lt;azul&gt; &amp; &quot;64GB&quot;'),'fecha y XML escapado');
            check(substr_count($changed,'Ana María Núñez &amp; Díaz')===2,'responsable escapado en entrega y firma');
            $break='</w:t><w:br/><w:t xml:space="preserve">';
            check(str_contains($changed,$break.'Ingeniería &amp; Diseño')&&!str_contains($changed,'Original sintético jobTitle'),'puesto real en la línea de firma');
            $allowed=[];foreach(array_merge($fixture['data']['slots'],$fixture['data']['dataSlots'])as$slots)foreach($slots as$slot)$allowed[$slot['index']]=true;
            $normalize=static function(string$xml)use($allowed):string{$index=0;return preg_replace_callback('/(<w:t(?:\s[^>]*)?>)(.*?)(<\/w:t>)/s',static function(array$m)use(&$index,$allowed):string{$editable=isset($allowed[$index++]);return$m[1].($editable?'[VARIABLE]':$m[2]).$m[3];},$xml);};
            $column='</w:t><w:br w:type="column"/><w:t xml:space="preserve">';
            check($normalize($original)===$normalize(str_replace([$break,$column],'',$changed)),'todo el XML restante idéntico');
        }finally{$a->close();$b->close();}
        check(hash_file('sha256',$fixture['source'])===$fixture['data']['sourceSha256'],'plantilla sin modificaciones');
    });
    scenario('Resguardo: una plantilla alterada falla sin entregar un documento',function()use($fixture){
        $source=file_get_contents($fixture['source']);file_put_contents($fixture['source'],$source.'X');
        try{try{$fixture['template']->render(Inventory\CustodyFields::parse($fixture['data']['defaults']));throw new RuntimeException('no detectado');}catch(RuntimeException $e){check($e->getMessage()==='CUSTODY_TEMPLATE_INTEGRITY','integridad');}}finally{file_put_contents($fixture['source'],$source);}
    });
    scenario('Resguardo: autenticación y CSRF protegen las descargas y escrituras',function(){
        $repo=new MemoryRepository();$session=login($repo);
        foreach(['/prices','/custody/preview','/custody/1','/equipment/1/custody','/custody/pdf-template','/custody/1/pdf-data']as$path){check(callApi($repo,$path,[],null,['method'=>'GET'])['status']===401,'sesión requerida');}
        check(callApi($repo,'/custody/preview',[],$session,['headers'=>['x-csrf-token'=>'incorrecto']])['status']===403,'CSRF');
        $repo->user['roles']=['LECTOR'];foreach(['/prices','/custody/preview','/equipment/1/custody']as$path){check(callApi($repo,$path,[],$session)['status']===403,'lector sin escritura');}
        check(callApi($repo,'/custody/1',[],$session,['method'=>'GET'])['status']===403,'descarga privada');
        check(callApi($repo,'/custody/pdf-template',[],$session,['method'=>'GET'])['status']===403,'plantilla PDF privada');
        check(callApi($repo,'/custody/1/pdf-data',[],$session,['method'=>'GET'])['status']===403,'datos PDF privados');
    });
    scenario('Resguardo PDF: plantilla protegida por hash y sin exponer archivos arbitrarios',function()use($fixture){
        $dir=$fixture['dir'];$pdf='%PDF-fixture';$layout='{"synthetic":true}';
        file_put_contents($dir.'/resguardo-celular-base.pdf',$pdf);file_put_contents($dir.'/resguardo-celular-pdf-layout.json',$layout);
        file_put_contents($dir.'/resguardo-celular-pdf-manifest.json',json_encode(['pdfSha256'=>hash('sha256',$pdf),'layoutSha256'=>hash('sha256',$layout),'sourceWordSha256'=>str_repeat('a',64)],JSON_THROW_ON_ERROR));
        $template=new Inventory\CustodyPdfTemplate($dir);$data=$template->payload();check(base64_decode($data['pdf'])===$pdf&&$data['layout']['synthetic']===true,'datos íntegros');
        $namedPdf='%PDF-fixture-with-recipient';$namedLayout='{"synthetic":true,"recipient":true}';
        file_put_contents($dir.'/resguardo-celular-responsable-base.pdf',$namedPdf);
        file_put_contents($dir.'/resguardo-celular-responsable-pdf-layout.json',$namedLayout);
        file_put_contents($dir.'/resguardo-celular-responsable-pdf-manifest.json',json_encode(['pdfSha256'=>hash('sha256',$namedPdf),'layoutSha256'=>hash('sha256',$namedLayout),'sourceWordSha256'=>str_repeat('a',64)],JSON_THROW_ON_ERROR));
        $named=$template->payload('TELEFONO',str_repeat('a',64),true);
        check(base64_decode($named['pdf'])===$namedPdf&&$named['layout']['recipient']===true,'variante de responsable por hash');
        check(base64_decode($template->payload('TELEFONO',str_repeat('a',64))['pdf'])===$pdf,'fondo histórico');
        file_put_contents($dir.'/resguardo-celular-base.pdf',$pdf.'altered');
        try{$template->payload();throw new RuntimeException('alteración no detectada');}catch(RuntimeException$e){check($e->getMessage()==='CUSTODY_PDF_TEMPLATE_INTEGRITY','integridad');}
    });
}finally{removeCustodyFixture($fixture);}
scenario('Resguardo de cómputo: moneda USD, datos seleccionados y campos desconocidos vacíos',function(){
    $f=custodyFixture('computo');try{
        check($f['template']->currency()===Inventory\Currency::USD,'moneda del formato');
        check((new Inventory\Money('1645.28'))->documentText(Inventory\Currency::USD)==='1645.28','USD sin conversión');
        $equipment=new Inventory\CustodyEquipment('PC','Persona seleccionada','SERIE-REAL','PC-REAL','','Operativo','','','Logística');
        $result=$f['template']->render(new Inventory\CustodyFields('2026-11-05',new Inventory\Money('123.45'),'Modelo seleccionado',$equipment));
        file_put_contents($f['dir'].'/result.docx',$result);$z=new ZipArchive();$z->open($f['dir'].'/result.docx');$xml=$z->getFromName('word/document.xml');$z->close();
        foreach(['Persona seleccionada','Logística','SERIE-REAL','PC-REAL','123.45','Modelo seleccionado','escritorio']as$text)check(str_contains($xml,$text),'dato de equipo: '.$text);
        check(substr_count($xml,'Persona seleccionada')===2&&substr_count($xml,'123.45')===2,'ambas ubicaciones');
        check(!str_contains($xml,'Original sintético'),'sin datos de ejemplo');
        $z=new ZipArchive();$z->open($f['source']);$original=$z->getFromName('word/document.xml');$z->close();
        $allowed=[];foreach(array_merge($f['data']['slots'],$f['data']['dataSlots'])as$slots)foreach($slots as$s)$allowed[$s['index']]=true;
        $normalize=static function($xml)use($allowed){$index=0;return preg_replace_callback('/(<w:t(?:\s[^>]*)?>)(.*?)(<\/w:t>)/s',static function($m)use(&$index,$allowed){return$m[1].(isset($allowed[$index++])?'[VARIABLE]':$m[2]).$m[3];},$xml);};
        $signatureFormatting=['</w:t><w:br w:type="column"/><w:t xml:space="preserve">','<w:jc w:val="center"/>'];
        check($normalize($original)===$normalize(str_replace($signatureFormatting,'',$xml)),'XML fijo idéntico');
    }finally{removeCustodyFixture($f);}
});
echo "7 escenarios de documentos y seguridad aprobados.\n";
