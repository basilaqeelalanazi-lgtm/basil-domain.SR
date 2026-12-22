'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHrMasterDriveStore } = require('../server/hr-master-drive-store');

test('HR master version storage uses its dedicated Drive folder and records the uploaded file', async () => {
  let uploaded;
  const store = createHrMasterDriveStore({
    getFolderId: () => 'private-hr-folder',
    isConfigured: () => true,
    makeId: () => 'fixed-id',
    uploadFile: async (file) => {
      uploaded = file;
      return { id: 'drive-file-42', name: file.name };
    },
  });
  const bytes = Buffer.from('synthetic test file');
  const result = await store.uploadVersion({
    versionId: 27,
    filename: 'master test.csv',
    buffer: bytes,
    contentType: 'text/csv',
    sha256: 'test-hash',
  });

  assert.equal(result.status, 'stored');
  assert.equal(result.fileId, 'drive-file-42');
  assert.equal(result.path, 'private-hr-folder/master-27-fixed-id-master_test.csv');
  assert.equal(uploaded.folderId, 'private-hr-folder');
  assert.equal(uploaded.buffer, bytes);
  assert.equal(uploaded.mime, 'text/csv');
  assert.deepEqual(uploaded.appProperties, { kind: 'hr-master-version', versionId: '27', sha256: 'test-hash' });
});

test('HR master version storage fails closed when the dedicated folder is not configured', async () => {
  const store = createHrMasterDriveStore({
    getFolderId: () => '',
    isConfigured: () => false,
    uploadFile: async () => { throw new Error('must not upload'); },
  });
  await assert.rejects(
    store.uploadVersion({ versionId: 1, filename: 'test.csv', buffer: Buffer.from('test') }),
    { code: 'hr_drive_not_configured' },
  );
});

test('HR master version storage can retrieve a stored file for a safe retry', async () => {
  const expected = Buffer.from('synthetic recovery file');
  const store = createHrMasterDriveStore({
    downloadFile: async (fileId) => {
      assert.equal(fileId, 'drive-file-42');
      return Buffer.from(expected);
    },
  });

  assert.deepEqual(await store.downloadVersion('drive-file-42'), expected);
  await assert.rejects(store.downloadVersion(''), /معرّف نسخة Drive غير متوفر/);
});
