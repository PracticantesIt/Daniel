import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, cpSync, mkdirSync, existsSync, readFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { phpConfig } from '../scripts/php-config.mjs';
import { deployRoot, legacyFiles, removeLegacyFiles } from '../scripts/legacy-files.mjs';
import { ftpOptions, transientFtpError, withFtpRetries } from '../scripts/ftp-connection.mjs';
import { enterDeployDirectory } from '../scripts/deploy-directory.mjs';

const fixture = { DB_HOST: 'localhost', DB_USER: 'fixture', DB_PASS: "Ficticia'\\\n<?php echo 123; ?>", DB_NAME: 'inventario_test' };
test('FTPS conserva la IP autorizada y verifica la identidad TLS de Hostinger', () => {
  const env = { FTP_SERVER: '192.0.2.7', FTP_USERNAME: 'fixture', FTP_PASSWORD: 'ficticia' };
  const options = ftpOptions(env);
  assert.equal(options.host, env.FTP_SERVER);
  assert.equal(options.secure, true);
  assert.deepEqual(options.secureOptions, { servername: 'srv1290.hstgr.io', rejectUnauthorized: true });
  assert.deepEqual(ftpOptions(Object.fromEntries(Object.entries(env).map(([key, value]) => [key, '\r\n ' + value + '\r\n']))), options);
  assert.equal(ftpOptions({ ...env, FTP_SERVER: 'ftp.example' }).secureOptions.servername, 'ftp.example');
  assert.throws(() => ftpOptions({ ...env, FTP_SERVER: 'ftp.example\nserver=otro' }), /FTP_SERVER/);
  assert.throws(() => ftpOptions({ ...env, FTP_PASSWORD: '' }), /FTP_PASSWORD/);
});
test('los reintentos FTPS repiten solo fallos de red y respetan el limite', async () => {
  const quiet = { log() {}, wait: async () => {} };
  assert.equal(transientFtpError(new Error('Timeout (control socket)')), true);
  assert.equal(transientFtpError(Object.assign(new Error('x'), { code: 'ECONNRESET' })), true);
  assert.equal(transientFtpError(Object.assign(new Error('Login incorrecto'), { code: 530 })), false);
  assert.equal(transientFtpError(Object.assign(new Error('Servicio no disponible'), { code: 421 })), true);
  assert.equal(transientFtpError(new Error('Verificacion de subida fallida.')), false);
  let calls = 0;
  assert.equal(await withFtpRetries(async () => { if (++calls < 3) throw new Error('Timeout (control socket)'); return 'ok'; }, quiet), 'ok');
  assert.equal(calls, 3);
  calls = 0;
  await assert.rejects(withFtpRetries(async () => { calls++; throw new Error('Timeout (control socket)'); }, quiet), /Timeout/);
  assert.equal(calls, 3);
  calls = 0;
  await assert.rejects(withFtpRetries(async () => { calls++; throw Object.assign(new Error('Login incorrecto'), { code: 530 }); }, quiet), /Login/);
  assert.equal(calls, 1);
  const pauses = []; calls = 0;
  await withFtpRetries(async () => { if (++calls < 3) throw new Error('Timeout (data socket)'); }, { log() {}, wait: async ms => { pauses.push(ms); } });
  assert.deepEqual(pauses, [15000, 30000]);
});
test('la configuracion PHP conserva caracteres especiales sin ejecutar codigo ni divulgar claves', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'inventory-config-test-'));
  try {
    const config = path.join(directory, 'config.php');
    writeFileSync(config, phpConfig(fixture));
    writeFileSync(path.join(directory, 'check.php'), `<?php define('INVENTARIO_BOOTSTRAPPED', true); $c = require __DIR__.'/config.php'; if ($c['db']['password'] !== base64_decode('${Buffer.from(fixture.DB_PASS).toString('base64')}') || strlen($c['session_secret']) < 48 || $c['origin'] !== null) { exit(1); } echo 'OK';`);
    const result = spawnSync(process.env.PHP_BINARY || 'php', [path.join(directory, 'check.php')], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr); assert.equal(result.stdout, 'OK');
    const direct = spawnSync(process.env.PHP_BINARY || 'php', [config], { encoding: 'utf8' });
    assert.equal(direct.status, 0); assert.equal(direct.stdout, '');
  } finally {
    assert.equal(path.dirname(path.resolve(directory)), path.resolve(tmpdir()));
    assert(path.basename(directory).startsWith('inventory-config-test-'));
    rmSync(directory, { recursive: true, force: true });
  }
});
test('faltan secretos o hay parametros invalidos: aborta antes del despliegue', () => {
  for (const key of ['DB_HOST', 'DB_USER', 'DB_PASS', 'DB_NAME']) assert.throws(() => phpConfig({ ...fixture, [key]: '' }), new RegExp(key));
  assert.throws(() => phpConfig({ ...fixture, APP_BASE_PATH: '/../' }), /APP_BASE_PATH/);
  assert.throws(() => phpConfig({ ...fixture, DB_HOST: 'localhost;dbname=other' }), /DB_HOST/);
  assert.throws(() => phpConfig({ ...fixture, APP_ORIGIN: 'http://example.com' }), /APP_ORIGIN/);
});

test('publicacion sin secretos requiere opcion explicita y conserva la configuracion existente', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'inventory-publish-test-'));
  try {
    const privatePath = path.join(directory, 'dist/api/private');
    mkdirSync(privatePath, { recursive: true });
    writeFileSync(path.join(privatePath, '.htaccess'), 'Require all denied');
    const output = path.join(directory, 'output.txt');
    const env = { ...process.env, DB_HOST: '', DB_USER: '', DB_PASS: '', DB_NAME: '', GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: path.join(directory, 'summary.md') };
    const script = path.resolve('scripts/deploy-config.mjs');
    const strict = spawnSync(process.execPath, [script], { cwd: directory, env, encoding: 'utf8' });
    assert.notEqual(strict.status, 0);
    const allowed = spawnSync(process.execPath, [script, '--allow-unconfigured'], { cwd: directory, env, encoding: 'utf8' });
    assert.equal(allowed.status, 0, allowed.stderr);
    assert(!existsSync(path.join(privatePath, 'config.php')));
    assert.match(readFileSync(output, 'utf8'), /database_configured=false/);
    writeFileSync(path.join(privatePath, 'config.php'), 'configuracion anterior');
    const preserve = spawnSync(process.execPath, [script, '--allow-unconfigured'], { cwd: directory, env, encoding: 'utf8' });
    assert.equal(preserve.status, 0);
    assert.equal(readFileSync(path.join(privatePath, 'config.php'), 'utf8'), 'configuracion anterior');
  } finally {
    assert.equal(path.dirname(path.resolve(directory)), path.resolve(tmpdir()));
    assert(path.basename(directory).startsWith('inventory-publish-test-'));
    rmSync(directory, { recursive: true, force: true });
  }
});

test('la contraseña inicial inválida se distingue de un fallo de PHP', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'inventory-config-test-'));
  try {
    const privatePath = path.join(directory, 'dist/api/private');
    mkdirSync(privatePath, { recursive: true });
    writeFileSync(path.join(privatePath, '.htaccess'), 'Require all denied');
    const env = { ...process.env, ...fixture, NEW_DB_HOST: 'localhost', NEW_DB_USER: 'otra_cuenta',
      NEW_DB_PASS: 'contraseña de prueba', NEW_DB_NAME: 'otra_base', NEW_ADMIN_PASSWORD: 'corta' };
    const script = path.resolve('scripts/deploy-config.mjs');
    const config = path.join(privatePath, 'config-nueva.php');
    const invalid = spawnSync(process.execPath, [script], { cwd: directory, env, encoding: 'utf8' });
    assert.equal(invalid.status, 1);
    assert.match(invalid.stderr, /NEW_ADMIN_PASSWORD debe contener entre 8 y 128/);
    assert(!existsSync(config));
    const valid = spawnSync(process.execPath, [script], {
      cwd: directory, env: { ...env, NEW_ADMIN_PASSWORD: 'contraseña de prueba' }, encoding: 'utf8',
    });
    assert.equal(valid.status, 0, valid.stderr);
    assert(existsSync(config));
  } finally {
    assert.equal(path.dirname(path.resolve(directory)), path.resolve(tmpdir()));
    assert(path.basename(directory).startsWith('inventory-config-test-'));
    rmSync(directory, { recursive: true, force: true });
  }
});

function ftpFixture() {
  const file = name => ({ name, isFile: true, isSymbolicLink: false });
  const entries = { '.': [{ name: 'db', isDirectory: true }, { name: 'lib', isDirectory: true }, file('README.md'), file('index.html')],
    db: ['autenticacion.php', 'db_daniel.php', 'insertarUsuario.php', 'loginUsuario.php', 'otro.txt'].map(file),
    lib: ['VistaUsuario.php', 'loginUsuario.php'].map(file) };
  return { entries, removed: [], async pwd() { return deployRoot; }, async size() { return 10; },
    async list(directory = '.') { return entries[directory]; }, async remove(file) { this.removed.push(file); } };
}
test('el destino admite el alias public_html de Hostinger y rechaza desviar la subcarpeta', async () => {
  const canonical = '/domains/fixture.example/public_html';
  const client = ftpFixture();
  let directory;
  client.cd = async target => { directory = target.replace(/^\/public_html/, canonical); };
  client.ensureDir = client.cd;
  client.pwd = async () => directory;
  const root = await enterDeployDirectory(client, true);
  assert.equal(root, canonical + '/Daniel/inventarioIt');
  await removeLegacyFiles(client, { 'index.html': 10 }, () => {}, root);
  assert.deepEqual(client.removed, legacyFiles.map(file => root + '/' + file));
  client.ensureDir = async () => { directory = canonical + '/otro'; };
  await assert.rejects(enterDeployDirectory(client, true), /carpeta autorizada/);
});
test('limpieza elimina solo archivos antiguos y verifica destino y publicacion antes de actuar', async () => {
  const client = ftpFixture();
  await removeLegacyFiles(client, { 'index.html': 10, 'api/index.php': 10 }, () => {});
  assert.deepEqual(client.removed, legacyFiles.map(file => deployRoot + '/' + file));
  const wrong = ftpFixture(); wrong.pwd = async () => '/public_html';
  await assert.rejects(removeLegacyFiles(wrong, {}, () => {}), /destino autorizado/);
  assert.equal(wrong.removed.length, 0);
  const incomplete = ftpFixture();
  await assert.rejects(removeLegacyFiles(incomplete, { 'index.html': 99 }, () => {}), /publicacion nueva/);
  assert.equal(incomplete.removed.length, 0);
  const symlink = ftpFixture(); symlink.entries['.'][1].isSymbolicLink = true;
  await assert.rejects(removeLegacyFiles(symlink, { 'index.html': 10 }, () => {}), /directorio normal/);
  assert.equal(symlink.removed.length, 0);
});

test('el controlador PHP responde por HTTP en la subcarpeta y protege errores y rutas privadas', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'inventory-http-test-'));
  const portReservation = createServer();
  await new Promise(resolve => portReservation.listen(0, '127.0.0.1', resolve));
  const port = portReservation.address().port;
  await new Promise(resolve => portReservation.close(resolve));
  const site = `http://127.0.0.1:${port}`;
  cpSync('api', path.join(directory, 'api'), { recursive: true, filter: file => path.basename(file) !== 'config.php' });
  mkdirSync(path.join(directory, 'scripts'));
  cpSync('scripts/dev-router.php', path.join(directory, 'scripts/dev-router.php'));
  writeFileSync(path.join(directory, 'api/private/config.php'), phpConfig({ ...fixture, DB_HOST: '127.0.0.1', DB_PORT: '65534', NODE_ENV: 'development', APP_ORIGIN: site }));
  const child = spawn(process.env.PHP_BINARY || 'php', ['-S', `127.0.0.1:${port}`, '-t', 'api', 'scripts/dev-router.php'], { cwd: directory, stdio: 'ignore' });
  let spawnError;
  child.on('error', error => { spawnError = error; });
  const exited = new Promise(resolve => child.once('exit', resolve));
  try {
    let response;
    for (let attempt = 0; attempt < 50; attempt++) {
      if (spawnError) throw spawnError;
      try { response = await fetch(site + '/Daniel/inventarioIt/api/auth/me', { signal: AbortSignal.timeout(1000) }); break; }
      catch { await delay(100); }
    }
    assert(response, 'PHP no inicio');
    assert.equal(response.status, 401);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.match(response.headers.get('content-type'), /application\/json/);
    await response.json();
    const denied = await fetch(site + '/Daniel/inventarioIt/api/auth/login', { method: 'POST', headers: { Origin: 'https://otro.example', 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(denied.status, 403); await denied.json();
    const unavailable = await fetch(site + '/Daniel/inventarioIt/api/health');
    assert.equal(unavailable.status, 503);
    const error = await unavailable.text();
    assert(!error.includes(fixture.DB_PASS) && !error.includes('SQLSTATE'));
    const privateFile = await fetch(site + '/Daniel/inventarioIt/api/private/config.php');
    assert.equal(privateFile.status, 404);
    assert(!(await privateFile.text()).includes('base64_decode'));
    unlinkSync(path.join(directory, 'api/private/config.php'));
    const missingConfig = await fetch(site + '/Daniel/inventarioIt/api/auth/login', { method: 'POST', headers: { Origin: site, 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'test-admin', password: 'incorrecta' }) });
    assert.equal(missingConfig.status, 503);
    assert(!JSON.stringify(await missingConfig.json()).includes('config.php'));
  } finally {
    child.kill();
    if (!spawnError) await exited;
    assert.equal(path.dirname(path.resolve(directory)), path.resolve(tmpdir()));
    assert(path.basename(directory).startsWith('inventory-http-test-'));
    rmSync(directory, { recursive: true, force: true });
  }
});
