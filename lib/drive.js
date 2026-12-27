'use strict';

/* =========================================================
   منهاج — Google Drive كمخزن وقاعدة بيانات لملفات المعلم
   - ملفات PDF تُحفظ داخل مجلد ظاهر: «منهاج — ملفاتي».
   - فهرس المكتبة (JSON) يُحفظ في appDataFolder الخاص بالتطبيق (مخفي).
   - يستخدم Access Token يصل من المتصفح بعد موافقة المعلم؛ لا يُخزن على الخادم.
   ========================================================= */

const PDF_MIME = 'application/pdf';
const FOLDER_NAME = 'منهاج — ملفاتي';
const LIBRARY_META_NAME = 'minhaj-library.json';
const FOLDER_PROP = { minhaj: 'teacher-folder' };
const FILE_PROP = { minhaj: 'teacher-file' };
const API = 'https://www.googleapis.com';
const DRIVE = API + '/drive/v3';
const UPLOAD = API + '/upload/drive/v3';

class DriveError extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = 'DriveError';
    this.status = status || 502;
    this.code = code || 'DRIVE_ERROR';
  }
}

function cleanTitle(value, fallback) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/[\r\n"\\/:*?<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || (fallback || 'ملف');
}

function escapeQueryValue(value) {
  return String(value || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function isTokenError(status, code) {
  return status === 401 || status === 403 || code === 'DRIVE_CONNECT_REQUIRED';
}

async function driveFetch(token, url, options) {
  const opts = options || {};
  const headers = Object.assign({
    Authorization: 'Bearer ' + token,
    Accept: 'application/json'
  }, opts.headers || {});
  let response;
  try {
    response = await fetch(url, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body,
      signal: AbortSignal.timeout(90000)
    });
  } catch (err) {
    throw new DriveError('تعذر الاتصال بخدمة Google Drive. تحقق من الإنترنت.', 502, 'DRIVE_NETWORK');
  }
  if (response.ok) return response;
  let payload = null;
  try { payload = await response.json(); } catch (err) { payload = null; }
  const error = payload && payload.error ? payload.error : null;
  const message = error && error.message ? String(error.message) : ('HTTP ' + response.status);
  const reason = error && Array.isArray(error.errors) && error.errors[0] ? String(error.errors[0].reason || '') : '';
  if (response.status === 401) {
    throw new DriveError('انتهت صلاحية اتصال Google Drive. أعد ربط Drive.', 401, 'DRIVE_TOKEN_EXPIRED');
  }
  if (response.status === 403) {
    if (reason === 'accessNotConfigured') {
      throw new DriveError('Google Drive API غير مفعّل في مشروع Google Cloud. فعّل Drive API ثم أعد المحاولة.', 403, 'DRIVE_API_DISABLED');
    }
    throw new DriveError('لا توجد صلاحية كافية في Google Drive. أعد ربط Drive ووافق على الصلاحيات.', 403, 'DRIVE_FORBIDDEN');
  }
  if (response.status === 404) throw new DriveError('الملف المطلوب غير موجود في Google Drive.', 404, 'DRIVE_NOT_FOUND');
  throw new DriveError('تعذر تنفيذ طلب Google Drive: ' + message, response.status >= 500 ? 502 : 400, 'DRIVE_REQUEST_FAILED');
}

function jsonBody(value) {
  return JSON.stringify(value);
}

async function findFolder(token) {
  const q = "name='" + escapeQueryValue(FOLDER_NAME) + "' and mimeType='application/vnd.google-apps.folder' and trashed=false and appProperties has { key='minhaj' and value='teacher-folder' }";
  const url = DRIVE + '/files?' + new URLSearchParams({
    q: q,
    spaces: 'drive',
    pageSize: '10',
    fields: 'files(id,name,createdTime)'
  }).toString();
  const response = await driveFetch(token, url);
  const data = await response.json();
  const files = Array.isArray(data.files) ? data.files : [];
  return files[0] || null;
}

async function createFolder(token) {
  const response = await driveFetch(token, DRIVE + '/files?fields=id,name,createdTime', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: jsonBody({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder', appProperties: FOLDER_PROP })
  });
  return response.json();
}

async function ensureFolder(token) {
  const existing = await findFolder(token);
  if (existing && existing.id) return existing.id;
  const created = await createFolder(token);
  if (!created || !created.id) throw new DriveError('تعذر إنشاء مجلد ملفات المعلم في Google Drive.', 502, 'DRIVE_FOLDER_FAILED');
  return created.id;
}

async function findLibraryMeta(token) {
  const url = DRIVE + '/files?' + new URLSearchParams({
    q: "name='" + LIBRARY_META_NAME + "' and trashed=false",
    spaces: 'appDataFolder',
    pageSize: '10',
    fields: 'files(id,name,modifiedTime)'
  }).toString();
  const response = await driveFetch(token, url);
  const data = await response.json();
  const files = Array.isArray(data.files) ? data.files : [];
  return files[0] || null;
}

async function downloadJson(token, fileId) {
  const response = await driveFetch(token, DRIVE + '/files/' + encodeURIComponent(fileId) + '?alt=media', {
    headers: { Accept: 'application/json' }
  });
  try {
    return await response.json();
  } catch (err) {
    return null;
  }
}

async function uploadMultipart(token, metadata, mediaBuffer, mediaMime) {
  const boundary = 'minhaj_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2);
  const head = Buffer.from('--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(metadata) + '\r\n--' + boundary + '\r\nContent-Type: ' + mediaMime + '\r\n\r\n', 'utf8');
  const tail = Buffer.from('\r\n--' + boundary + '--\r\n', 'utf8');
  const body = Buffer.concat([head, mediaBuffer, tail]);
  const response = await driveFetch(token, UPLOAD + '/files?uploadType=multipart&fields=id,name,size,createdTime,webViewLink', {
    method: 'POST',
    headers: {
      'Content-Type': 'multipart/related; boundary=' + boundary,
      'Content-Length': String(body.length)
    },
    body: body
  });
  return response.json();
}

async function updateLibraryMeta(token, metaFileId, state) {
  if (metaFileId) {
    const response = await driveFetch(token, UPLOAD + '/files/' + encodeURIComponent(metaFileId) + '?uploadType=media&fields=id,modifiedTime', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: jsonBody(state)
    });
    return response.json();
  }
  return uploadMultipart(token, {
    name: LIBRARY_META_NAME,
    mimeType: 'application/json',
    parents: ['appDataFolder']
  }, Buffer.from(jsonBody(state), 'utf8'), 'application/json');
}

async function loadState(token) {
  const folderId = await ensureFolder(token);
  const metaFile = await findLibraryMeta(token);
  if (!metaFile) {
    return { folderId: folderId, metaFileId: null, state: { version: 1, items: [], folderId: folderId } };
  }
  const state = await downloadJson(token, metaFile.id);
  if (!state || typeof state !== 'object' || !Array.isArray(state.items)) {
    return { folderId: folderId, metaFileId: metaFile.id, state: { version: 1, items: [], folderId: folderId } };
  }
  state.version = 1;
  state.folderId = folderId;
  state.items = state.items.filter(function (item) { return item && item.driveFileId; });
  return { folderId: folderId, metaFileId: metaFile.id, state: state };
}

function itemForList(item) {
  return {
    id: item.id || item.driveFileId,
    driveFileId: item.driveFileId,
    title: item.title || 'ملف',
    skillId: item.skillId || null,
    mode: item.mode || 'print',
    createdAt: item.createdAt || null,
    size: Number(item.size) || 0,
    mime: PDF_MIME
  };
}

async function listLibrary(token) {
  const loaded = await loadState(token);
  return {
    folderId: loaded.folderId,
    items: loaded.state.items.map(itemForList).sort(function (a, b) {
      return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
    })
  };
}

async function savePdfToLibrary(token, payload) {
  const title = cleanTitle(payload.title, 'ملف');
  const loaded = await loadState(token);
  const uploaded = await uploadMultipart(token, {
    name: cleanTitle(title + '.pdf', 'ملف.pdf'),
    mimeType: PDF_MIME,
    parents: [loaded.folderId],
    appProperties: FILE_PROP
  }, payload.buffer, PDF_MIME);
  if (!uploaded || !uploaded.id) throw new DriveError('تعذر حفظ ملف PDF في Google Drive.', 502, 'DRIVE_UPLOAD_FAILED');
  const item = {
    id: uploaded.id,
    driveFileId: uploaded.id,
    title: title,
    skillId: payload.skillId || null,
    mode: payload.mode || 'print',
    createdAt: new Date().toISOString(),
    size: payload.buffer.length,
    mime: PDF_MIME,
    webViewLink: uploaded.webViewLink || ''
  };
  loaded.state.items.unshift(item);
  loaded.state.updatedAt = new Date().toISOString();
  await updateLibraryMeta(token, loaded.metaFileId, loaded.state);
  return itemForList(item);
}

async function deletePdfFromLibrary(token, id) {
  const loaded = await loadState(token);
  const index = loaded.state.items.findIndex(function (item) { return item && (item.id === id || item.driveFileId === id); });
  if (index === -1) throw new DriveError('الملف غير موجود في مكتبة Google Drive.', 404, 'DRIVE_NOT_FOUND');
  const item = loaded.state.items[index];
  try {
    await driveFetch(token, DRIVE + '/files/' + encodeURIComponent(item.driveFileId), { method: 'DELETE' });
  } catch (err) {
    if (!(err instanceof DriveError) || err.status !== 404) throw err;
  }
  loaded.state.items.splice(index, 1);
  loaded.state.updatedAt = new Date().toISOString();
  await updateLibraryMeta(token, loaded.metaFileId, loaded.state);
  return { id: id, deleted: true };
}

async function getPdfFromLibrary(token, id) {
  const loaded = await loadState(token);
  const item = loaded.state.items.find(function (entry) { return entry && (entry.id === id || entry.driveFileId === id); });
  if (!item) throw new DriveError('الملف غير موجود في مكتبة Google Drive.', 404, 'DRIVE_NOT_FOUND');
  const response = await driveFetch(token, DRIVE + '/files/' + encodeURIComponent(item.driveFileId) + '?alt=media', {
    headers: { Accept: PDF_MIME }
  });
  let buffer;
  try {
    buffer = Buffer.from(await response.arrayBuffer());
  } catch (err) {
    throw new DriveError('تعذر قراءة ملف PDF من Google Drive.', 502, 'DRIVE_DOWNLOAD_FAILED');
  }
  return { item: itemForList(item), buffer: buffer };
}

module.exports = {
  DriveError: DriveError,
  listLibrary: listLibrary,
  savePdfToLibrary: savePdfToLibrary,
  deletePdfFromLibrary: deletePdfFromLibrary,
  getPdfFromLibrary: getPdfFromLibrary,
  FOLDER_NAME: FOLDER_NAME
};
