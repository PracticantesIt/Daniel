import { input, password } from '@inquirer/prompts';
import { readConfig } from '../server/config.js';
import { createDatabase } from '../server/database.js';
import { hashPassword, validPassword } from '../server/security.js';
import { z } from 'zod';

let db;
try {
  if (!process.stdin.isTTY) throw new Error('Ejecuta este comando en una terminal interactiva de VS Code.');
  const config = readConfig();
  const username = (await input({
    message: 'Nombre del administrador:',
    validate: value => /^[A-Za-z0-9._-]{1,64}$/.test(value.trim()) || 'Usa 1–64 letras, numeros, puntos, guiones o guion bajo.',
  })).trim().toLowerCase();
  const email = (await input({
    message: 'Correo (opcional):',
    validate: value => !value.trim() || z.email().max(254).safeParse(value.trim()).success || 'Correo invalido.',
  })).trim() || null;
  const secret = await password({ message: 'Contraseña (15–128 caracteres):', mask: '*',
    validate: value => validPassword(value) || 'Usa entre 15 y 128 caracteres, como una frase larga.' });
  const confirmation = await password({ message: 'Confirma la contraseña:', mask: '*' });
  if (secret !== confirmation) throw new Error('Las contraseñas no coinciden.');
  const hash = await hashPassword(secret);
  db = createDatabase(config.db);
  await db.transaction(async c => {
    const [role] = await c.execute("SELECT id FROM roles WHERE codigo = 'ADMIN'");
    if (!role.length) throw new Error('Falta el rol ADMIN. Revisa la migracion 001.');
    const [result] = await c.execute('INSERT INTO usuarios (nombre_usuario, correo, password_hash) VALUES (?, ?, ?)', [username, email, hash]);
    await c.execute('INSERT INTO usuario_roles (usuario_id, rol_id) VALUES (?, ?)', [result.insertId, role[0].id]);
    await c.execute(
      'INSERT INTO auditoria_eventos (accion, entidad, entidad_id, despues, motivo) VALUES (?, ?, ?, ?, ?)',
      ['AUTH_ADMIN_CREATED', 'usuarios', String(result.insertId), JSON.stringify({ nombre_usuario: username, rol: 'ADMIN' }), 'Creacion mediante comando administrativo local']);
  });
  console.log('Administrador creado. Puedes iniciar sesion con el usuario ' + username + '.');
} catch (error) {
  if (error.name === 'ExitPromptError') console.error('Operacion cancelada.');
  else if (error.code === 'ER_DUP_ENTRY') console.error('Ese usuario o correo ya existe. No se ha sobrescrito ninguna cuenta.');
  else console.error('No se pudo crear el administrador:', error.code || error.message);
  process.exitCode = 1;
} finally { if (db) await db.close(); }
