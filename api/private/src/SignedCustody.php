<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

const SIGNED_PDF_LIMIT = 8388608;
const SIGNED_PDF_MIME = 'application/pdf';

function signedUploadPath(string $path): bool
{
    return (bool)preg_match('#^/assets/assignments/[1-9][0-9]{0,19}/signed$#D', $path);
}

function validEvidencePdf(string $bytes): void
{
    if (strlen($bytes) > SIGNED_PDF_LIMIT) { throw new HttpFailure(413,'El PDF supera 8 MB.'); }
    if (!preg_match('/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/D',$bytes)
        || !preg_match('/%%EOF[\r\n\t ]*\z/',substr($bytes,-1024))
        || (new \finfo(FILEINFO_MIME_TYPE))->buffer($bytes) !== SIGNED_PDF_MIME) {
        throw new HttpFailure(415,'Selecciona un archivo PDF válido.');
    }
}

interface SignedCustodyRepository
{
    public function signedCustodyPage(array $query, ?EntityId $equipment = null): array;
    public function uploadSignedCustody(UserId $actor, EntityId $assignment, string $bytes, string $requestId): array;
    public function signedCustodyPdf(EntityId $id): DocumentDownload;
}

trait StoresSignedCustody
{
    private function signedDirectory(): string
    {
        $directory = $this->config['signed_directory'] ?? dirname(__DIR__) . '/documentos-firmados';
        if (!is_dir($directory) && !@mkdir($directory,0700,true) && !is_dir($directory)) {
            throw new \RuntimeException('SIGNED_STORAGE_DIRECTORY');
        }
        if (is_link($directory)) { throw new \RuntimeException('SIGNED_STORAGE_LINK'); }
        return $directory;
    }

    private function signedSelect(): string
    {
        return 'SELECT f.*,a.equipo_id,a.responsable_id,v.modelo,r.nombre AS responsable,u.nombre_usuario AS actor
            FROM resguardos_firmados f JOIN asignaciones a ON a.id=f.asignacion_id JOIN v_inventario_actual v ON v.id=a.equipo_id
            JOIN responsables r ON r.id=a.responsable_id JOIN usuarios u ON u.id=f.cargado_por';
    }

    private function signedRecord(array $row): array
    {
        return [
            'id'=>(string)$row['id'], 'assignmentId'=>(string)$row['asignacion_id'], 'equipmentId'=>(string)$row['equipo_id'],
            'responsibleId'=>(string)$row['responsable_id'], 'model'=>$row['modelo'], 'responsible'=>$row['responsable'],
            'uploadedBy'=>$row['actor'], 'uploadedAt'=>$row['cargado_en'], 'size'=>(int)$row['tamano'],
        ];
    }

    public function signedCustodyPage(array $query, ?EntityId $equipment = null): array
    {
        $this->requireOperationalSchema();
        queryFields($query,['q','page']);
        $search = queryText($query,'q',100);
        $sql = $this->signedSelect() . ' WHERE 1=1';
        $values = [];
        $assignment = null;
        $assignments = [];
        if ($equipment !== null) {
            $assignment = $this->query('SELECT asignacion_id,responsable_id,responsable FROM v_inventario_actual WHERE id=?',[$equipment->value])->fetch();
            if (!$assignment) { throw new HttpFailure(404,'Equipo no encontrado.'); }
            $sql .= ' AND a.equipo_id=?';
            $values[] = $equipment->value;
            $assignments = array_map(static fn(array $row): array => [
                'id'=>(string)$row['id'],'responsible'=>$row['nombre'],'from'=>$row['iniciada_en'],'active'=>$row['vigente'] !== null,
            ],$this->query('SELECT a.id,a.iniciada_en,a.vigente,r.nombre FROM asignaciones a
                JOIN responsables r ON r.id=a.responsable_id WHERE a.equipo_id=? ORDER BY a.vigente DESC,a.id DESC LIMIT 100',
                [$equipment->value])->fetchAll());
        }
        if ($search !== '') {
            $sql .= " AND (CAST(a.equipo_id AS CHAR)=? OR r.nombre LIKE ? ESCAPE '=' OR v.modelo LIKE ? ESCAPE '=')";
            array_push($values,$search,searchLike($search),searchLike($search));
        }
        return $this->registryPage($sql,$values,' ORDER BY f.id DESC',queryPage($query),fn(array $row): array => $this->signedRecord($row)) + [
            'assignments'=>$assignments,
            'current'=>$assignment && $assignment['responsable_id'] !== null
                ? ['assignmentId'=>(string)$assignment['asignacion_id'],'responsible'=>$assignment['responsable']] : null,
        ];
    }

    private function signedBytes(array $row): string
    {
        if (!preg_match('/^[a-f0-9]{64}$/D',$row['archivo'])) { throw new \RuntimeException('SIGNED_FILE_KEY'); }
        $path = $this->signedDirectory() . '/' . $row['archivo'] . '.pdf';
        $bytes = is_file($path) && !is_link($path) ? @file_get_contents($path,false,null,0,SIGNED_PDF_LIMIT+1) : false;
        if ($bytes === false || strlen($bytes) !== (int)$row['tamano'] || !hash_equals($row['sha256'],hash('sha256',$bytes))) {
            throw new HttpFailure(503,'El archivo firmado no está disponible. Contacta a TI.');
        }
        return $bytes;
    }

    public function signedCustodyPdf(EntityId $id): DocumentDownload
    {
        $this->requireOperationalSchema();
        $row = $this->query('SELECT archivo,sha256,tamano FROM resguardos_firmados WHERE id=?',[$id->value])->fetch();
        if (!$row) { throw new HttpFailure(404,'Resguardo firmado no encontrado.'); }
        return new DocumentDownload($this->signedBytes($row),'resguardo-firmado-'.$id->value.'.pdf',null,SIGNED_PDF_MIME,true);
    }

    public function uploadSignedCustody(UserId $actor, EntityId $assignment, string $bytes, string $requestId): array
    {
        $this->requireOperationalSchema();
        $size = strlen($bytes);
        validEvidencePdf($bytes);
        $sha = hash('sha256',$bytes);
        $path = null;
        try {
            return $this->transaction(function () use ($actor,$assignment,$bytes,$size,$sha,$requestId,&$path): array {
                $this->lockInventory();
                $this->lockEditor($actor);
                $row = $this->query('SELECT equipo_id,responsable_id FROM asignaciones WHERE id=? FOR UPDATE',[$assignment->value])->fetch();
                if (!$row || $row['responsable_id'] === null) { throw new HttpFailure(404,'Asignación con responsable no encontrada.'); }
                $existing = $this->query($this->signedSelect().' WHERE f.asignacion_id=? AND f.sha256=? FOR UPDATE',[$assignment->value,$sha])->fetch();
                if ($existing) {
                    $this->signedBytes($existing);
                    return $this->signedRecord($existing);
                }
                $key = bin2hex(random_bytes(32));
                $destination = $this->signedDirectory() . '/' . $key . '.pdf';
                $file = @fopen($destination,'xb');
                if (!$file) { throw new HttpFailure(503,'No se pudo guardar el PDF en el servidor.'); }
                $path = $destination;
                try {
                    if (fwrite($file,$bytes) !== $size || !fflush($file)) { throw new \RuntimeException('SIGNED_FILE_WRITE'); }
                    @chmod($destination,0600);
                } finally { fclose($file); }
                $this->query('INSERT INTO resguardos_firmados(asignacion_id,archivo,sha256,tamano,cargado_por) VALUES (?,?,?,?,?)',
                    [$assignment->value,$key,$sha,$size,$actor->value]);
                $id = (string)$this->connection()->lastInsertId();
                $saved = $this->signedRecord($this->query($this->signedSelect().' WHERE f.id=?',[$id])->fetch());
                $this->changeAudit('RESGUARDO_FIRMADO_CARGADO','resguardos_firmados',$id,$actor,null,
                    $saved+['sha256'=>$sha],$requestId,(string)$row['equipo_id']);
                return $saved;
            });
        } catch (\Throwable $error) {
            if ($path !== null) { @unlink($path); }
            throw $error;
        }
    }
}
