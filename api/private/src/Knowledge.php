<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

enum ArticleState:string { case Draft='BORRADOR'; case Published='PUBLICADO'; case Archived='ARCHIVADO'; }
final class ArticleInput
{
    public function __construct(public readonly string $title, public readonly string $content, public readonly ?EntityId $categoryId,
        public readonly ArticleState $state, public readonly ?string $version) {}
    public static function parse(array $body, bool $editing): self
    {
        exactFields($body,['title','content','categoryId','state','version']);
        $state=is_string($body['state'])?ArticleState::tryFrom($body['state']):null;
        if ($state===null || !$editing && $body['version']!==null) { throw new HttpFailure(400,'Estado o versión inválidos.'); }
        return new self(dataText($body['title'],200),dataText($body['content'],20000,true),EntityId::optional($body['categoryId']),$state,$editing?dataVersion($body['version']):null);
    }
}
interface KnowledgeRepository
{
    public function articlePage(array $query, bool $editor): array;
    public function article(EntityId $id, bool $editor): array;
    public function knowledgeCategories(): array;
    public function saveArticle(UserId $actor, ?EntityId $id, ArticleInput $input, string $requestId): array;
    public function archiveArticle(UserId $actor, EntityId $id, string $version, string $requestId): array;
    public function createKnowledgeCategory(UserId $actor, string $name, string $requestId): array;
}
trait ManagesKnowledge
{
    public function knowledgeCategories(): array
    {
        return array_map(static fn(array $r):array=>['id'=>(string)$r['id'],'name'=>$r['nombre']],$this->query('SELECT id,nombre FROM categorias_conocimiento ORDER BY nombre')->fetchAll());
    }
    private function articleSelect(): string
    {
        return 'SELECT a.*,c.nombre AS categoria,u.nombre_usuario AS autor FROM articulos_conocimiento a JOIN categorias_conocimiento c ON c.id=a.categoria_id JOIN usuarios u ON u.id=a.actualizado_por';
    }
    private function articleRecord(array $r, bool $full): array
    {
        $item=['id'=>(string)$r['id'],'title'=>$r['titulo'],'categoryId'=>(string)$r['categoria_id'],'category'=>$r['categoria'],'slug'=>$r['slug'],
            'state'=>$r['estado'],'author'=>$r['autor'],'createdAt'=>$r['creado_en'],'version'=>$r['actualizado_en']];
        if ($full) { $item['content']=$r['contenido_markdown']; }
        else { $item['excerpt']=preg_replace('/\s+/u',' ',preg_replace('/[#*`>\[\]]/u','',$r['extracto'])); }
        return $item;
    }
    public function article(EntityId $id, bool $editor): array
    {
        $r=$this->query($this->articleSelect().' WHERE a.id=?'.($editor?'':" AND a.estado='PUBLICADO'"),[$id->value])->fetch();
        if (!$r) { throw new HttpFailure(404,'Artículo no encontrado.'); }
        return $this->articleRecord($r,true);
    }
    public function articlePage(array $query, bool $editor): array
    {
        queryFields($query,['q','state','categoryId','page']);
        $q=queryText($query,'q'); $state=queryText($query,'state',20,$editor?'all':'PUBLICADO'); $category=queryText($query,'categoryId',20,'all'); $page=queryPage($query);
        if ($state!=='all' && ArticleState::tryFrom($state)===null || !$editor && !in_array($state,['all','PUBLICADO'],true)) { throw new HttpFailure(400,'Estado no disponible.'); }
        $where=' WHERE 1=1'; $values=[];
        if (!$editor) { $where.=" AND a.estado='PUBLICADO'"; }
        elseif ($state!=='all') { $where.=' AND a.estado=?'; $values[]=$state; }
        if ($category!=='all') { $where.=' AND a.categoria_id=?'; $values[]=EntityId::parse($category)->value; }
        if ($q!=='') { $where.=" AND (a.titulo LIKE ? ESCAPE '=' OR a.contenido_markdown LIKE ? ESCAPE '=')"; $values[]=searchLike($q); $values[]=searchLike($q); }
        $total=(int)$this->query('SELECT COUNT(*) FROM articulos_conocimiento a'.$where,$values)->fetchColumn();
        $select=str_replace('SELECT a.*,','SELECT a.id,a.titulo,a.categoria_id,a.slug,a.estado,a.creado_en,a.actualizado_en,LEFT(a.contenido_markdown,220) AS extracto,',$this->articleSelect());
        $rows=$this->query($select.$where.' ORDER BY a.actualizado_en DESC,a.id DESC LIMIT 20 OFFSET '.(($page-1)*20),$values)->fetchAll();
        return ['items'=>array_map(fn(array $r):array=>$this->articleRecord($r,false),$rows),'total'=>$total,'page'=>$page,'pageSize'=>20];
    }
    public function saveArticle(UserId $actor, ?EntityId $id, ArticleInput $input, string $requestId): array
    {
        return $this->transaction(function () use ($actor,$id,$input,$requestId): array {
            $this->lockEditor($actor); $before=null;
            if ($id!==null) {
                $this->query('SELECT id FROM articulos_conocimiento WHERE id=? FOR UPDATE',[$id->value])->fetchAll();
                $before=$this->article($id,true);
                if ($before['version']!==$input->version) { throw new HttpFailure(409,'El artículo cambió. Recarga antes de guardar.'); }
            }
            $category=$input->categoryId?->value;
            if ($category===null) {
                $this->query("INSERT INTO categorias_conocimiento (nombre) VALUES ('General') ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)");
                $category=(string)$this->query("SELECT id FROM categorias_conocimiento WHERE nombre='General'")->fetchColumn();
            } elseif ($this->query('SELECT id FROM categorias_conocimiento WHERE id=?',[$category])->fetchColumn()===false) { throw new HttpFailure(400,'Categoría no disponible.'); }
            if ($id===null) {
                $this->query('INSERT INTO articulos_conocimiento (categoria_id,titulo,slug,contenido_markdown,estado,creado_por,actualizado_por) VALUES (?,?,?,?,?,?,?)',[$category,$input->title,'art-'.bin2hex(random_bytes(10)),$input->content,$input->state->value,$actor->value,$actor->value]);
                $id=new EntityId($this->connection()->lastInsertId());
            } else {
                $this->query('UPDATE articulos_conocimiento SET categoria_id=?,titulo=?,contenido_markdown=?,estado=?,actualizado_por=?,actualizado_en=GREATEST(UTC_TIMESTAMP(6),DATE_ADD(actualizado_en,INTERVAL 1 MICROSECOND)) WHERE id=?',[$category,$input->title,$input->content,$input->state->value,$actor->value,$id->value]);
            }
            $after=$this->article($id,true); $this->changeAudit($before===null?'ARTICULO_CREADO':'ARTICULO_ACTUALIZADO','articulos_conocimiento',$id->value,$actor,$before,$after,$requestId); return $after;
        });
    }
    public function archiveArticle(UserId $actor, EntityId $id, string $version, string $requestId): array
    {
        return $this->transaction(function () use ($actor,$id,$version,$requestId): array {
            $this->lockEditor($actor); $this->query('SELECT id FROM articulos_conocimiento WHERE id=? FOR UPDATE',[$id->value])->fetchAll();
            $before=$this->article($id,true);
            if ($before['version']!==$version) { throw new HttpFailure(409,'El artículo cambió. Recarga antes de archivarlo.'); }
            if ($before['state']==='ARCHIVADO') { return $before; }
            $this->query("UPDATE articulos_conocimiento SET estado='ARCHIVADO',actualizado_por=?,actualizado_en=GREATEST(UTC_TIMESTAMP(6),DATE_ADD(actualizado_en,INTERVAL 1 MICROSECOND)) WHERE id=?",[$actor->value,$id->value]);
            $after=$this->article($id,true); $this->changeAudit('ARTICULO_ARCHIVADO','articulos_conocimiento',$id->value,$actor,$before,$after,$requestId); return $after;
        });
    }
    public function createKnowledgeCategory(UserId $actor, string $name, string $requestId): array
    {
        return $this->transaction(function () use ($actor,$name,$requestId): array {
            $this->lockEditor($actor);
            $q=$this->query('INSERT INTO categorias_conocimiento (nombre) VALUES (?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)',[$name]);
            $row=$this->query('SELECT id,nombre FROM categorias_conocimiento WHERE nombre=?',[$name])->fetch();
            $result=['id'=>(string)$row['id'],'name'=>$row['nombre']];
            if ($q->rowCount()===1) { $this->changeAudit('CATEGORIA_CREADA','categorias_conocimiento',$result['id'],$actor,null,$result,$requestId); }
            return $result;
        });
    }
}
function handleKnowledge(string $method, string $path, array $query, array $body, KnowledgeRepository $repo, UserId $actor, bool $editor, string $requestId): array
{
    if ($path==='/knowledge/categories') {
        if ($method==='GET') { return [200,$repo->knowledgeCategories()]; }
        if ($method==='POST') { exactFields($body,['name']); return [201,$repo->createKnowledgeCategory($actor,dataText($body['name'],120),$requestId)]; }
    }
    if ($path==='/knowledge') {
        if ($method==='GET') { return [200,$repo->articlePage($query,$editor)]; }
        if ($method==='POST') { return [201,$repo->saveArticle($actor,null,ArticleInput::parse($body,false),$requestId)]; }
    }
    if (preg_match('#^/knowledge/([^/]+)$#D',$path,$m)) {
        $id=new EntityId($m[1]);
        if ($method==='GET') { return [200,$repo->article($id,$editor)]; }
        if ($method==='PATCH') { return [200,$repo->saveArticle($actor,$id,ArticleInput::parse($body,true),$requestId)]; }
    }
    if ($method==='POST' && preg_match('#^/knowledge/([^/]+)/archive$#D',$path,$m)) {
        exactFields($body,['version']); return [200,$repo->archiveArticle($actor,new EntityId($m[1]),dataVersion($body['version']),$requestId)];
    }
    throw new HttpFailure(404,'Recurso no encontrado.');
}
