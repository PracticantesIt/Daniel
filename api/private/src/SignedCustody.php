<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }
require_once __DIR__ . '/CustodyConfirmations.php';

const SIGNED_PDF_LIMIT = 8388608;
const SIGNED_PDF_MIME = 'application/pdf';

function signedUploadPath(string $path): bool
{
    return (bool)preg_match('#^/assets/(?:assignments|custody)/[1-9][0-9]{0,19}/signed$#D', $path);
}

function custodyPdfUploadPath(string $path): bool
{
    return (bool)preg_match('#^/custody/[1-9][0-9]{0,19}/pdf$#D',$path);
}

function validEvidencePdf(string $bytes): void
{
    if (strlen($bytes) > SIGNED_PDF_LIMIT) { throw new HttpFailure(413,'El PDF supera 8 MB.'); }
    if (!preg_match('/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/D',$bytes)
        || !preg_match('/%%EOF[\r\n\t ]*\z/',substr($bytes,-1024))
        || (new \finfo(FILEINFO_MIME_TYPE))->buffer($bytes) !== SIGNED_PDF_MIME) {
        throw new HttpFailure(415,'Selecciona un archivo PDF válido.');
    }
    // Un documento de evidencia es una imagen firmada: no necesita scripts, adjuntos ni cifrado.
    // La revisión lee los nombres del PDF (con sus escapes #XX); no ve dentro de flujos comprimidos.
    preg_match_all('/\/[A-Za-z0-9#_.\-]{4,40}/',$bytes,$names);
    foreach (array_unique($names[0]) as $name) {
        $decoded = strtolower(preg_replace_callback('/#([0-9A-Fa-f]{2})/',static fn(array $m): string => chr((int)hexdec($m[1])),$name));
        if (in_array($decoded,['/javascript','/launch','/embeddedfile','/richmedia','/xfa','/encrypt','/importdata','/submitform'],true)) {
            throw new HttpFailure(415,'El PDF contiene scripts, archivos adjuntos o cifrado. Genera uno limpio (imprimir a PDF) y vuelve a cargarlo.');
        }
    }
}

interface SignedCustodyRepository
{
    public function signedCustodyPage(array $query, ?EntityId $equipment = null): array;
    public function uploadSignedCustody(UserId $actor, EntityId $assignment, string $bytes, string $requestId): array;
    public function signedCustodyPdf(EntityId $id): DocumentDownload;
    public function uploadSignedDocument(UserId $actor, EntityId $document, string $bytes, string $requestId): array;
    public function custodyLibrary(array $query, ?EntityId $equipment): array;
    public function custodyConfirmations(EntityId $document): array;
    public function issueCustodyLink(UserId $actor, EntityId $document, EntityId $assignment, bool $revoke, string $requestId): array;
    public function openCustodyLink(string $token, ?string $payroll, bool $pdf): array|DocumentDownload;
    public function acceptCustodyLink(string $token, ?string $payroll, string $hash, string $requestId): array;
    public function emailCustodyLink(UserId $actor, EntityId $document, EntityId $assignment, ?string $address, callable $deliver, string $requestId): array;
}

trait StoresSignedCustody
{
    use ManagesCustodyConfirmations;

    private bool $custodyArchive = false;

    private function hasCustodyArchive(): bool
    {
        return $this->custodyArchive || ($this->custodyArchive = (int)$this->query("SELECT COUNT(*) FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA=DATABASE() AND ((TABLE_NAME='resguardos_firmados' AND COLUMN_NAME='contenido')
                OR (TABLE_NAME='resguardos' AND COLUMN_NAME='pdf_sha256')
                OR (TABLE_NAME='resguardo_asignaciones' AND COLUMN_NAME='asignacion_id'))")->fetchColumn() === 3);
    }

    private function requireCustodyArchive(): void
    {
        if (!$this->hasCustodyArchive()) { throw new HttpFailure(503,'Aplica 018_identidad_resguardos.sql para archivar el documento.'); }
    }

    private function signedAssignments(): string
    {
        $sql = 'SELECT asignacion_id,id FROM resguardos_firmados';
        if ($this->hasCustodyArchive()) {
            $sql .= ' UNION ALL SELECT l.asignacion_id,f.id FROM resguardo_asignaciones l
                JOIN resguardos_firmados f ON f.resguardo_id=l.resguardo_id';
        }
        return $sql;
    }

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
        return 'SELECT f.id,f.asignacion_id,f.archivo,f.sha256,f.tamano,f.cargado_en,a.equipo_id,a.responsable_id,v.modelo,
            r.nombre AS responsable,u.nombre_usuario AS actor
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
            $sql .= " AND (CAST(a.equipo_id AS CHAR)=? OR ".$this->responsibleMatches('r')." OR v.modelo LIKE ? ESCAPE '=')";
            array_push($values,$search,...array_fill(0,3,searchLike($search)));
        }
        return $this->registryPage($sql,$values,' ORDER BY f.id DESC',queryPage($query),fn(array $row): array => $this->signedRecord($row)) + [
            'assignments'=>$assignments,
            'current'=>$assignment && $assignment['responsable_id'] !== null
                ? ['assignmentId'=>(string)$assignment['asignacion_id'],'responsible'=>$assignment['responsable']] : null,
        ];
    }

    public function custodyLibrary(array $query, ?EntityId $equipment): array
    {
        $this->requireCustodyArchive();
        queryFields($query,['q','page']);
        $values = [];
        $payroll = $this->responsiblePayroll('r');
        $confirmations = $this->hasCustodyConfirmations();
        $confirmed = $confirmations ? '(SELECT COUNT(*) FROM resguardo_confirmaciones c WHERE c.resguardo_id=d.id AND c.confirmada_en IS NOT NULL)' : '0';
        $people = $confirmations ? '(SELECT COUNT(*) FROM resguardo_asignaciones l WHERE l.resguardo_id=d.id)' : '0';
        $signedByLink = $this->hasCustodyMailSchema() ? 'd.firmado_por_enlace_en' : 'NULL';
        $generated = "SELECT 'resguardo' AS clase,d.id,d.equipo_id,
                d.modelo_texto AS modelo,COALESCE(
                    (SELECT GROUP_CONCAT(r.nombre ORDER BY a.id SEPARATOR ', ') FROM resguardo_asignaciones v
                        JOIN asignaciones a ON a.id=v.asignacion_id JOIN responsables r ON r.id=a.responsable_id
                        WHERE v.resguardo_id=d.id),
                    NULLIF(JSON_UNQUOTE(JSON_EXTRACT(d.datos_equipo,'$.recipient')),''),'Sin responsable') AS responsable,
                IF(f.id IS NULL,u.nombre_usuario,w.nombre_usuario) AS actor,
                COALESCE(f.cargado_en,$signedByLink,d.creado_en) AS fecha,f.id AS firmado,
                d.pdf_sha256 IS NOT NULL AS pdf,$confirmed AS confirmadas,$people AS personas,$signedByLink AS firma_enlace,
                EXISTS (SELECT 1 FROM resguardo_asignaciones l WHERE l.resguardo_id=d.id) AS vinculado,
                (EXISTS (SELECT 1 FROM resguardo_asignaciones l WHERE l.resguardo_id=d.id) AND NOT EXISTS (
                    SELECT 1 FROM resguardo_asignaciones l JOIN asignaciones x ON x.id=l.asignacion_id
                    WHERE l.resguardo_id=d.id AND x.vigente=1)) AS obsoleto,
                (SELECT GROUP_CONCAT($payroll SEPARATOR ',') FROM resguardo_asignaciones v
                    JOIN asignaciones a ON a.id=v.asignacion_id JOIN responsables r ON r.id=a.responsable_id
                    WHERE v.resguardo_id=d.id) AS nominas
            FROM resguardos d JOIN usuarios u ON u.id=d.generado_por
            LEFT JOIN resguardos_firmados f ON f.resguardo_id=d.id LEFT JOIN usuarios w ON w.id=f.cargado_por";
        $legacy = "SELECT 'firmado',f.id,a.equipo_id,v.modelo,r.nombre,u.nombre_usuario,f.cargado_en,f.id,0,0,0,NULL,1,0,$payroll
            FROM resguardos_firmados f JOIN asignaciones a ON a.id=f.asignacion_id
            JOIN v_inventario_actual v ON v.id=a.equipo_id JOIN responsables r ON r.id=a.responsable_id
            JOIN usuarios u ON u.id=f.cargado_por WHERE f.resguardo_id IS NULL";
        $returns = "SELECT 'devolucion',e.movimiento_id,a.equipo_id,v.modelo,r.nombre,u.nombre_usuario,
                e.cargado_en,e.movimiento_id,0,0,0,NULL,1,0,$payroll
            FROM activos_movimientos_evidencias e JOIN activos_devoluciones t ON t.movimiento_id=e.movimiento_id
            JOIN asignaciones a ON a.id=t.asignacion_id JOIN v_inventario_actual v ON v.id=a.equipo_id
            JOIN responsables r ON r.id=a.responsable_id JOIN usuarios u ON u.id=e.cargado_por WHERE 1=1";
        if ($equipment !== null) {
            $generated .= ' WHERE d.equipo_id=?';
            $legacy .= ' AND a.equipo_id=?';
            $returns .= " AND (a.equipo_id=? OR EXISTS(SELECT 1 FROM activos_devoluciones grupo
                JOIN asignaciones g ON g.id=grupo.asignacion_id WHERE g.equipo_id=?
                AND JSON_UNQUOTE(JSON_EXTRACT(grupo.recepcion,'$.attachmentMovementId'))=CAST(e.movimiento_id AS CHAR)))";
            $values = array_fill(0,4,$equipment->value);
        }
        $sql = "SELECT * FROM ($generated UNION ALL $legacy UNION ALL $returns) documentos WHERE 1=1";
        $search = queryText($query,'q');
        if ($search !== '') {
            $sql .= " AND (CAST(equipo_id AS CHAR)=? OR modelo LIKE ? ESCAPE '=' OR responsable LIKE ? ESCAPE '=' OR nominas LIKE ? ESCAPE '=')";
            array_push($values,$search,...array_fill(0,3,searchLike($search)));
        }
        return $this->registryPage($sql,$values,' ORDER BY fecha DESC,id DESC,clase',queryPage($query),
            static fn(array $row): array => [
                'kind'=>$row['clase'],'id'=>(string)$row['id'],'equipmentId'=>(string)$row['equipo_id'],
                'model'=>$row['modelo'],'responsible'=>$row['responsable'],'actor'=>$row['actor'],'date'=>$row['fecha'],
                'signedId'=>$row['firmado'] === null ? null : (string)$row['firmado'],
                'originalPdf'=>(bool)$row['pdf'],'linked'=>(bool)$row['vinculado'],'closed'=>(bool)$row['obsoleto'],
                'confirmed'=>(int)$row['confirmadas'],'people'=>(int)$row['personas'],'signedByLinkAt'=>$row['firma_enlace'],
            ]) + ['linkConfirmations'=>$confirmations];
    }

    private function signedBytes(array $row): string
    {
        if (!preg_match('/^[a-f0-9]{64}$/D',$row['archivo'])) { throw new \RuntimeException('SIGNED_FILE_KEY'); }
        $bytes = $row['contenido'] ?? null;
        if ($bytes === null) {
            $path = $this->signedDirectory() . '/' . $row['archivo'] . '.pdf';
            $bytes = is_file($path) && !is_link($path) ? @file_get_contents($path,false,null,0,SIGNED_PDF_LIMIT+1) : false;
        }
        if ($bytes === false || strlen($bytes) !== (int)$row['tamano'] || !hash_equals($row['sha256'],hash('sha256',$bytes))) {
            throw new HttpFailure(503,'El archivo firmado no está disponible. Contacta a TI.');
        }
        return $bytes;
    }

    public function signedCustodyPdf(EntityId $id): DocumentDownload
    {
        $this->requireOperationalSchema();
        $row = $this->query('SELECT archivo,sha256,tamano'.($this->hasCustodyArchive()?',contenido':'')
            .' FROM resguardos_firmados WHERE id=?',[$id->value])->fetch();
        if (!$row) { throw new HttpFailure(404,'Resguardo firmado no encontrado.'); }
        return new DocumentDownload($this->signedBytes($row),'resguardo-firmado-'.$id->value.'.pdf',null,SIGNED_PDF_MIME,true);
    }

    public function uploadSignedCustody(UserId $actor, EntityId $assignment, string $bytes, string $requestId): array
    {
        $this->requireOperationalSchema();
        if ($this->hasCustodyArchive()) {
            return $this->saveSignedPdf($actor,$assignment,null,$bytes,$requestId);
        }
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

    public function uploadSignedDocument(UserId $actor, EntityId $document, string $bytes, string $requestId): array
    {
        $this->requireCustodyArchive();
        return $this->saveSignedPdf($actor,null,$document,$bytes,$requestId);
    }

    private function saveSignedPdf(UserId $actor, ?EntityId $assignment, ?EntityId $document, string $bytes, string $requestId): array
    {
        validEvidencePdf($bytes);
        $sha = hash('sha256',$bytes);
        return $this->transaction(function () use ($actor,$assignment,$document,$bytes,$sha,$requestId): array {
            $this->lockInventory();
            $this->lockEditor($actor);
            if ($document !== null) {
                $binding = $this->query('SELECT a.id,d.pdf_sha256 FROM resguardos d JOIN resguardo_asignaciones l ON l.resguardo_id=d.id
                    JOIN asignaciones a ON a.id=l.asignacion_id AND a.equipo_id=d.equipo_id AND a.responsable_id IS NOT NULL
                    WHERE d.id=? ORDER BY a.id LIMIT 1 FOR UPDATE',[$document->value])->fetch();
                if (!$binding) { throw new HttpFailure(409,'El resguardo no tiene una asignación vinculada. Abre la ficha para elegir la asignación correspondiente.'); }
                if ($binding['pdf_sha256'] !== null && hash_equals($binding['pdf_sha256'],hex2bin($sha))) {
                    throw new HttpFailure(409,'Selecciona el PDF con las firmas.');
                }
                $assignment = new EntityId((string)$binding['id']);
                if ($this->hasCustodyConfirmations() && $this->query(
                    'SELECT EXISTS (SELECT 1 FROM resguardo_asignaciones WHERE resguardo_id=?)
                        AND NOT EXISTS (SELECT 1 FROM resguardo_asignaciones l LEFT JOIN resguardo_confirmaciones c
                            ON c.resguardo_id=l.resguardo_id AND c.asignacion_id=l.asignacion_id
                            WHERE l.resguardo_id=? AND c.confirmada_en IS NULL)',
                    [$document->value,$document->value])->fetchColumn()) {
                    throw new HttpFailure(409,'Todas las personas ya firmaron este resguardo por enlace.');
                }
            }
            $context = $this->query('SELECT equipo_id FROM asignaciones WHERE id=? AND responsable_id IS NOT NULL FOR UPDATE',
                [$assignment?->value])->fetch();
            if (!$context) { throw new HttpFailure(404,'Asignación con responsable no encontrada.'); }
            $linked = $document === null ? false : $this->query(
                'SELECT id,sha256 FROM resguardos_firmados WHERE resguardo_id=? FOR UPDATE',[$document->value])->fetch();
            if ($linked && !hash_equals($linked['sha256'],$sha)) { throw new HttpFailure(409,'Este resguardo ya tiene un PDF firmado.'); }
            $existing = $linked ?: $this->query('SELECT id,resguardo_id FROM resguardos_firmados WHERE asignacion_id=? AND sha256=? FOR UPDATE',
                [$assignment->value,$sha])->fetch();
            if ($existing) {
                if (!$linked && $document !== null && $existing['resguardo_id'] !== null) {
                    throw new HttpFailure(409,'El archivo ya está vinculado a otro resguardo.');
                }
                $id = (string)$existing['id'];
                $this->query('UPDATE resguardos_firmados SET contenido=?,tamano=?,resguardo_id=COALESCE(resguardo_id,?) WHERE id=?',
                    [$bytes,strlen($bytes),$document?->value,$id]);
            } else {
                $this->query('INSERT INTO resguardos_firmados(asignacion_id,archivo,sha256,tamano,cargado_por,resguardo_id,contenido)
                    VALUES (?,?,?,?,?,?,?)',[$assignment->value,bin2hex(random_bytes(32)),$sha,strlen($bytes),$actor->value,$document?->value,$bytes]);
                $id = (string)$this->connection()->lastInsertId();
            }
            $saved = $this->signedRecord($this->query($this->signedSelect().' WHERE f.id=?',[$id])->fetch());
            if (!$existing || ($document !== null && !$linked)) {
                $this->changeAudit('RESGUARDO_FIRMADO_CARGADO','resguardos_firmados',$id,$actor,null,
                    $saved+['sha256'=>$sha,'documentId'=>$document?->value],$requestId,(string)$context['equipo_id']);
            }
            return $saved;
        });
    }
}
