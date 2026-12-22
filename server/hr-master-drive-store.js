'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const drive = require('./drive');

function hrFolderId() {
  return process.env.GOOGLE_DRIVE_HR_MASTER_FOLDER_ID || '';
}

function createHrMasterDriveStore({
  getFolderId = hrFolderId,
  isConfigured = () => !!getFolderId() && drive.hasCredentials(),
  uploadFile = (file) => drive.uploadFile(file),
  makeId = () => crypto.randomUUID(),
}) {
  return {
    isConfigured,
    async uploadVersion({ versionId, filename, buffer, contentType, sha256 }) {
      if (!isConfigured()) {
        const err = new Error('إعداد مجلد HR الخاص في Google Drive غير مكتمل. يلزم GOOGLE_DRIVE_HR_MASTER_FOLDER_ID وبيانات اعتماد Drive.');
        err.code = 'hr_drive_not_configured';
        throw err;
      }
      const cleanName = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_') || 'master-data';
      const objectName = `master-${versionId}-${makeId()}-${cleanName}`;
      const folderId = getFolderId();
      const file = await uploadFile({
        buffer,
        name: objectName,
        mime: contentType || 'application/octet-stream',
        folderId,
        appProperties: { kind: 'hr-master-version', versionId: String(versionId), sha256 },
      });
      if (!file || !file.id) throw new Error('لم يُرجع Google Drive معرّف الملف بعد الرفع.');
      return {
        status: 'stored',
        fileId: file.id,
        path: `${folderId}/${objectName}`,
      };
    },
  };
}

const hrMasterDriveStore = createHrMasterDriveStore({
  getFolderId: () => process.env.GOOGLE_DRIVE_HR_MASTER_FOLDER_ID || (process.env.NODE_ENV === 'test' ? 'test-hr-master-folder' : ''),
  isConfigured: () => process.env.NODE_ENV === 'test' || (!!hrFolderId() && drive.hasCredentials()),
  uploadFile: (file) => process.env.NODE_ENV === 'test'
    ? Promise.resolve({ id: `test-drive-${file.name}`, name: file.name, parents: [file.folderId] })
    : drive.uploadFile(file),
});

module.exports = { createHrMasterDriveStore, hrMasterDriveStore, hrFolderId };
