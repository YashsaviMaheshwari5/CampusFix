import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { Readable } from 'node:stream';
import os from 'node:os';
import path from 'node:path';
import { MAX_IMAGE_FILES, MAX_IMAGE_SIZE } from '../src/utils/imageValidation.js';
import { createImageUploadMiddleware, removeUploadedFiles } from '../src/middleware/upload.js';

const uploadDirectory = await mkdtemp(path.join(os.tmpdir(), 'campusfix-resolution-evidence-'));
const imageUpload = createImageUploadMiddleware('evidence', uploadDirectory);

function pngBytes(size = 12) {
  const bytes = Buffer.alloc(size);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return bytes;
}

function multipartBody(files) {
  const boundary = `campusfix-${randomUUID()}`;
  const chunks = [];
  for (const file of files) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="evidence"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`));
    chunks.push(Buffer.from(file.bytes));
    chunks.push(Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { boundary, bytes: Buffer.concat(chunks) };
}

async function upload(files) {
  const { boundary, bytes } = multipartBody(files);
  const req = Readable.from([bytes]);
  req.method = 'POST';
  req.headers = { 'content-type': `multipart/form-data; boundary=${boundary}`, 'content-length': String(bytes.length) };
  const outcome = await new Promise((resolve) => imageUpload(req, {}, (error) => resolve({ error, files: req.files || [] })));
  return outcome;
}

async function uploadMalformed() {
  const boundary = `campusfix-${randomUUID()}`;
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="evidence"; filename="broken.png"\r\nContent-Type: image/png\r\n\r\n`),
    pngBytes(),
  ]);
  const req = Readable.from([body]);
  req.method = 'POST';
  req.headers = { 'content-type': `multipart/form-data; boundary=${boundary}`, 'content-length': String(body.length) };
  return new Promise((resolve) => imageUpload(req, {}, (error) => resolve({ error, files: req.files || [] })));
}

test.after(async () => {
  await rm(uploadDirectory, { recursive: true, force: true });
});

test('valid evidence image is stored under an opaque generated key with file metadata', async () => {
  const result = await upload([{ name: 'repair.png', type: 'image/png', bytes: pngBytes() }]);
  assert.equal(result.error, undefined);
  const [{ filename, originalname, mimetype, size, path: storedPath }] = result.files;
  assert.match(filename, /^[0-9a-f-]{36}\.png$/i);
  assert.equal(originalname, 'repair.png');
  assert.equal(mimetype, 'image/png');
  assert.equal(size, 12);
  assert.equal(path.dirname(storedPath), uploadDirectory);
  assert.deepEqual(await readdir(uploadDirectory), [filename]);
  await removeUploadedFiles(result.files);
  assert.deepEqual(await readdir(uploadDirectory), []);
});

test('unsupported type, mismatched extension, malformed image bytes, file count, and file size are rejected and cleaned', async () => {
  const badCases = [
    { files: [{ name: 'bad.svg', type: 'image/svg+xml', bytes: Buffer.from('<svg/>') }], code: 'INVALID_FILE_TYPE' },
    { files: [{ name: 'mismatch.jpg', type: 'image/png', bytes: pngBytes() }], code: 'INVALID_FILE_TYPE' },
    { files: [{ name: 'fake.png', type: 'image/png', bytes: Buffer.from('not an image') }], code: 'INVALID_FILE_TYPE' },
    { files: Array.from({ length: MAX_IMAGE_FILES + 1 }, (_, index) => ({ name: `file-${index}.png`, type: 'image/png', bytes: pngBytes() })), code: 'UPLOAD_ERROR' },
    { files: [{ name: 'large.png', type: 'image/png', bytes: pngBytes(MAX_IMAGE_SIZE + 1) }], code: 'UPLOAD_ERROR' },
  ];
  for (const { files, code } of badCases) {
    const result = await upload(files);
    assert.ok(result.error);
    assert.equal(result.error.code === 'LIMIT_FILE_SIZE' || result.error.code === 'LIMIT_FILE_COUNT' || result.error.code === 'LIMIT_UNEXPECTED_FILE' ? 'UPLOAD_ERROR' : result.error.code, code);
    assert.deepEqual(await readdir(uploadDirectory), [], `failed upload ${files[0].name} left no files behind`);
  }
  const malformed = await uploadMalformed();
  assert.ok(malformed.error);
  assert.deepEqual(await readdir(uploadDirectory), [], 'malformed multipart upload leaves no files behind');
});
