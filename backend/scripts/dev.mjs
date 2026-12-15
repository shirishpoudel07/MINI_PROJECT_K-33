import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendDir = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 5000);

function tryConnect(port, host, timeoutMs = 400) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host });
    const done = (ok) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

async function isVirtuHealHealthy(port) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 800);
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return false;
    const data = await res.json().catch(() => null);
    return data?.status === 'ok';
  } catch {
    return false;
  }
}

async function main() {
  const portBusy =
    (await tryConnect(PORT, '127.0.0.1')) || (await tryConnect(PORT, '::1'));

  if (portBusy) {
    const healthy = await isVirtuHealHealthy(PORT);
    if (healthy) {
      console.log(
        `✅ VirtuHeal API Server is already active & healthy on http://127.0.0.1:${PORT} (root "npm run dev" manages both frontend & backend).`
      );
      process.exit(0);
    }
  }

  const child = spawn(process.execPath, ['--watch', 'src/server.js'], {
    cwd: backendDir,
    stdio: 'inherit',
    env: process.env,
  });

  const forwardSignal = (sig) => {
    if (!child.killed) {
      try {
        child.kill(sig);
      } catch {
        // Ignore signal forwarding error
      }
    }
  };
  process.on('SIGINT', () => forwardSignal('SIGINT'));
  process.on('SIGTERM', () => forwardSignal('SIGTERM'));

  child.on('exit', (code) => {
    process.exit(code ?? 0);
  });
}

main();
