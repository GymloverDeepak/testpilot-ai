// Integration tests for the HTTP API, run against a temporary database.
// Tests marked [network] call the real GitHub API (about 6 requests).
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { useTempDataDir, startApp, api, filesForm, makePdf, PUBLIC_REPO_URL } from './helpers.js';

const dataDir = useTempDataDir('api');
const { default: app } = await import('../src/app.js');
const { initDatabase, closeDatabase, getDb, storesFilesOnDisk } = await import('../src/db/database.js');
const { insertProject } = await import('../src/db/projectRepository.js');

let baseUrl;
let close;

before(async () => {
  await initDatabase();
  ({ baseUrl, close } = await startApp(app));
});

after(async () => {
  await close();
  await closeDatabase();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

/** Inserts a project directly (no GitHub call) for document tests. */
function seedProject(name) {
  return insertProject(
    {
      name,
      githubUrl: `https://github.com/test-owner/${name}`,
      owner: 'test-owner',
      repositoryName: name,
      applicationUrl: 'https://example.com/',
      description: null,
      defaultBranch: 'main',
      repositoryVisibility: 'public',
      repositoryStatus: 'connected',
    },
    { status: 'completed', rootEntries: [], sourceFiles: [] }
  );
}

const assertNoLeaks = (body) => {
  const text = JSON.stringify(body);
  assert.ok(!('stack' in body), 'no stack trace');
  assert.ok(!text.includes(dataDir) && !/[A-Za-z]:\\\\|\/tmp\//.test(text), 'no filesystem paths');
};

describe('health and basics', () => {
  test('GET /api/health still works', async () => {
    const res = await api(baseUrl, 'GET', '/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.message, 'TestPilot AI backend is running');
    assert.equal(res.body.data.database, 'ok');
    assert.equal(res.body.data.schemaVersion, storesFilesOnDisk() ? 5 : 6);
    assert.ok(!/postgres(ql)?:|testpilot[.]db/.test(JSON.stringify(res.body)), 'no connection details');
  });

  test('GET /api/projects returns an empty list on a new database', async () => {
    const res = await api(baseUrl, 'GET', '/projects');
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.deepEqual(res.body.data, []);
  });

  test('CORS still allows only the configured client origin', async () => {
    const response = await fetch(`${baseUrl}/health`, { headers: { Origin: 'http://localhost:5173' } });
    assert.equal(response.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  });

  test('unknown routes return 404 JSON', async () => {
    const res = await api(baseUrl, 'GET', '/nope');
    assert.equal(res.status, 404);
    assert.equal(res.body.success, false);
  });
});

describe('project validation', () => {
  test('rejects a missing body', async () => {
    const res = await api(baseUrl, 'POST', '/projects');
    assert.equal(res.status, 400);
    assert.equal(res.body.success, false);
  });

  test('rejects malformed JSON', async () => {
    const response = await fetch(`${baseUrl}/projects`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
    assert.equal(response.status, 400);
  });

  test('reports every invalid field at once', async () => {
    const res = await api(baseUrl, 'POST', '/projects', {
      json: { name: 'ab', githubUrl: 'https://gitlab.com/a/b', applicationUrl: 'not a url', description: 'x'.repeat(501) },
    });
    assert.equal(res.status, 400);
    assert.deepEqual(res.body.errors.map((e) => e.field).sort(), ['applicationUrl', 'description', 'githubUrl', 'name']);
    assertNoLeaks(res.body);
  });

  test('rejects missing required fields', async () => {
    const res = await api(baseUrl, 'POST', '/projects', { json: {} });
    assert.equal(res.status, 400);
    assert.deepEqual(res.body.errors.map((e) => e.field).sort(), ['applicationUrl', 'githubUrl', 'name']);
  });

  test('rejects unsafe application URLs (SSRF): schemes, localhost, private and metadata IPs', async () => {
    for (const applicationUrl of [
      'javascript:alert(1)', 'file:///etc/passwd', 'ftp://example.com', 'http://localhost:3000', 'http://127.0.0.1:8080',
      'http://[::1]/', 'http://169.254.169.254/latest/meta-data/', 'http://10.1.2.3/', 'http://192.168.1.10',
      'http://2130706433/', 'http://user:pass@example.com', 'http://metadata.google.internal/',
    ]) {
      const res = await api(baseUrl, 'POST', '/projects', {
        json: { name: 'Valid name', githubUrl: PUBLIC_REPO_URL, applicationUrl },
      });
      assert.equal(res.status, 400, applicationUrl);
      assert.equal(res.body.errors[0].field, 'applicationUrl', applicationUrl);
    }
  });

  test('rejects application hostnames that do not resolve (checked via DNS, never fetched)', async () => {
    const res = await api(baseUrl, 'POST', '/projects', {
      json: { name: 'Valid name', githubUrl: PUBLIC_REPO_URL, applicationUrl: 'https://does-not-exist.invalid/' },
    });
    assert.equal(res.status, 400);
    assert.match(res.body.errors[0].message, /could not be resolved/);
  });

  test('rejects malformed and look-alike GitHub URLs', async () => {
    for (const githubUrl of ['https://github.com.evil.example/a/b', 'https://github.com@evil.example/a/b', 'http://github.com/a/b', 'https://github.com/only-owner']) {
      const res = await api(baseUrl, 'POST', '/projects', {
        json: { name: 'Valid name', githubUrl, applicationUrl: 'https://example.com' },
      });
      assert.equal(res.status, 400, githubUrl);
      assert.equal(res.body.errors[0].field, 'githubUrl', githubUrl);
    }
  });
});

describe('project IDs', () => {
  test('invalid IDs return 400', async () => {
    for (const id of ['abc', '0', '-1', '1.5', '99999999999', '1;DROP TABLE projects']) {
      const res = await api(baseUrl, 'GET', `/projects/${encodeURIComponent(id)}`);
      assert.equal(res.status, 400, id);
    }
  });

  test('missing projects return 404', async () => {
    assert.equal((await api(baseUrl, 'GET', '/projects/999999')).status, 404);
    assert.equal((await api(baseUrl, 'DELETE', '/projects/999999')).status, 404);
    assert.equal((await api(baseUrl, 'GET', '/projects/999999/documents')).status, 404);
  });
});

describe('GitHub integration [network]', () => {
  let createdId;

  test('rejects a repository that does not exist', async () => {
    const res = await api(baseUrl, 'POST', '/projects', {
      json: { name: 'Missing repo', githubUrl: 'https://github.com/octocat/this-repository-does-not-exist-tp3', applicationUrl: 'https://example.com' },
    });
    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'GITHUB_REPO_NOT_FOUND');
    assert.equal(res.body.errors[0].field, 'githubUrl');
  });

  test('creates a project from a real public repository', async () => {
    const res = await api(baseUrl, 'POST', '/projects', {
      json: { name: 'Hello World App', githubUrl: `${PUBLIC_REPO_URL}.git`, applicationUrl: 'https://example.com/app#top', description: '  Demo  ' },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.message, 'Project created successfully');
    const p = res.body.data;
    createdId = p.id;
    assert.equal(p.owner, 'octocat');
    assert.equal(p.repositoryName, 'Hello-World');
    assert.equal(p.githubUrl, 'https://github.com/octocat/Hello-World');
    assert.equal(p.applicationUrl, 'https://example.com/app'); // fragment removed
    assert.equal(p.description, 'Demo');
    assert.equal(p.repositoryVisibility, 'public');
    assert.ok(p.defaultBranch);
    assert.equal(p.repositoryStatus, 'connected');
    assert.equal(p.repository.analysisStatus, 'completed');
    assert.equal(p.repository.htmlUrl, 'https://github.com/octocat/Hello-World');
    assert.ok(Array.isArray(p.repository.rootEntries) && p.repository.rootEntries.length > 0);
    assert.equal(typeof p.repository.totalFiles, 'number');
  });

  test('rejects the same repository again (case-insensitive) with 409, without calling GitHub', async () => {
    const res = await api(baseUrl, 'POST', '/projects', {
      json: { name: 'Duplicate', githubUrl: 'https://github.com/OCTOCAT/hello-world', applicationUrl: 'https://example.com' },
    });
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'DUPLICATE_PROJECT');
    assert.equal(res.body.errors[0].projectId, createdId);
  });

  test('lists and fetches saved projects', async () => {
    const list = await api(baseUrl, 'GET', '/projects');
    assert.ok(list.body.data.some((p) => p.id === createdId));
    const one = await api(baseUrl, 'GET', `/projects/${createdId}`);
    assert.equal(one.status, 200);
    assert.equal(one.body.data.name, 'Hello World App');
  });

  test('verify endpoint reports repository details and existing project', async () => {
    const res = await api(baseUrl, 'POST', '/github/verify', { json: { url: PUBLIC_REPO_URL } });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.fullName, 'octocat/Hello-World');
    assert.equal(res.body.data.existingProject.id, createdId);
  });

  test('status endpoint never returns the token', async () => {
    const res = await api(baseUrl, 'GET', '/github/status');
    assert.equal(res.status, 200);
    assert.equal(typeof res.body.data.tokenConfigured, 'boolean');
    assert.ok(!JSON.stringify(res.body).match(/ghp_|github_pat_/));
  });
});

describe('documentation upload', () => {
  let projectId;
  const folder = () => path.join(dataDir, 'uploads', `project-${projectId}`);
  // Stored documents: original files locally (SQLite, as before); database rows with PostgreSQL,
  // which keeps only the extracted text.
  const storedCount = async () =>
    storesFilesOnDisk()
      ? fs.readdirSync(folder()).length
      : (await getDb().prepare('SELECT COUNT(*) AS n FROM documents WHERE project_id = ?').get(projectId)).n;

  before(async () => {
    projectId = await seedProject('docs-project');
  });

  test('uploads TXT, MD and PDF files and extracts their text', async () => {
    const res = await api(baseUrl, 'POST', `/projects/${projectId}/documents`, {
      form: filesForm([
        { name: 'notes.txt', content: 'Login must show an error for wrong passwords.' },
        { name: 'guide.md', content: '# Checkout\n\nThe cart total updates immediately.' },
        { name: 'spec.pdf', content: makePdf('TestPilot PDF requirement text') },
      ]),
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.data.length, 3);
    for (const doc of res.body.data) {
      assert.equal(doc.extractedTextStatus, 'completed', doc.originalFilename);
      assert.ok(doc.extractedCharCount > 0);
      assert.ok(!('storedFilename' in doc), 'stored filename is not exposed');
    }
    assert.deepEqual(res.body.data.map((d) => d.mimeType).sort(), ['application/pdf', 'text/markdown', 'text/plain']);
    assertNoLeaks(res.body);

    const texts = (await getDb().prepare('SELECT content FROM document_texts').all()).map((r) => r.content).join('\n');
    assert.match(texts, /TestPilot PDF requirement text/);
    assert.match(texts, /cart total updates/);

    const stored = storesFilesOnDisk()
      ? fs.readdirSync(folder())
      : (await getDb().prepare('SELECT stored_filename FROM documents WHERE project_id = ?').all(projectId)).map((r) => r.stored_filename);
    assert.equal(stored.length, 3);
    if (!storesFilesOnDisk()) assert.equal(fs.existsSync(path.join(dataDir, 'uploads')), false, 'no files on disk with PostgreSQL');
    for (const name of stored) assert.match(name, /^[0-9a-f-]{36}\.(pdf|txt|md)$/);

    const project = await api(baseUrl, 'GET', `/projects/${projectId}`);
    assert.equal(project.body.data.documentationCount, 3);
  });

  test('rejects unsupported types, archives, executables and disguised files', async () => {
    const cases = [
      { name: 'tool.exe', content: Buffer.from('MZ\x90\x00binary') },
      { name: 'bundle.zip', content: Buffer.from('PK\x03\x04data') },
      { name: 'script.js', content: 'alert(1)' },
      { name: 'fake.pdf', content: 'this is plain text, not a PDF' },
      { name: 'binary.txt', content: Buffer.from([0x4d, 0x5a, 0x00, 0x01, 0x02, 0x03]) },
      { name: 'noextension', content: 'text' },
      { name: 'empty.md', content: '' },
    ];
    for (const file of cases) {
      const res = await api(baseUrl, 'POST', `/projects/${projectId}/documents`, { form: filesForm([file]) });
      assert.equal(res.status, 400, file.name);
      assert.equal(res.body.errors[0].file, file.name);
    }
    assert.equal((await storedCount()), 3, 'nothing extra stored');
  });

  test('rejects the whole upload if one file is invalid', async () => {
    const res = await api(baseUrl, 'POST', `/projects/${projectId}/documents`, {
      form: filesForm([{ name: 'good.txt', content: 'fine' }, { name: 'bad.exe', content: 'MZ' }]),
    });
    assert.equal(res.status, 400);
    assert.equal((await storedCount()), 3);
  });

  test('rejects files larger than 10 MB with 413', async () => {
    const res = await api(baseUrl, 'POST', `/projects/${projectId}/documents`, {
      form: filesForm([{ name: 'huge.txt', content: Buffer.alloc(10 * 1024 * 1024 + 1, 'a') }]),
    });
    assert.equal(res.status, 413);
  });

  test('path traversal in file names is neutralized', async () => {
    const res = await api(baseUrl, 'POST', `/projects/${projectId}/documents`, {
      form: filesForm([{ name: '../../../evil.txt', content: 'harmless' }]),
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.data[0].originalFilename, 'evil.txt');
    assert.ok(!fs.existsSync(path.join(dataDir, 'evil.txt')));
    assert.equal((await storedCount()), 4);
  });

  test('rejects duplicate document names', async () => {
    const res = await api(baseUrl, 'POST', `/projects/${projectId}/documents`, {
      form: filesForm([{ name: 'NOTES.txt', content: 'again' }]),
    });
    assert.equal(res.status, 409);
  });

  test('enforces the maximum of 5 documents per project', async () => {
    const tooMany = await api(baseUrl, 'POST', `/projects/${projectId}/documents`, {
      form: filesForm([{ name: 'a.txt', content: 'a' }, { name: 'b.txt', content: 'b' }]),
    });
    assert.equal(tooMany.status, 409);

    const fifth = await api(baseUrl, 'POST', `/projects/${projectId}/documents`, { form: filesForm([{ name: 'e.txt', content: 'e' }]) });
    assert.equal(fifth.status, 201);

    const sixth = await api(baseUrl, 'POST', `/projects/${projectId}/documents`, { form: filesForm([{ name: 'f.txt', content: 'f' }]) });
    assert.equal(sixth.status, 409);
    assert.equal(sixth.body.code, 'DOCUMENT_LIMIT_REACHED');
  });

  test('rejects more than 5 files in one request', async () => {
    const other = await seedProject('six-files');
    const files = Array.from({ length: 6 }, (_, i) => ({ name: `f${i}.txt`, content: 'x' }));
    const res = await api(baseUrl, 'POST', `/projects/${other}/documents`, { form: filesForm(files) });
    assert.equal(res.status, 400);
    assert.equal(fs.existsSync(path.join(dataDir, 'uploads', `project-${other}`)), false);
  });

  test('returns the extracted text of one document, only through its own project', async () => {
    const docs = (await api(baseUrl, 'GET', `/projects/${projectId}/documents`)).body.data;
    const notes = docs.find((d) => d.originalFilename === 'notes.txt');
    const res = await api(baseUrl, 'GET', `/projects/${projectId}/documents/${notes.id}/text`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.text, 'Login must show an error for wrong passwords.');
    assert.equal(res.body.data.document.originalFilename, 'notes.txt');
    assert.equal(res.body.data.document.storedFilename, undefined, 'internal file name not exposed');
    assert.equal(res.body.data.truncatedAtUpload, false);

    const other = await seedProject('text-other-project');
    assert.equal((await api(baseUrl, 'GET', `/projects/${other}/documents/${notes.id}/text`)).status, 404);
    assert.equal((await api(baseUrl, 'GET', `/projects/${projectId}/documents/999999/text`)).status, 404);
    assert.equal((await api(baseUrl, 'GET', `/projects/${projectId}/documents/abc/text`)).status, 400);
  });

  test('lists and deletes documents', async () => {
    const list = await api(baseUrl, 'GET', `/projects/${projectId}/documents`);
    assert.equal(list.status, 200);
    assert.equal(list.body.data.length, 5);

    const target = list.body.data[0];
    const del = await api(baseUrl, 'DELETE', `/projects/${projectId}/documents/${target.id}`);
    assert.equal(del.status, 200);
    assert.equal((await storedCount()), 4);
    assert.equal((await api(baseUrl, 'GET', `/projects/${projectId}`)).body.data.documentationCount, 4);

    assert.equal((await api(baseUrl, 'DELETE', `/projects/${projectId}/documents/${target.id}`)).status, 404);
    assert.equal((await api(baseUrl, 'DELETE', `/projects/${projectId}/documents/abc`)).status, 400);
  });

  test('cannot delete a document through another project', async () => {
    const other = await seedProject('other-project');
    const docs = (await api(baseUrl, 'GET', `/projects/${projectId}/documents`)).body.data;
    const res = await api(baseUrl, 'DELETE', `/projects/${other}/documents/${docs[0].id}`);
    assert.equal(res.status, 404);
  });

  test('deleting a project removes its rows and files', async () => {
    const res = await api(baseUrl, 'DELETE', `/projects/${projectId}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.message, 'Project deleted successfully');
    assert.equal((await api(baseUrl, 'GET', `/projects/${projectId}`)).status, 404);
    assert.equal(fs.existsSync(folder()), false);
    assert.equal((await getDb().prepare('SELECT COUNT(*) AS n FROM documents WHERE project_id = ?').get(projectId)).n, 0);
    assert.equal((await getDb().prepare('SELECT COUNT(*) AS n FROM document_texts').get()).n, 0);
  });
});
