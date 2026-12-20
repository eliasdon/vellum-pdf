import { ChildProcess, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { app } from 'electron';

export interface EngineConnectionInfo {
  baseUrl: string;
  token: string;
  port: number;
  status: 'ready' | 'starting' | 'error';
  error?: string;
}

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        const port = addr.port;
        server.close(() => resolve(port));
      } else {
        server.close(() => reject(new Error('Could not acquire ephemeral port')));
      }
    });
  });
}

function checkHealth(baseUrl: string): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(`${baseUrl}/health`, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1200, () => {
      req.destroy();
      resolve(false);
    });
  });
}

export class EngineManager {
  private proc: ChildProcess | null = null;
  private info: EngineConnectionInfo = {
    baseUrl: '',
    token: '',
    port: 0,
    status: 'starting',
  };
  private recentLogs: string[] = [];

  getInfo(): EngineConnectionInfo {
    return { ...this.info };
  }

  getLogs(): string[] {
    return [...this.recentLogs];
  }

  private resolveEngineCommand(): { command: string; args: string[]; cwd: string } {
    // 1. Packaged Windows PyInstaller binary inside extraResources/engine
    if (app.isPackaged) {
      const exePath = path.join(process.resourcesPath, 'engine', 'vellum-engine.exe');
      if (fs.existsSync(exePath)) {
        return { command: exePath, args: [], cwd: path.dirname(exePath) };
      }
    }

    // 2. Development workspace Python virtualenv (../../engine/.venv/Scripts/python.exe)
    const repoRoot = path.resolve(app.getAppPath(), '..', '..');
    const engineDir = path.join(repoRoot, 'engine');
    const venvPython = path.join(engineDir, '.venv', 'Scripts', 'python.exe');
    if (fs.existsSync(venvPython)) {
      return {
        command: venvPython,
        args: ['-m', 'vellum_engine.main'],
        cwd: engineDir,
      };
    }

    // 3. Fallback to system Python
    return {
      command: process.platform === 'win32' ? 'python' : 'python3',
      args: ['-m', 'vellum_engine.main'],
      cwd: fs.existsSync(engineDir) ? engineDir : process.cwd(),
    };
  }

  async start(): Promise<EngineConnectionInfo> {
    // Allow external pre-started engine during automated tests/debugging
    if (process.env.VELLUM_EXTERNAL_ENGINE_URL) {
      const baseUrl = process.env.VELLUM_EXTERNAL_ENGINE_URL.replace(/\/$/, '');
      const token = process.env.VELLUM_EXTERNAL_ENGINE_TOKEN || '';
      const parsed = new URL(baseUrl);
      this.info = {
        baseUrl,
        token,
        port: Number(parsed.port) || 18421,
        status: 'ready',
      };
      return this.getInfo();
    }

    const port = await findFreePort();
    const token = crypto.randomBytes(24).toString('hex');
    const baseUrl = `http://127.0.0.1:${port}`;
    this.info = { baseUrl, token, port, status: 'starting' };

    const { command, args, cwd } = this.resolveEngineCommand();
    const fullArgs = [...args, '--host', '127.0.0.1', '--port', String(port), '--token', token];

    this.proc = spawn(command, fullArgs, {
      cwd,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        PYTHONUNBUFFERED: '1',
        VELLUM_ENGINE_HOST: '127.0.0.1',
        VELLUM_ENGINE_PORT: String(port),
        VELLUM_ENGINE_TOKEN: token,
      },
    });

    const recordLog = (chunk: Buffer) => {
      const line = chunk.toString('utf8').trim();
      if (!line) return;
      this.recentLogs.push(line);
      if (this.recentLogs.length > 80) this.recentLogs.shift();
    };
    this.proc.stdout?.on('data', recordLog);
    this.proc.stderr?.on('data', recordLog);

    this.proc.on('exit', (code) => {
      if (this.info.status === 'ready') {
        this.info.status = 'error';
        this.info.error = `Engine exited unexpectedly (code ${code ?? 'unknown'}).`;
      }
      this.proc = null;
    });

    // Wait up to 20s for FastAPI + PyMuPDF to come online
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      if (await checkHealth(baseUrl)) {
        this.info.status = 'ready';
        return this.getInfo();
      }
      if (!this.proc) {
        break;
      }
      await new Promise((r) => setTimeout(r, 150));
    }

    this.info.status = 'error';
    this.info.error = `Vellum PDF Engine failed to start. Logs: ${this.recentLogs.slice(-5).join(' | ')}`;
    return this.getInfo();
  }

  stop(): void {
    if (!this.proc) return;
    const pid = this.proc.pid;
    try {
      if (process.platform === 'win32' && pid) {
        spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
      } else {
        this.proc.kill('SIGTERM');
      }
    } catch {
      // Ignore shutdown race
    }
    this.proc = null;
  }
}
