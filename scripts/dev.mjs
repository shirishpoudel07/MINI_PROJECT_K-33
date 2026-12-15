import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const backendDir = path.join(rootDir, 'backend');
const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');

const BACKEND_PORT = Number(process.env.PORT || 5000);

function tryConnect(port, host, timeoutMs = 400) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host });
    const done = (result) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

function canBindPort(port, host = '0.0.0.0') {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('error', () => resolve(false));
    probe.once('listening', () => {
      probe.close(() => resolve(true));
    });
    probe.listen({ port, host, exclusive: true });
  });
}

async function isPortOpen(port) {
  if (await tryConnect(port, '127.0.0.1')) return true;
  if (await tryConnect(port, '::1')) return true;
  if (!(await canBindPort(port, '0.0.0.0'))) return true;
  if (!(await canBindPort(port, '::'))) return true;
  return false;
}

async function waitForBackendReady(port, maxWaitMs = 8000) {
  const started = Date.now();
  while (Date.now() - started < maxWaitMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (res.ok) return true;
    } catch {
      // Backend still booting
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  return await isPortOpen(port);
}

let backendProc = null;
let viteProc = null;

function shutdown(code = 0) {
  if (viteProc && !viteProc.killed) {
    try { viteProc.kill(); } catch {}
  }
  if (backendProc && !backendProc.killed) {
    try { backendProc.kill(); } catch {}
  }
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

async function main() {
  const backendAlreadyRunning = await isPortOpen(BACKEND_PORT);
  if (backendAlreadyRunning) {
    console.log(`[virtuheal-dev] Backend already listening on http://127.0.0.1:${BACKEND_PORT}`);
  } else {
    console.log(`[virtuheal-dev] Starting Express backend on http://127.0.0.1:${BACKEND_PORT}...`);
    backendProc = spawn(process.execPath, ['--watch-path=src', 'src/server.js'], {
      cwd: backendDir,
      stdio: 'inherit',
      env: process.env,
    });
    backendProc.on('exit', (code) => {
      if (code !== null && code !== 0) {
        console.error(`[virtuheal-dev] Backend exited with code ${code}`);
      }
    });
    await waitForBackendReady(BACKEND_PORT, 8000);
  }

  viteProc = spawn(process.execPath, [viteBin, ...process.argv.slice(2)], {
    cwd: rootDir,
    stdio: 'inherit',
    env: process.env,
  });

  viteProc.on('exit', (code) => {
    shutdown(code ?? 0);
  });
}

main().catch((err) => {
  console.error('[virtuheal-dev] Failed to start dev servers:', err);
  shutdown(1);
});
