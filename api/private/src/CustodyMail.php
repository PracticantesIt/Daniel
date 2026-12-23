<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

function custodyMailAddress(mixed $value): string
{
    $email = is_string($value) ? trim($value) : '';
    if (strlen($email)>254 || preg_match('/[^\x21-\x7e]|[<>]/D',$email) || !filter_var($email,FILTER_VALIDATE_EMAIL)) {
        throw new HttpFailure(400,'Captura un correo electrónico válido para este responsable.');
    }
    return $email;
}

function custodyMailLink(string $origin, string $base, string $database, string $token, bool $payroll, bool $returnAct = false): string
{
    $fragment = $returnAct ? '#confirmar-acta?' : '#confirmar-resguardo?';
    return $origin.$base.'?base='.($database==='nueva' ? 'nueva' : 'vieja').$fragment
        .http_build_query(['t'=>$token,'n'=>$payroll ? '1' : '0'],'','&',PHP_QUERY_RFC3986);
}

function custodyMailMessage(array $delivery, string $link, bool $returnAct = false): array
{
    $deadline = new \DateTimeImmutable($delivery['expiresAt'],new \DateTimeZone('UTC'));
    $local = $deadline->setTimezone(new \DateTimeZone('America/Mexico_City'))->format('d/m/Y H:i');
    $subject = $returnAct ? 'Firma tu acta de devolución de equipo de TI' : 'Firma tu resguardo de equipo de TI';
    $invitation = $returnAct ? 'Revisa tu acta de devolución y firma desde este enlace personal:'
        : 'Revisa tu resguardo de equipo y firma la recepción desde este enlace personal:';
    $instructions = $returnAct ? 'Pulsa Abrir mi acta, lee el PDF y confirma con Firmar devolución.'
        : 'Pulsa Abrir mi resguardo, lee el PDF y confirma con Firmar recepción.';
    $text = "Hola, ".$delivery['name'].".\r\n\r\n"
        .$invitation."\r\n\r\n"
        .$link."\r\n\r\n"
        .($delivery['requiresPayroll'] ? "Ten a la mano tu número de nómina para abrir el documento.\r\n" : '')
        .$instructions."\r\n"
        ."El enlace vence el ".$local." (hora de Querétaro).\r\n\r\n"
        ."IT Querétaro · Grammer\r\n";
    return [
        'subject'=>'=?UTF-8?B?'.base64_encode($subject).'?=',
        'content'=>chunk_split(base64_encode($text),76,"\r\n"),
        'headers'=>['MIME-Version'=>'1.0','Content-Type'=>'text/plain; charset=UTF-8','Content-Transfer-Encoding'=>'base64'],
    ];
}

function custodyMailTransport(array $config): ?string
{
    if (isset($config['custody_mail'])) {
        return function_exists('curl_init') && in_array('smtps',curl_version()['protocols'],true) ? 'smtp' : null;
    }
    return !empty($config['production']) && PHP_OS_FAMILY!=='Windows' && function_exists('mail')
        && trim((string)ini_get('sendmail_path'))!=='' ? 'hosting' : null;
}

function sendCustodyMail(array $config, string $transport, array $delivery, string $link, bool $returnAct = false): void
{
    deliverMail($config,$transport,custodyMailAddress($delivery['email']),custodyMailMessage($delivery,$link,$returnAct));
}

/** Entrega un mensaje ya armado (asunto, contenido y cabeceras MIME) por el transporte disponible. */
function deliverMail(array $config, string $transport, string $email, array $message): void
{
    if ($transport==='hosting') {
        // El servicio de correo local asigna el remitente verificado del alojamiento.
        if (!@mail($email,$message['subject'],$message['content'],$message['headers'])) {
            throw new HttpFailure(502,'El alojamiento no aceptó el correo. Vuelve a intentar.');
        }
        return;
    }
    $sender = custodyMailAddress($config['custody_mail']['user']);
    $headers = $message['headers']+[
        'From'=>'Grammer IT <'.$sender.'>','To'=>'<'.$email.'>','Subject'=>$message['subject'],
        'Date'=>gmdate('D, d M Y H:i:s').' +0000','Message-ID'=>'<'.bin2hex(random_bytes(16)).'@'.substr(strrchr($sender,'@') ?: '@grammer.local',1).'>',
    ];
    $body = implode("\r\n",array_map(static fn(string $key,string $value): string=>$key.': '.$value,
        array_keys($headers),array_values($headers)))."\r\n\r\n".$message['content'];
    $handle = curl_init('smtps://smtp.hostinger.com:465');
    if ($handle === false) { throw new HttpFailure(503,'El correo de TI no está disponible.'); }
    $stream = fopen('php://temp','w+b');
    if ($stream === false) { throw new \RuntimeException('CUSTODY_MAIL_STREAM'); }
    try {
        fwrite($stream,$body);
        rewind($stream);
        curl_setopt_array($handle,[
            CURLOPT_USERNAME=>$sender,CURLOPT_PASSWORD=>$config['custody_mail']['password'],
            CURLOPT_MAIL_FROM=>$sender,CURLOPT_MAIL_RCPT=>[$email],CURLOPT_UPLOAD=>true,CURLOPT_INFILE=>$stream,
            CURLOPT_INFILESIZE=>strlen($body),CURLOPT_RETURNTRANSFER=>true,
            CURLOPT_SSL_VERIFYPEER=>true,CURLOPT_SSL_VERIFYHOST=>2,
            CURLOPT_CONNECTTIMEOUT=>5,CURLOPT_TIMEOUT=>14,
        ]);
        if (curl_exec($handle)===false) {
            $code = curl_errno($handle);
            error_log('Inventario correo SMTP error '.$code);
            // El código y el texto de cURL no contienen la contraseña; ayudan a TI a ubicar la falla.
            throw new HttpFailure(502,'El buzón de TI no pudo enviar el correo ('.curl_strerror($code).', código '.$code.'). Revisa la cuenta y la contraseña del buzón o vuelve a intentar.');
        }
    } finally { fclose($stream); }
}

trait SendsCustodyMail
{
    private ?bool $custodyMailSchema = null;

    private function hasCustodyMailSchema(): bool
    {
        return $this->custodyMailSchema ??= (int)$this->query("SELECT COUNT(*) FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA=DATABASE() AND ((TABLE_NAME='responsables' AND COLUMN_NAME='correo')
                OR (TABLE_NAME='resguardos' AND COLUMN_NAME='firmado_por_enlace_en')
                OR (TABLE_NAME='resguardo_correos' AND COLUMN_NAME='token_sha256'))")->fetchColumn() === 3;
    }

    public function emailCustodyLink(UserId $actor, EntityId $document, EntityId $assignment, ?string $address, callable $deliver, string $requestId): array
    {
        if (!$this->hasCustodyMailSchema()) { throw new HttpFailure(503,'El envío por correo aún no está habilitado en esta base.'); }
        $delivery = $this->transaction(function () use ($actor,$document,$assignment,$address,$requestId): array {
            $this->lockInventory();
            $this->lockEditor($actor);
            $context = $this->custodyConfirmations($document);
            $person = $this->editableCustodySigner($context,$assignment);
            $email = custodyMailAddress($address ?? $person['email']);
            if ($person['status']!=='PENDIENTE') {
                $this->createCustodyLink($actor,$document,$assignment,$context,$person,$requestId);
            }
            if ($person['status']==='PENDIENTE') {
                // Reenviar un enlace vigente le da al destinatario la vigencia completa, no las horas que le quedaban.
                $this->query('UPDATE resguardo_confirmaciones SET vence_en=GREATEST(vence_en,DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 7 DAY))
                    WHERE resguardo_id=? AND asignacion_id=? AND confirmada_en IS NULL AND revocada_en IS NULL',
                    [$document->value,$assignment->value]);
            }
            $root = $this->query('SELECT token_sha256,vence_en FROM resguardo_confirmaciones
                WHERE resguardo_id=? AND asignacion_id=?',[$document->value,$assignment->value])->fetch();
            $previous = $this->query("SELECT destinatario,estado,enviado_en,(solicitado_en > UTC_TIMESTAMP(6)-INTERVAL 40 SECOND) AS reciente
                FROM resguardo_correos WHERE resguardo_id=? AND asignacion_id=? AND token_base_sha256=? AND revocado_en IS NULL
                ORDER BY id DESC LIMIT 1",[$document->value,$assignment->value,$root['token_sha256']])->fetch();
            if ($previous && $previous['reciente']) {
                if ($previous['estado']==='ENVIANDO') { throw new HttpFailure(409,'Ya hay un envío en curso para esta persona.'); }
                if ($previous['estado']==='ENVIADO' && $previous['destinatario']===$email) {
                    return ['email'=>$email,'sentAt'=>$previous['enviado_en']];
                }
            }
            $token = base64url(random_bytes(32));
            $this->query('INSERT INTO resguardo_correos
                (resguardo_id,asignacion_id,token_sha256,token_base_sha256,destinatario,enviado_por) VALUES (?,?,?,?,?,?)',
                [$document->value,$assignment->value,hash('sha256',$token,true),$root['token_sha256'],$email,$actor->value]);
            return ['email'=>$email,'id'=>(string)$this->connection()->lastInsertId(),'token'=>$token,'rootHash'=>$root['token_sha256'],'expiresAt'=>$root['vence_en'],
                'requiresPayroll'=>$person['requiresPayroll'],'name'=>$person['name'],'equipmentId'=>$context['equipmentId']];
        });
        if (isset($delivery['sentAt'])) { return $delivery; }
        try {
            $deliver($delivery);
        } catch (\Throwable $failure) {
            $this->query("UPDATE resguardo_correos SET estado='ERROR' WHERE id=? AND estado='ENVIANDO'",[$delivery['id']]);
            throw $failure;
        }
        return $this->transaction(function () use ($actor,$document,$assignment,$delivery,$requestId): array {
            $this->query("UPDATE resguardo_correos SET estado='ENVIADO',enviado_en=UTC_TIMESTAMP(6) WHERE id=?",[$delivery['id']]);
            // Los enlaces enviados a otro correo se revocan solo cuando el nuevo ya salió: un envío fallido no deja a la persona sin enlace.
            $this->query('UPDATE resguardo_correos SET revocado_en=UTC_TIMESTAMP(6)
                WHERE resguardo_id=? AND asignacion_id=? AND token_base_sha256=? AND id<? AND destinatario<>? AND revocado_en IS NULL',
                [$document->value,$assignment->value,$delivery['rootHash'],$delivery['id'],$delivery['email']]);
            $this->query('UPDATE responsables r JOIN asignaciones a ON a.responsable_id=r.id
                JOIN resguardo_correos m ON m.asignacion_id=a.id AND m.revocado_en IS NULL
                SET r.correo=m.destinatario WHERE m.id=?',[$delivery['id']]);
            $this->changeAudit('RESGUARDO_ENLACE_ENVIADO','resguardos',$document->value,$actor,null,
                ['assignmentId'=>$assignment->value],$requestId,$delivery['equipmentId']);
            $sentAt = $this->query('SELECT enviado_en FROM resguardo_correos WHERE id=?',[$delivery['id']])->fetchColumn();
            return ['email'=>$delivery['email'],'sentAt'=>$sentAt];
        });
    }
}
