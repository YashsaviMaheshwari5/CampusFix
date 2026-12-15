import test from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.CLIENT_ORIGIN = 'http://localhost:5173';
delete process.env.CLIENT_ORIGINS;
process.env.JWT_SECRET = 'campusfix-static-host-test-secret-at-least-32-characters';

const root = await mkdtemp(path.join(os.tmpdir(), 'campusfix-frontend-hosting-'));
const frontendDirectory = path.join(root, 'dist');
const uploadDirectory = path.join(root, 'uploads');
await Promise.all([mkdir(path.join(frontendDirectory, 'assets'), { recursive: true }), mkdir(uploadDirectory)]);
await Promise.all([
  writeFile(path.join(frontendDirectory, 'index.html'), '<!doctype html><html><body>campusfix-spa-shell</body></html>'),
  writeFile(path.join(frontendDirectory, 'assets', 'app.js'), 'window.campusfix = true;'),
  writeFile(path.join(uploadDirectory, 'private.png'), 'private-upload-bytes'),
]);
process.env.CAMPUSFIX_UPLOAD_DIR = uploadDirectory;

const { createApp } = await import('../src/app.js');
const server = createApp({ frontendDirectory }).listen(0, '127.0.0.1');
await new Promise((resolve, reject) => {
  server.once('listening', resolve);
  server.once('error', reject);
});
const baseUrl = `http://127.0.0.1:${server.address().port}`;
const htmlRequest = (pathname) => fetch(`${baseUrl}${pathname}`, { headers: { accept: 'text/html' } });

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await rm(root, { recursive: true, force: true });
});

test('serves production static assets from the configured frontend build', async () => {
  const response = await fetch(`${baseUrl}/assets/app.js`);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'window.campusfix = true;');
});

test('serves the SPA shell for root and browser routes including direct admin, student, and staff paths', async () => {
  for (const route of ['/', '/admin', '/admin/departments', '/student', '/staff']) {
    const response = await htmlRequest(route);
    assert.equal(response.status, 200, route);
    assert.match(await response.text(), /campusfix-spa-shell/, route);
  }
});

test('unknown API routes remain JSON 404 responses instead of receiving the SPA shell', async () => {
  for (const route of ['/api/no-such-route', '/API/no-such-route']) {
    const response = await htmlRequest(route);
    assert.equal(response.status, 404, route);
    assert.match(response.headers.get('content-type'), /application\/json/, route);
    const body = await response.json();
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'NOT_FOUND');
    assert.match(body.error.message, /no-such-route/);
  }
});

test('uploads are not served as static assets and evidence remains behind authenticated API routes', async () => {
  const directUpload = await htmlRequest('/uploads/private.png');
  assert.equal(directUpload.status, 404);
  assert.doesNotMatch(await directUpload.text(), /private-upload-bytes/);

  const protectedDownload = await fetch(`${baseUrl}/api/complaints/example/attachments/private.png`);
  assert.equal(protectedDownload.status, 401);
  assert.equal((await protectedDownload.json()).error.code, 'UNAUTHENTICATED');

  assert.equal((await readFile(path.join(uploadDirectory, 'private.png'), 'utf8')), 'private-upload-bytes');
});
