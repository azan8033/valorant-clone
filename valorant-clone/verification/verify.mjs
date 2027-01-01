// Runs the full acceptance verification (parts A and B) sequentially.
// 1. Start the dev server:  npm start
// 2. Run:                    npm run verify
// Set CHROME_PATH to a Chromium/Chrome executable if the default Playwright cache path does not exist.
import { spawnSync } from 'node:child_process';
import path from 'node:path'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
let code = 0;
for (const script of ['verify-a.mjs', 'verify-b.mjs']) {
  console.log('\n=== ' + script + ' ===');
  const r = spawnSync(process.execPath, [path.join(here, script)], { stdio: 'inherit', cwd: path.dirname(here) });
  if (r.status !== 0) code = r.status || 1;
}
process.exit(code);
