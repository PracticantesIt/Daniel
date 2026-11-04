export function createRepository(db) {
  async function roles(connection, id) {
    const [rows] = await connection.execute(
      'SELECT r.codigo FROM roles r JOIN usuario_roles ur ON ur.rol_id = r.id WHERE ur.usuario_id = ? ORDER BY r.codigo', [id]);
    return rows.map(row => row.codigo);
  }
  async function audit(connection, { actor = null, action, entityId = null, data = null, requestId = null }) {
    await connection.execute(
      'INSERT INTO auditoria_eventos (actor_usuario_id, accion, entidad, entidad_id, despues, solicitud_id) VALUES (?, ?, ?, ?, ?, ?)',
      [actor, action, 'usuarios', entityId === null ? null : String(entityId), data === null ? null : JSON.stringify(data), requestId]);
  }
  return {
    async ping() {
      return db.withConnection(async c => {
        await c.query('SELECT 1 FROM usuarios LIMIT 1');
        await c.query('SELECT 1 FROM sesiones_usuario LIMIT 1');
        await c.query('SELECT 1 FROM auth_limites LIMIT 1');
      });
    },
    async consumeLimit(key, window, maximum) {
      return db.withConnection(async c => {
        await c.execute('INSERT INTO auth_limites (clave_hash, ventana, intentos) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE intentos = LEAST(intentos + 1, 1000000)', [key, window]);
        const [rows] = await c.execute('SELECT intentos FROM auth_limites WHERE clave_hash = ? AND ventana = ?', [key, window]);
        return rows[0].intentos <= maximum;
      });
    },
    async findUser(username) {
      return db.withConnection(async c => {
        const [rows] = await c.execute(
          'SELECT id, nombre_usuario, password_hash, activo, (bloqueado_hasta > UTC_TIMESTAMP(6)) AS bloqueado FROM usuarios WHERE nombre_usuario = ? LIMIT 1',
          [username]);
        return rows[0] || null;
      });
    },
    async loginFailure(username, requestId) {
      return db.withConnection(c => audit(c, { action: 'AUTH_LOGIN_FAILED', data: { nombre_usuario: username }, requestId }));
    },
    async startSession(user, hash, oldHash, hours, requestId) {
      return db.transaction(async c => {
        const [rows] = await c.execute(
          'SELECT id, nombre_usuario, password_hash, activo, (bloqueado_hasta > UTC_TIMESTAMP(6)) AS bloqueado FROM usuarios WHERE id = ? FOR UPDATE', [user.id]);
        const current = rows[0];
        if (!current || !current.activo || current.bloqueado || current.password_hash !== user.password_hash) return null;
        if (oldHash) await c.execute('UPDATE sesiones_usuario SET revocada_en = UTC_TIMESTAMP(6) WHERE token_hash = ? AND revocada_en IS NULL', [oldHash]);
        await c.execute(
          'INSERT INTO sesiones_usuario (token_hash, usuario_id, expira_en) VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(6), INTERVAL ? HOUR))',
          [hash, user.id, hours]);
        await c.execute('UPDATE usuarios SET ultimo_acceso_en = UTC_TIMESTAMP(6) WHERE id = ?', [user.id]);
        await audit(c, { actor: user.id, action: 'AUTH_LOGIN', entityId: user.id, requestId });
        return { ...current, roles: await roles(c, user.id) };
      });
    },
    async findSession(hash, idleMinutes) {
      return db.withConnection(async c => {
        const [rows] = await c.execute(
          'SELECT u.id, u.nombre_usuario FROM sesiones_usuario s JOIN usuarios u ON u.id = s.usuario_id ' +
          'WHERE s.token_hash = ? AND s.revocada_en IS NULL AND s.expira_en > UTC_TIMESTAMP(6) ' +
          'AND s.ultima_actividad_en > DATE_SUB(UTC_TIMESTAMP(6), INTERVAL ? MINUTE) ' +
          'AND u.activo = 1 AND (u.bloqueado_hasta IS NULL OR u.bloqueado_hasta <= UTC_TIMESTAMP(6))',
          [hash, idleMinutes]);
        if (!rows.length) return null;
        await c.execute('UPDATE sesiones_usuario SET ultima_actividad_en = UTC_TIMESTAMP(6) WHERE token_hash = ? AND revocada_en IS NULL', [hash]);
        return { ...rows[0], roles: await roles(c, rows[0].id) };
      });
    },
    async endSession(hash, user, requestId) {
      return db.transaction(async c => {
        await c.execute('UPDATE sesiones_usuario SET revocada_en = UTC_TIMESTAMP(6) WHERE token_hash = ?', [hash]);
        await audit(c, { actor: user.id, action: 'AUTH_LOGOUT', entityId: user.id, requestId });
      });
    },
    async changePassword(userId, expectedHash, nextHash, requestId) {
      return db.transaction(async c => {
        const [rows] = await c.execute(
          'SELECT password_hash, activo FROM usuarios WHERE id = ? FOR UPDATE', [userId]);
        if (!rows[0]?.activo || rows[0].password_hash !== expectedHash) return false;
        await c.execute('UPDATE usuarios SET password_hash = ?, password_actualizado_en = UTC_TIMESTAMP(6) WHERE id = ?', [nextHash, userId]);
        await c.execute('UPDATE sesiones_usuario SET revocada_en = UTC_TIMESTAMP(6) WHERE usuario_id = ? AND revocada_en IS NULL', [userId]);
        await audit(c, { actor: userId, action: 'AUTH_PASSWORD_CHANGED', entityId: userId, requestId });
        return true;
      });
    },
    async cleanup() {
      return db.withConnection(async c => {
        await c.query('DELETE FROM sesiones_usuario WHERE expira_en < DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 7 DAY)');
        await c.execute('DELETE FROM auth_limites WHERE ventana < ?', [Math.floor(Date.now() / 900000) - 96]);
      });
    },
  };
}
