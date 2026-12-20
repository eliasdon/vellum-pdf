import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';

function waitForHttp(url, timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(url, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) {
          resolve();
          return;
        }
        retry();
      });
      req.on('error', retry);
    };
    const retry = () => {
      if (Date.now() - start > timeoutMs) {
        reject(new Error(`Timed out waiting for ${url}`));
        return;
      }
      setTimeout(attempt, 250);
    };
    attempt();
  });
}

function runSync(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: desktopDir, stdio: 'inherit', shell: isWin });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} ${args.join(' ')} exited with ${code}`));
    });
  });
}

async function main() {
  await runSync('node', ['scripts/build-electron.mjs']);

  const vite = spawn(isWin ? 'npx.cmd' : 'npx', ['vite', '--host', '127.0.0.1', '--port', '5173'], {
    cwd: desktopDir,
    stdio: 'inherit',
    shell: isWin,
  });

  await waitForHttp('http://127.0.0.1:5173');
  console.log('\n  Launching Vellum PDF Desktop App (Electron)...');
  console.log('  Note: http://127.0.0.1:5173 is only Vite\'s internal UI bundler — use the Vellum PDF desktop window.\n');

  const electron = spawn(isWin ? 'npx.cmd' : 'npx', ['electron', '.'], {
    cwd: desktopDir,
    stdio: 'inherit',
    shell: isWin,
    env: {
      ...process.env,
      VITE_DEV_SERVER_URL: 'http://127.0.0.1:5173',
    },
  });

  const cleanup = () => {
    try {
      vite.kill();
    } catch {}
    try {
      electron.kill();
    } catch {}
  };

  electron.on('exit', (code) => {
    cleanup();
    process.exit(code ?? 0);
  });

  process.on('SIGINT', () => {
    cleanup();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
