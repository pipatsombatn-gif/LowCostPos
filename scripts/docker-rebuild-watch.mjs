/**
 * รัน `npm run docker:rebuild` หลังมีการแก้ไฟล์ (debounce — รอเงียบก่อนแล้วค่อยบิลด์)
 * ใช้: npm run docker:auto หรือ npm run docker:watch
 * ปรับเวลารอ: set DOCKER_REBUILD_DEBOUNCE_MS=10000 (มิลลิวินาที)
 */
import chokidar from 'chokidar';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEBOUNCE_MS = Number(process.env.DOCKER_REBUILD_DEBOUNCE_MS) || 20000;

const paths = [
  path.join(root, 'src'),
  path.join(root, 'server', 'src'),
  path.join(root, 'index.html'),
  path.join(root, 'vite.config.ts'),
  path.join(root, 'package.json'),
  path.join(root, 'package-lock.json'),
  path.join(root, 'server', 'package.json'),
  path.join(root, 'server', 'package-lock.json'),
  path.join(root, 'Dockerfile'),
  path.join(root, 'nginx.conf'),
  path.join(root, 'server', 'Dockerfile'),
];

let timer = null;
let building = false;

function runRebuild() {
  if (building) return;
  building = true;
  console.log('\n[docker:watch] running npm run docker:rebuild …\n');
  const child = spawn('npm', ['run', 'docker:rebuild'], {
    cwd: root,
    stdio: 'inherit',
    shell: true,
  });
  child.on('close', (code) => {
    building = false;
    console.log(`\n[docker:watch] docker:rebuild finished (exit ${code})\n`);
  });
  child.on('error', (err) => {
    building = false;
    console.error('[docker:watch]', err);
  });
}

function schedule() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    runRebuild();
  }, DEBOUNCE_MS);
}

const watcher = chokidar.watch(paths, {
  ignoreInitial: true,
  ignored: ['**/node_modules/**', '**/dist/**', '**/.git/**'],
  persistent: true,
});

watcher.on('all', (event, filePath) => {
  if (!['add', 'change', 'unlink'].includes(event)) return;
  const rel = path.relative(root, filePath);
  console.log(`[docker:watch] ${event}: ${rel} → rebuild in ${DEBOUNCE_MS / 1000}s if no more changes`);
  schedule();
});

console.log(
  `[docker:watch] watching ${paths.length} path(s); debounce ${DEBOUNCE_MS}ms — Ctrl+C to stop`
);
