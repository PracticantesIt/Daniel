<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }
require_once __DIR__.'/CustodyTemplate.php';
require_once __DIR__.'/CustodyPdfTemplate.php';

interface CustodyRepository
{
    public function prices(?EntityId $model, bool $inactive): array;
    public function savePrice(UserId $actor, ?EntityId $id, array $body, string $requestId): array;
    public function generateCustody(UserId $actor, EntityId $equipment, array $body, CustodyTemplate $template, string $requestId): DocumentDownload;
    public function custodyList(EntityId $equipment): array;
    public function editCustody(UserId $actor, EntityId $id, array $body, CustodyTemplate $template, string $requestId): array;
    public function custodyDownload(EntityId $id): DocumentDownload;
    public function custodySnapshot(EntityId $id): array;
    public function archiveCustodyPdf(UserId $actor, EntityId $id, string $bytes, string $requestId): void;
    public function custodyPdf(EntityId $id): DocumentDownload;
}
trait ManagesCustody
{
    private function priceRecord(array $row): array
    {
        return ['id'=>(string)$row['id'],'modelId'=>(string)$row['modelo_id'],'model'=>$row['modelo'],'brand'=>$row['marca'],'type'=>$row['tipo'],
            'label'=>$row['etiqueta'],'amount'=>(string)$row['monto'],'currency'=>Currency::parse($row['moneda'])->value,'active'=>(bool)$row['activo'],'version'=>$row['actualizado_en']];
    }
    private function priceRow(EntityId $id, bool $lock = false): array
    {
        $row = $this->query('SELECT p.*,m.nombre AS modelo,ma.nombre AS marca,t.codigo AS tipo FROM precios_modelo p JOIN modelos m ON m.id=p.modelo_id JOIN marcas ma ON ma.id=m.marca_id JOIN tipos_equipo t ON t.id=m.tipo_equipo_id WHERE p.id=?'.($lock?' FOR UPDATE':''),[$id->value])->fetch();
        if (!$row) { throw new HttpFailure(404,'Precio no encontrado.'); }
        return $row;
    }
    public function prices(?EntityId $model, bool $inactive): array
    {
        $where = $inactive ? '1=1' : 'p.activo=1 AND m.activo=1';
        $args = [];
        if ($model !== null) { $where.=' AND p.modelo_id=?'; $args[]=$model->value; }
        return array_map(fn(array $r):array=>$this->priceRecord($r),$this->query('SELECT p.*,m.nombre AS modelo,ma.nombre AS marca,t.codigo AS tipo FROM precios_modelo p JOIN modelos m ON m.id=p.modelo_id JOIN marcas ma ON ma.id=m.marca_id JOIN tipos_equipo t ON t.id=m.tipo_equipo_id WHERE '.$where.' ORDER BY m.nombre,p.etiqueta,p.monto,p.id',$args)->fetchAll());
    }
    public function savePrice(UserId $actor, ?EntityId $id, array $body, string $requestId): array
    {
        $expected=$id===null?['modelId','label','amount']:['label','amount','active','version'];
        if(array_key_exists('currency',$body))$expected[]='currency';
        exactFields($body,$expected);
        $currency=array_key_exists('currency',$body)?Currency::parse($body['currency']):null;
        $label=dataText($body['label'],100);$amount=new Money($body['amount']);
        $model=$id===null?EntityId::parse($body['modelId']):null;
        $version=$id===null?null:dataVersion($body['version']);
        if ($id!==null && !is_bool($body['active'])) { throw new HttpFailure(400,'Estado inválido.'); }
        try {
            return $this->transaction(function()use($actor,$id,$body,$requestId,$label,$amount,$model,$version,$currency):array{
                $this->lockInventory();
                $this->lockEditor($actor);
                if ($id===null) {
                    $m=$this->query('SELECT activo FROM modelos WHERE id=? FOR UPDATE',[$model->value])->fetch();
                    if (!$m || !$m['activo']) { throw new HttpFailure(400,'Selecciona un modelo activo.'); }
                    $this->query('INSERT INTO precios_modelo(modelo_id,etiqueta,monto,moneda,creado_por)VALUES(?,?,?,?,?)',[$model->value,$label,$amount->value,($currency??Currency::MXN)->value,$actor->value]);
                    $id=new EntityId((string)$this->connection()->lastInsertId());$before=null;
                } else {
                    $before=$this->priceRecord($this->priceRow($id,true));
                    if ($before['version']!==$version) { throw new HttpFailure(409,'El precio cambió. Recarga antes de editar.'); }
                    $this->query('UPDATE precios_modelo SET etiqueta=?,monto=?,moneda=?,activo=?,actualizado_en=GREATEST(UTC_TIMESTAMP(6),DATE_ADD(actualizado_en,INTERVAL 1 MICROSECOND)) WHERE id=?',[$label,$amount->value,($currency?->value??$before['currency']),(int)$body['active'],$id->value]);
                }
                $after=$this->priceRecord($this->priceRow($id));
                $this->changeAudit($before===null?'PRECIO_CREADO':'PRECIO_ACTUALIZADO','precios_modelo',$id->value,$actor,$before,$after,$requestId);
                return $after;
            });
        } catch (\PDOException $error) {
            if (($error->errorInfo[1]??0)===1062) { throw new HttpFailure(409,'Ya existe ese precio con la misma etiqueta para el modelo.'); }
            throw $error;
        }
    }
    public function generateCustody(UserId $actor, EntityId $equipment, array $body, CustodyTemplate $template, string $requestId): DocumentDownload
    {
        exactFields($body,['date','amount','model','priceId','savePrice','priceLabel','version',
            ...(array_key_exists('assignmentId',$body)?['assignmentId']:[]),
            ...(array_key_exists('shared',$body)?['shared']:[])]);
        $fields=CustodyFields::parse($body);$version=dataVersion($body['version']);$priceId=EntityId::optional($body['priceId']);
        $assignment=EntityId::optional($body['assignmentId'] ?? null);
        $shared=$body['shared'] ?? false;
        if (!is_bool($shared) || ($shared && $assignment !== null)) {
            throw new HttpFailure(400,'Selecciona un resguardo compartido o individual.');
        }
        if (!is_bool($body['savePrice']) || $priceId!==null && $body['savePrice']) { throw new HttpFailure(400,'Selección de precio inválida.'); }
        $label=$body['savePrice']?dataText($body['priceLabel'],100):null;
        if (!$body['savePrice'] && $body['priceLabel']!==null) { throw new HttpFailure(400,'Etiqueta de precio inválida.'); }
        return $this->transaction(function()use($actor,$equipment,$body,$fields,$version,$priceId,$label,$template,$requestId,$assignment,$shared):DocumentDownload{
            $this->lockInventory();
            $this->lockEditor($actor);
            $unit=$this->query('SELECT e.modelo_id,e.actualizado_en,t.codigo AS tipo FROM equipos e JOIN modelos m ON m.id=e.modelo_id JOIN tipos_equipo t ON t.id=m.tipo_equipo_id WHERE e.id=? FOR UPDATE',[$equipment->value])->fetch();
            if (!$unit) { throw new HttpFailure(404,'Equipo no encontrado.'); }
            if ($unit['actualizado_en']!==$version) { throw new HttpFailure(409,'El equipo cambió. Vuelve a abrirlo antes de generar el resguardo.'); }
            $template=$template->forEquipmentType($unit['tipo']);$currency=$template->currency();
            $record=$this->equipment($equipment)->jsonSerialize();
            $signers = [];
            if ($shared) {
                $signers = array_map(static fn (array $person): array => [
                    'assignmentId'=>$person['assignmentId'],'name'=>$person['name'],'area'=>$person['area'],
                ], $record['responsibles']);
                if (count($signers) < 2) {
                    throw new HttpFailure(409,'El equipo requiere al menos dos responsables vigentes para el resguardo compartido.');
                }
            } elseif ($assignment === null && count($record['responsibles'])>1) {
                throw new HttpFailure(400,'Selecciona a la persona para generar su resguardo.');
            }
            if ($assignment !== null) {
                $person=$this->query('SELECT a.responsable_id,r.nombre,ar.nombre AS area FROM asignaciones a
                    JOIN responsables r ON r.id=a.responsable_id JOIN areas ar ON ar.id=a.area_id
                    WHERE a.id=? AND a.equipo_id=? AND a.vigente=1 FOR UPDATE',[$assignment->value,$equipment->value])->fetch();
                if (!$person) { throw new HttpFailure(409,'La asignación de esa persona cambió. Abre de nuevo el resguardo.'); }
                $record['responsibleId']=(string)$person['responsable_id'];
                $record['responsible']=$person['nombre'];
                $record['area']=$person['area'];
            }
            $assignments = $shared ? array_column($signers,'assignmentId')
                : array_values(array_filter([$assignment?->value ?? ($record['responsibles'][0]['assignmentId'] ?? null)]));
            $equipmentData=CustodyEquipment::fromRecord(new EquipmentRecord($record),$signers);
            $fields=new CustodyFields($fields->date,$fields->amount,$fields->model,$equipmentData);
            // A single locked snapshot supplies both Word and PDF; no live data is read on re-download.
            $bytes=$template->render($fields);
            if ($priceId!==null) {
                $price=$this->priceRow($priceId,true);
                if (!$price['activo'] || (string)$price['modelo_id']!==(string)$unit['modelo_id'] || (string)$price['monto']!==$fields->amount->value || $price['moneda']!==$currency->value) { throw new HttpFailure(409,'El precio seleccionado cambió o no corresponde al modelo y moneda. Recarga los precios.'); }
            } elseif ($body['savePrice']) {
                $savedPrice=$this->query('INSERT INTO precios_modelo(modelo_id,etiqueta,monto,moneda,creado_por)VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)',[(string)$unit['modelo_id'],$label,$fields->amount->value,$currency->value,$actor->value]);
                $createdPrice=$savedPrice->rowCount()===1;
                $priceId=new EntityId((string)$this->connection()->lastInsertId());
                $p=$this->priceRow($priceId,true);
                if (!$p['activo']) { throw new HttpFailure(409,'Ese precio está desactivado. Reactívalo en Configuraciones o utiliza otra etiqueta.'); }
                if ($createdPrice) { $this->changeAudit('PRECIO_CREADO','precios_modelo',$priceId->value,$actor,null,$this->priceRecord($p),$requestId); }
            }
            $this->query('INSERT INTO resguardos(equipo_id,modelo_id,modelo_texto,fecha,precio_id,precio_mxn,precio_monto,moneda,datos_equipo,plantilla_sha256,archivo_sha256,archivo,generado_por)VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
                [$equipment->value,(string)$unit['modelo_id'],$fields->model,$fields->date,$priceId?->value,$currency===Currency::MXN?$fields->amount->value:null,$fields->amount->value,$currency->value,json_encode($equipmentData,JSON_THROW_ON_ERROR),$template->sourceHash(),hash('sha256',$bytes),$bytes,$actor->value]);
            $id=(string)$this->connection()->lastInsertId();
            if ($this->hasCustodyArchive()) {
                foreach ($assignments as $link) {
                    $this->query('INSERT INTO resguardo_asignaciones (resguardo_id,asignacion_id) VALUES (?,?)',[$id,$link]);
                }
            }
            $this->changeAudit('RESGUARDO_GENERADO','resguardos',$id,$actor,null,['date'=>$fields->date,'model'=>$fields->model,'amount'=>$fields->amount->value,'currency'=>$currency->value,'priceId'=>$priceId?->value,'priceSaved'=>$body['savePrice'],'assignmentId'=>$assignment?->value,'assignmentIds'=>$assignments,'templateHash'=>$template->sourceHash()],$requestId,$equipment->value);
            return new DocumentDownload($bytes,'resguardo-'.$id.'.docx',$id);
        });
    }
    public function custodyList(EntityId $equipment): array
    {
        return array_map(static fn(array $r):array=>['id'=>(string)$r['id'],'date'=>$r['fecha'],'model'=>$r['modelo_texto'],'amount'=>(string)$r['importe'],'currency'=>$r['moneda'],'createdAt'=>$r['creado_en']],
            $this->query('SELECT id,fecha,modelo_texto,COALESCE(precio_monto,precio_mxn) AS importe,moneda,creado_en FROM resguardos WHERE equipo_id=? ORDER BY id DESC LIMIT 30',[$equipment->value])->fetchAll());
    }
    /** Corrige fecha, importe o modelo de un resguardo que aún no entra a firma; el PDF guardado se invalida. */
    public function editCustody(UserId $actor, EntityId $id, array $body, CustodyTemplate $template, string $requestId): array
    {
        exactFields($body,['date','amount','model']);
        $fields=CustodyFields::parse($body);
        return $this->transaction(function () use ($actor,$id,$fields,$template,$requestId): array {
            $this->lockInventory();
            $this->lockEditor($actor);
            $row=$this->query('SELECT * FROM resguardos WHERE id=? FOR UPDATE',[$id->value])->fetch();
            if (!$row) { throw new HttpFailure(404,'Resguardo no encontrado.'); }
            $locked=($this->hasCustodyArchive() && $this->query('SELECT 1 FROM resguardos_firmados WHERE resguardo_id=? LIMIT 1',[$id->value])->fetchColumn())
                || ($this->hasCustodyConfirmations() && $this->query('SELECT 1 FROM resguardo_confirmaciones WHERE resguardo_id=? LIMIT 1',[$id->value])->fetchColumn())
                || ($this->hasCustodyMailSchema() && $this->query('SELECT 1 FROM resguardo_correos WHERE resguardo_id=? LIMIT 1',[$id->value])->fetchColumn())
                || ($this->hasCustodyMailSchema() && $row['firmado_por_enlace_en'] !== null);
            if ($locked) {
                throw new HttpFailure(409,'Este resguardo ya se envió a firma o está firmado. Genera uno nuevo para corregirlo.');
            }
            $snapshot=$row['datos_equipo']===null ? null : json_decode($row['datos_equipo'],true,16,JSON_THROW_ON_ERROR);
            if (!is_array($snapshot)) { throw new HttpFailure(409,'Este resguardo es anterior al registro de datos. Genera uno nuevo.'); }
            $equipmentData=CustodyEquipment::fromSnapshot($snapshot);
            $template=$template->forEquipmentType($equipmentData->type);$currency=$template->currency();
            if ($row['moneda']!==$currency->value) { throw new HttpFailure(409,'La moneda del resguardo no coincide con la plantilla. Genera uno nuevo.'); }
            $fields=new CustodyFields($fields->date,$fields->amount,$fields->model,$equipmentData);
            $bytes=$template->render($fields);
            $old=['date'=>$row['fecha'],'model'=>$row['modelo_texto'],'amount'=>(string)($row['precio_monto'] ?? $row['precio_mxn'])];
            $sameAmount=$old['amount']===$fields->amount->value;
            $this->query('UPDATE resguardos SET fecha=?,modelo_texto=?,precio_monto=?,precio_mxn=?,precio_id=?,plantilla_sha256=?,archivo_sha256=?,archivo=?'
                .($this->hasCustodyArchive() ? ',pdf=NULL,pdf_sha256=NULL' : '').' WHERE id=?',
                [$fields->date,$fields->model,$fields->amount->value,$currency===Currency::MXN ? $fields->amount->value : null,
                    $sameAmount ? $row['precio_id'] : null,$template->sourceHash(),hash('sha256',$bytes),$bytes,$id->value]);
            $this->changeAudit('RESGUARDO_EDITADO','resguardos',$id->value,$actor,$old,
                ['date'=>$fields->date,'model'=>$fields->model,'amount'=>$fields->amount->value],$requestId,(string)$row['equipo_id']);
            return $this->custodySnapshot($id);
        });
    }
    public function custodyDownload(EntityId $id): DocumentDownload
    {
        $row=$this->query('SELECT archivo,archivo_sha256 FROM resguardos WHERE id=?',[$id->value])->fetch();
        if (!$row) { throw new HttpFailure(404,'Resguardo no encontrado.'); }
        if (!hash_equals($row['archivo_sha256'],hash('sha256',$row['archivo']))) { throw new \RuntimeException('CUSTODY_ARCHIVE_INTEGRITY'); }
        return new DocumentDownload($row['archivo'],'resguardo-'.$id->value.'.docx');
    }
    public function custodySnapshot(EntityId $id): array
    {
        $row=$this->query('SELECT id,fecha,modelo_texto,COALESCE(precio_monto,precio_mxn) AS importe,moneda,datos_equipo,plantilla_sha256 FROM resguardos WHERE id=?',[$id->value])->fetch();
        if (!$row) { throw new HttpFailure(404,'Resguardo no encontrado.'); }
        return ['id'=>(string)$row['id'],'date'=>$row['fecha'],'model'=>$row['modelo_texto'],'amount'=>(string)$row['importe'],'currency'=>$row['moneda'],'equipment'=>$row['datos_equipo']===null?null:json_decode($row['datos_equipo'],true,16,JSON_THROW_ON_ERROR),'templateHash'=>$row['plantilla_sha256'],
            'archiveEnabled'=>$this->hasCustodyArchive()];
    }

    public function archiveCustodyPdf(UserId $actor, EntityId $id, string $bytes, string $requestId): void
    {
        $this->requireCustodyArchive();
        validEvidencePdf($bytes);
        $this->transaction(function () use ($actor,$id,$bytes,$requestId): void {
            $this->lockEditor($actor);
            $row = $this->query('SELECT equipo_id,pdf_sha256 FROM resguardos WHERE id=? FOR UPDATE',[$id->value])->fetch();
            if (!$row) { throw new HttpFailure(404,'Resguardo no encontrado.'); }
            if ($row['pdf_sha256'] !== null) { return; }
            $sha = hash('sha256',$bytes,true);
            $this->query('UPDATE resguardos SET pdf=?,pdf_sha256=? WHERE id=?',[$bytes,$sha,$id->value]);
            $this->changeAudit('RESGUARDO_PDF_ARCHIVADO','resguardos',$id->value,$actor,null,
                ['size'=>strlen($bytes)],$requestId,(string)$row['equipo_id']);
        });
    }

    public function custodyPdf(EntityId $id): DocumentDownload
    {
        $this->requireCustodyArchive();
        $row = $this->query('SELECT pdf,pdf_sha256 FROM resguardos WHERE id=?',[$id->value])->fetch();
        if (!$row || $row['pdf'] === null) { throw new HttpFailure(404,'Aún no hay un PDF guardado para este resguardo.'); }
        if (!hash_equals($row['pdf_sha256'],hash('sha256',$row['pdf'],true))) { throw new \RuntimeException('CUSTODY_PDF_INTEGRITY'); }
        return new DocumentDownload($row['pdf'],'resguardo-'.$id->value.'.pdf',null,SIGNED_PDF_MIME,true);
    }
}
function handleCustody(string $method,string $path,array $query,array $body,CustodyRepository $repo,UserId $actor,string $requestId): array
{
    if ($path==='/prices') {
        if ($method==='GET') {
            queryFields($query,['modelId','inactive']);$inactive=queryText($query,'inactive',1,'0');
            if (!in_array($inactive,['0','1'],true)) { throw new HttpFailure(400,'Filtro de precio inválido.'); }
            return [200,$repo->prices(isset($query['modelId'])?EntityId::parse($query['modelId']):null,$inactive==='1')];
        }
        if ($method==='POST') { return [201,$repo->savePrice($actor,null,$body,$requestId)]; }
    } elseif (preg_match('#^/prices/([1-9][0-9]{0,19})$#D',$path,$m)) {
        if ($method==='PATCH') { return [200,$repo->savePrice($actor,new EntityId($m[1]),$body,$requestId)]; }
    } elseif ($path==='/custody/pdf-template') {
        if ($method==='GET') {
            queryFields($query,['type','hash','recipient']);
            $type=queryText($query,'type',20,'TELEFONO');
            if (EquipmentType::tryFrom($type)===null) { throw new HttpFailure(400,'Tipo inválido.'); }
            $hash=isset($query['hash'])?queryText($query,'hash',64):null;
            $recipient=queryText($query,'recipient',1,'0');
            if (!in_array($recipient,['0','1'],true)) { throw new HttpFailure(400,'Opción de responsable inválida.'); }
            return [200,(new CustodyPdfTemplate())->payload($type,$hash,$recipient==='1')];
        }
    } elseif ($path==='/custody/preview') {
        if ($method==='POST') { exactFields($body,['date','amount','model']);return [200,new DocumentDownload((new CustodyTemplate())->render(CustodyFields::parse($body)),'vista-previa-resguardo.docx')]; }
    } elseif (preg_match('#^/equipment/([1-9][0-9]{0,19})/custody$#D',$path,$m)) {
        $equipment=new EntityId($m[1]);
        if ($method==='GET') { return [200,$repo->custodyList($equipment)]; }
        if ($method==='POST') {
            queryFields($query,['format']);$format=queryText($query,'format',4,'docx');
            if (!in_array($format,['docx','pdf'],true)) { throw new HttpFailure(400,'Formato inválido.'); }
            $download=$repo->generateCustody($actor,$equipment,$body,new CustodyTemplate(),$requestId);
            if ($format==='docx') { return [201,$download]; }
            if ($download->documentId===null) { throw new \RuntimeException('CUSTODY_DOCUMENT_ID'); }
            return [201,$repo->custodySnapshot(new EntityId($download->documentId))];
        }
    } elseif ($method==='GET' && preg_match('#^/custody/([1-9][0-9]{0,19})/pdf$#D',$path,$m)) {
        queryFields($query,[]);
        return [200,$repo->custodyPdf(new EntityId($m[1]))];
    } elseif (preg_match('#^/custody/([1-9][0-9]{0,19})/pdf-data$#D',$path,$m)) {
        if ($method==='GET') { queryFields($query,[]);return [200,$repo->custodySnapshot(new EntityId($m[1]))]; }
    } elseif (preg_match('#^/custody/([1-9][0-9]{0,19})$#D',$path,$m)) {
        if ($method==='GET') { return [200,$repo->custodyDownload(new EntityId($m[1]))]; }
        if ($method==='PATCH') { return [200,$repo->editCustody($actor,new EntityId($m[1]),$body,new CustodyTemplate(),$requestId)]; }
    } else { throw new HttpFailure(404,'Recurso no encontrado.'); }
    throw new HttpFailure(405,'Método no permitido.');
}
