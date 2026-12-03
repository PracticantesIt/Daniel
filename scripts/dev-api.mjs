import 'dotenv/config';
import { writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { newDatabaseEnv, phpConfig } from './php-config.mjs';

const environment = { ...process.env, NODE_ENV:'development' };
const second = newDatabaseEnv(environment);
writeFileSync('api/private/config.php',phpConfig(environment),{ mode:0o600 });
if (second) writeFileSync('api/private/config-nueva.php',phpConfig(second),{ mode:0o600 });
const child = spawn(process.env.PHP_BINARY || 'php', ['-S', '127.0.0.1:3001', '-t', 'api', 'scripts/dev-router.php'], { stdio: 'inherit' });
child.on('error', () => { console.error('No se encontro PHP. Instala PHP 8.3+ o indica PHP_BINARY en .env.'); process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code || 0; });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
