#!/usr/bin/env node

const { spawn } = require('node:child_process');
const path = require('node:path');
const dotenv = require('dotenv');

const root = path.resolve(__dirname, '..');
process.chdir(root);

process.env.MIAODA_APP_TYPE ||= '3';
process.env.MIAODA_LOCAL_DEV = '1';

dotenv.config({ path: path.join(root, '.env.local') });
dotenv.config({ path: path.join(root, '.env') });

if (process.env.SUDA_WEBUSER) {
  try {
    JSON.parse(process.env.SUDA_WEBUSER);
  } catch {
    const unescaped = process.env.SUDA_WEBUSER.replace(/\\"/g, '"');
    JSON.parse(unescaped);
    process.env.SUDA_WEBUSER = unescaped;
  }
}

const command = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const shell = process.platform === 'win32';
const children = [];
let stopping = false;

function stop(exitCode = 0) {
  if (stopping) return;
  stopping = true;

  for (const child of children) {
    if (!child.killed) child.kill();
  }

  setTimeout(() => process.exit(exitCode), 100).unref();
}

function start(name, args, nodeEnv) {
  const child = spawn(command, args, {
    cwd: root,
    env: { ...process.env, NODE_ENV: nodeEnv },
    shell,
    stdio: 'inherit',
  });

  children.push(child);

  child.on('error', (error) => {
    console.error(`[${name}] failed to start: ${error.message}`);
    stop(1);
  });

  child.on('exit', (code, signal) => {
    if (stopping) return;
    if (signal) {
      console.error(`[${name}] stopped by ${signal}`);
      stop(1);
      return;
    }

    stop(code ?? 0);
  });
}

start('server', ['nest', 'start', '--watch'], 'development');
start('client', ['vite', '--config', 'vite.config.ts'], 'development');

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
