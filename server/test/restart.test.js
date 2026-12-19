// Persistence test: runs the real server as a child process, creates a project
// [network: ~4 GitHub requests] and uploads a document, stops the server, starts
// it again on the same data directory and checks the data is still there.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { api, filesForm, PUBLIC_REPO_URL } from './helpers.js';

const serverEntry = fileURLToPath(new URL('../src/server.js', import.meta.url));
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'testpilot-restart-'));

const freePort = () =>
  new Promise((resolve) => {
    const srv = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });

async function startServer(port) {
  const child = spawn(process.execPath, [serverEntry], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir },
    stdio: 'ignore',
  });
  const baseUrl = `http://127.0.0.1:${port}/api`;
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${baseUrl}/health`)).ok) return { child, baseUrl };
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  child.kill();
  throw new Error('server did not start');
}

const stopServer = (child) =>
  new Promise((resolve) => {
    child.once('exit', resolve);
    child.kill();
  });

after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

test('projects and documents persist across a backend restart', async () => {
  const port = await freePort();

  const first = await startServer(port);
  let projectId;
  try {
    const created = await api(first.baseUrl, 'POST', '/projects', {
      json: { name: 'Persistence check', githubUrl: PUBLIC_REPO_URL, applicationUrl: 'https://example.com' },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    projectId = created.body.data.id;
    const uploaded = await api(first.baseUrl, 'POST', `/projects/${projectId}/documents`, {
      form: filesForm([{ name: 'readme.md', content: '# Persist me' }]),
    });
    assert.equal(uploaded.status, 201);
  } finally {
    await stopServer(first.child);
  }

  const second = await startServer(port);
  try {
    const project = await api(second.baseUrl, 'GET', `/projects/${projectId}`);
    assert.equal(project.status, 200);
    assert.equal(project.body.data.name, 'Persistence check');
    assert.equal(project.body.data.documentationCount, 1);
    const docs = await api(second.baseUrl, 'GET', `/projects/${projectId}/documents`);
    assert.equal(docs.body.data[0].originalFilename, 'readme.md');
    const store = process.env.DATABASE_DRIVER === 'pglite' ? 'pgdata' : 'testpilot.db';
    assert.ok(fs.existsSync(path.join(dataDir, store)));
  } finally {
    await stopServer(second.child);
  }
});
