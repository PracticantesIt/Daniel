import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const require = createRequire(import.meta.url);
const { build } = require('esbuild');
const temp = mkdtempSync(path.join(os.tmpdir(), 'inventario-render-'));
try {
  const result = await build({
    stdin: {
      contents:
        "import './tests/render.test.tsx'; import './tests/snake.test.ts'; import './tests/easter-egg.test.ts'; import './tests/pacman.test.ts'; import './tests/session.test.ts'; import './tests/label-qr.test.tsx'; import './tests/lifecycle-stages.test.ts'; import './tests/custody-confirmation-pdf.test.ts'; import './tests/api-timeout.test.ts'; import './tests/grid-preferences.test.ts';",
      resolveDir: process.cwd(),
      loader: 'tsx',
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    write: false,
    define: { 'import.meta.env.BASE_URL': '"/Daniel/inventarioIt/"' },
  });
  const file = path.join(temp, 'render.test.cjs');
  writeFileSync(file, result.outputFiles[0].contents);
  const run = spawnSync(process.execPath, ['--test', file], { stdio: 'inherit' });
  if (run.status !== 0) process.exitCode = run.status || 1;
} finally {
  rmSync(path.join(temp, 'render.test.cjs'), { force: true });
  rmdirSync(temp);
}
