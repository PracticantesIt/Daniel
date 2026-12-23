import 'dotenv/config';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const php = process.env.PHP_BINARY || 'php';
function run(executable, args, quiet = false) {
  const result = spawnSync(executable, args, { encoding: 'utf8', stdio: quiet ? 'pipe' : 'inherit' });
  if (result.error || result.status !== 0) {
    if (quiet) console.error(result.stderr || result.stdout || result.error?.message);
    process.exit(result.status || 1);
  }
}
run(process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit']);
const files = ['api', 'scripts', 'tests'].flatMap((root) =>
  readdirSync(root, { recursive: true })
    .filter((file) => file.endsWith('.php') && file !== path.join('private', 'config.php'))
    .map((file) => path.join(root, file)),
);
for (const file of files) run(php, ['-l', file], true);
console.log(`Sintaxis PHP correcta: ${files.length} archivos.`);
run(process.execPath, ['--test', 'tests/deployment.test.mjs']);
run(process.execPath, ['--experimental-strip-types', '--test', 'tests/export.test.mjs']);
run(process.execPath, ['scripts/test-render.mjs']);
run(php, ['tests/auth.php']);
run(php, ['tests/admins.php']);
run(php, ['tests/catalogs.php']);
run(php, ['tests/inventory.php']);
run(php, ['tests/custody.php']);
run(php, ['tests/database.php']);
run(php, ['tests/inventory-database.php']);
run(php, ['tests/custody-database.php']);
run(php, ['tests/assets-database.php']);
run(php, ['tests/backup-database.php']);
