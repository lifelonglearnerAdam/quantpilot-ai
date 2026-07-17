#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
const serverOut = path.join(dist, 'server');
const clientOut = path.join(dist, 'client');
const command = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const shell = process.platform === 'win32';
const buildEnv = { ...process.env, NODE_ENV: 'production' };

function run(bin, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd: root,
      env: buildEnv,
      shell: options.shell ?? false,
      stdio: 'inherit',
    });

    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (signal) {
        reject(new Error(`${bin} stopped by ${signal}`));
        return;
      }
      if (code !== 0) {
        reject(new Error(`${bin} exited with code ${code}`));
        return;
      }
      resolve();
    });
  });
}

function directorySize(target) {
  if (!fs.existsSync(target)) return 0;
  return fs.readdirSync(target, { withFileTypes: true }).reduce((total, entry) => {
    const entryPath = path.join(target, entry.name);
    return total + (entry.isDirectory() ? directorySize(entryPath) : fs.statSync(entryPath).size);
  }, 0);
}

function formatSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

async function main() {
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const actionPlugins = packageJson.actionPlugins;

  if (actionPlugins && Object.keys(actionPlugins).length > 0) {
    console.log('[build] Initializing action plugins...');
    await run(command, ['-y', '@lark-apaas/fullstack-cli@latest', 'action-plugin', 'init'], { shell });
  } else {
    console.log('[build] No action plugins declared; skipping plugin initialization.');
  }

  console.log('[build] Generating OpenAPI code...');
  await run(process.execPath, ['-e', "console.log('UNSUPPORTED, SKIP')"]);

  console.log('[build] Cleaning dist...');
  fs.rmSync(dist, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });

  console.log('[build] Building server and client...');
  const nestCli = require.resolve('@nestjs/cli/bin/nest.js');
  const viteCli = path.join(path.dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');
  await Promise.all([
    run(process.execPath, [nestCli, 'build']),
    run(process.execPath, [viteCli, 'build', '--config', 'vite.config.ts']),
  ]);

  const packagedClient = path.join(serverOut, 'dist', 'client');
  fs.mkdirSync(packagedClient, { recursive: true });
  for (const name of fs.readdirSync(clientOut)) {
    if (name.endsWith('.html')) {
      fs.copyFileSync(path.join(clientOut, name), path.join(packagedClient, name));
    }
  }
  fs.copyFileSync(path.join(root, 'scripts', 'run.sh'), path.join(serverOut, 'run.sh'));
  fs.rmSync(path.join(dist, 'scripts'), { recursive: true, force: true });
  fs.rmSync(path.join(dist, 'tsconfig.node.tsbuildinfo'), { force: true });

  console.log('[build] Pruning server dependencies...');
  await run(process.execPath, [path.join(root, 'scripts', 'prune-smart.js')]);

  console.log(`[build] Complete: ${formatSize(directorySize(serverOut))}`);
}

main().catch((error) => {
  console.error(`[build] Failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
