// Integration tests for the HTTP API, run against a temporary database.
// Tests marked [network] call the real GitHub API (about 6 requests).
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { useTempDataDir, startApp, api, filesForm, makePdf, makeDocx, makeZip, makeEncryptedOfficeFile, PUBLIC_REPO_URL } from './helpers.js';

const dataDir = useTempDataDir('api');
const { default: app } = await import('../src/app.js');
const { initDatabase, closeDatabase, getDb } = await import('../src/db/database.js');
const { insertProject } = await import('../src/db/projectRepository.js');

let baseUrl;
let close;

before(async () => {
  initDatabase();
  ({ baseUrl, close } = await startApp(app));
});

after(async () => {
  await close();
  closeDatabase();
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
    assert.deepEqual(res.body, { success: true, message: 'TestPilot AI backend is running' });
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

  before(() => {
    projectId = seedProject('docs-project');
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

    const texts = getDb().prepare('SELECT content FROM document_texts').all().map((r) => r.content).join('\n');
    assert.match(texts, /TestPilot PDF requirement text/);
    assert.match(texts, /cart total updates/);

    const stored = fs.readdirSync(folder());
    assert.equal(stored.length, 3);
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
    assert.equal(fs.readdirSync(folder()).length, 3, 'nothing extra stored');
  });

  test('rejects the whole upload if one file is invalid', async () => {
    const res = await api(baseUrl, 'POST', `/projects/${projectId}/documents`, {
      form: filesForm([{ name: 'good.txt', content: 'fine' }, { name: 'bad.exe', content: 'MZ' }]),
    });
    assert.equal(res.status, 400);
    assert.equal(fs.readdirSync(folder()).length, 3);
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
    assert.equal(fs.readdirSync(folder()).length, 4);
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
    const other = seedProject('six-files');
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

    const other = seedProject('text-other-project');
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
    assert.equal(fs.readdirSync(folder()).length, 4);
    assert.equal((await api(baseUrl, 'GET', `/projects/${projectId}`)).body.data.documentationCount, 4);

    assert.equal((await api(baseUrl, 'DELETE', `/projects/${projectId}/documents/${target.id}`)).status, 404);
    assert.equal((await api(baseUrl, 'DELETE', `/projects/${projectId}/documents/abc`)).status, 400);
  });

  test('cannot delete a document through another project', async () => {
    const other = seedProject('other-project');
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
    assert.equal(getDb().prepare('SELECT COUNT(*) AS n FROM documents WHERE project_id = ?').get(projectId).n, 0);
    assert.equal(getDb().prepare('SELECT COUNT(*) AS n FROM document_texts').get().n, 0);
  });
});

describe('Word (.docx) documentation and text encodings', () => {
  const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const upload = (projectId, files) => api(baseUrl, 'POST', `/projects/${projectId}/documents`, { form: filesForm(files) });
  const textOf = async (projectId, documentId) => (await api(baseUrl, 'GET', `/projects/${projectId}/documents/${documentId}/text`)).body.data.text;
  const storedIn = (projectId) => {
    const dir = path.join(dataDir, 'uploads', `project-${projectId}`);
    return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  };

  test('uploads a DOCX, stores it with its MIME type and extracts paragraphs, tables and special characters', async () => {
    const pid = seedProject('docx-project');
    const docx = makeDocx([
      'Login requirements',
      'Users sign in with email & password; errors show <inline>.',
      ['Field', 'Rule'],
      ['Email', 'Required'],
      'Café checkout — total in €.',
    ]);
    const res = await upload(pid, [{ name: 'Requirements.docx', content: docx, type: DOCX_MIME }]);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const [doc] = res.body.data;
    assert.equal(doc.mimeType, DOCX_MIME);
    assert.equal(doc.extractedTextStatus, 'completed');
    assert.equal(doc.projectId, pid);
    const text = await textOf(pid, doc.id);
    assert.equal(
      text,
      'Login requirements\nUsers sign in with email & password; errors show <inline>.\nField\tRule\nEmail\tRequired\nCafé checkout — total in €.'
    );
    assert.equal(doc.extractedCharCount, text.length);
    assert.deepEqual(storedIn(pid).map((n) => n.split('.').pop()), ['docx']);
    assert.match(storedIn(pid)[0], /^[0-9a-f-]{36}\.docx$/);
    assert.equal(fs.readFileSync(path.join(dataDir, 'uploads', `project-${pid}`, storedIn(pid)[0])).equals(docx), true, 'original stored unchanged');
  });

  test('uploads PDF, DOCX, TXT and MD together; each is linked to the right project with its text', async () => {
    const pid = seedProject('all-formats');
    const other = seedProject('untouched-project');
    const res = await upload(pid, [
      { name: 'spec.pdf', content: makePdf('PDF says the cart keeps items') },
      { name: 'guide.docx', content: makeDocx(['DOCX says checkout needs a postcode']) },
      { name: 'notes.txt', content: 'TXT says passwords are hidden' },
      { name: 'readme.md', content: '# MD\n\nMD says search is case-insensitive' },
    ]);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.data.length, 4);
    const expected = { 'spec.pdf': /PDF says the cart keeps items/, 'guide.docx': /DOCX says checkout needs a postcode/, 'notes.txt': /TXT says passwords are hidden/, 'readme.md': /MD says search is case-insensitive/ };
    for (const doc of res.body.data) {
      assert.equal(doc.projectId, pid);
      assert.equal(doc.extractedTextStatus, 'completed', doc.originalFilename);
      assert.match(await textOf(pid, doc.id), expected[doc.originalFilename]);
    }
    assert.equal((await api(baseUrl, 'GET', `/projects/${pid}`)).body.data.documentationCount, 4);
    assert.equal((await api(baseUrl, 'GET', `/projects/${other}/documents`)).body.data.length, 0, 'other project unaffected');
  });

  test('rejects renamed, corrupt, macro-enabled, legacy, password-protected and empty Word files with clear messages', async () => {
    const pid = seedProject('docx-rejections');
    const cases = [
      ['renamed-text.docx', 'just plain text pretending to be Word', /not a valid DOCX/],
      ['renamed-pdf.docx', makePdf('a PDF'), /not a valid DOCX/],
      ['plain-zip.docx', makeZip({ 'readme.txt': 'a zip, but not a Word document' }), /not a valid DOCX/],
      ['truncated.docx', makeDocx(['Some text']).subarray(0, 120), /damaged/],
      ['macro.docx', makeDocx(['Macro'], { mainContentType: 'application/vnd.ms-word.document.macroEnabled.main+xml' }), /Macro-enabled/],
      ['locked.docx', makeEncryptedOfficeFile(), /password-protected/],
      ['old-format.docx', Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(1024)]), /older Word \(\.doc\)/],
      ['blank.docx', makeDocx([]), /no readable text/],
      ['zero-bytes.docx', Buffer.alloc(0), /File is empty/],
    ];
    for (const [name, content, message] of cases) {
      const res = await upload(pid, [{ name, content }]);
      assert.equal(res.status, 400, `${name}: ${JSON.stringify(res.body)}`);
      assert.equal(res.body.code, 'INVALID_FILES');
      assert.equal(res.body.errors[0].file, name);
      assert.match(res.body.errors[0].message, message, name);
    }
    assert.deepEqual(storedIn(pid), [], 'nothing stored');
    assert.equal(getDb().prepare('SELECT COUNT(*) AS n FROM documents WHERE project_id = ?').get(pid).n, 0);
  });

  test('a DOCX that expands beyond the safety limit (zip bomb) is rejected without being fully decompressed', async () => {
    const pid = seedProject('docx-bomb');
    const huge = `<w:document xmlns:w="x"><w:body><w:p><w:r><w:t>${'A'.repeat(60 * 1024 * 1024)}</w:t></w:r></w:p></w:body></w:document>`;
    const bomb = makeZip({
      '[Content_Types].xml': '<Types><Override ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      'word/document.xml': huge,
    });
    assert.ok(bomb.length < 1024 * 1024, 'compressed file is small');
    const res = await upload(pid, [{ name: 'bomb.docx', content: bomb }]);
    assert.equal(res.status, 400);
    assert.match(res.body.errors[0].message, /too large when uncompressed/);
  });

  test('DOCX files over 10 MB are rejected with 413; mixed invalid uploads store nothing', async () => {
    const pid = seedProject('docx-size');
    const big = await upload(pid, [{ name: 'big.docx', content: Buffer.alloc(10 * 1024 * 1024 + 1, 1) }]);
    assert.equal(big.status, 413);
    const mixed = await upload(pid, [{ name: 'ok.docx', content: makeDocx(['fine']) }, { name: 'bad.docx', content: 'nope' }]);
    assert.equal(mixed.status, 400);
    assert.deepEqual(storedIn(pid), []);
  });

  test('accepts UTF-16 (Notepad "Unicode") and Windows-1252 text files; still rejects binary data', async () => {
    const pid = seedProject('encodings');
    const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Zahlung über Karte – UTF-16', 'utf16le')]);
    const cp1252 = Buffer.from([0x43, 0x61, 0x66, 0xe9, 0x20, 0x80, 0x35]); // "Café €5" in Windows-1252
    const res = await upload(pid, [
      { name: 'unicode.txt', content: utf16 },
      { name: 'ansi.md', content: cp1252 },
    ]);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const docs = Object.fromEntries(res.body.data.map((d) => [d.originalFilename, d]));
    assert.equal(await textOf(pid, docs['unicode.txt'].id), 'Zahlung über Karte – UTF-16');
    assert.equal(await textOf(pid, docs['ansi.md'].id), 'Café €5');

    const binary = await upload(pid, [{ name: 'image.txt', content: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]) }]);
    assert.equal(binary.status, 400);
    assert.match(binary.body.errors[0].message, /not a readable text file/);
  });

  test('unsupported types name all four supported formats', async () => {
    const pid = seedProject('unsupported');
    const res = await upload(pid, [{ name: 'old.doc', content: 'x' }]);
    assert.equal(res.status, 400);
    assert.equal(res.body.errors[0].message, 'Unsupported file type. Use PDF, DOCX, TXT or MD.');
  });

  test('a DOCX counts toward the 5-document limit like any other file', async () => {
    const pid = seedProject('docx-limit');
    const five = Array.from({ length: 5 }, (_, i) => ({ name: `doc${i}.docx`, content: makeDocx([`Document ${i}`]) }));
    assert.equal((await upload(pid, five)).status, 201);
    const sixth = await upload(pid, [{ name: 'extra.docx', content: makeDocx(['Extra']) }]);
    assert.equal(sixth.status, 409);
    assert.equal(sixth.body.code, 'DOCUMENT_LIMIT_REACHED');
  });
});
