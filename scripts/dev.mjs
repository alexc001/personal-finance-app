// Development mode: API server with auto-reload on :5178 + Vite dev server with hot reload on :5173.
import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const run = (name, args, env = {}) => {
  const p = spawn(isWin ? 'npm.cmd' : 'npm', args, { stdio: 'inherit', shell: isWin, env: { ...process.env, ...env } });
  p.on('exit', (code) => {
    console.log(`[${name}] exited (${code})`);
    process.exit(code ?? 0);
  });
  return p;
};
const procs = [
  run('server', ['run', 'dev', '-w', '@pfa/server'], { NODE_ENV: 'development' }),
  run('web', ['run', 'dev', '-w', '@pfa/web']),
];
const stop = () => procs.forEach((p) => p.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
console.log('\n  Dev mode: open http://localhost:5173 (API on http://127.0.0.1:5178)\n');
