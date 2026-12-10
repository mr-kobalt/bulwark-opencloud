// Keeps a copy of locally attached files in the user's OpenCloud. The copy is
// awaited so the composer cannot delete its staged file mid-transfer, but a
// failure here is caught and never blocks the message.

import { createClient } from './client.js';
import { getConnection } from './connection.js';
import { errorText, NcError } from './errors.js';
import { joinPath, sanitizeFileName, uniqueName, uploadFolder } from './paths.js';
import { loadPluginSettings } from './settings.js';
import { uploadFile } from './chunked.js';

const FROM_CLOUD_KEY = 'fromCloud';
const FROM_CLOUD_TTL_MS = 10 * 60 * 1000;

function fingerprint(item) {
  return `${String(item?.name ?? '')}\u0000${Number(item?.size) || 0}`;
}

/**
 * Remember that a file was just attached from OpenCloud. The blob upload
 * hook must not copy it back into the same account.
 */
export async function markFromCloud(api, entry) {
  const now = Date.now();
  const saved = (await api.storage.get(FROM_CLOUD_KEY)) ?? {};
  const next = {};
  for (const [key, when] of Object.entries(saved)) {
    if (typeof when === 'number' && now - when <= FROM_CLOUD_TTL_MS) next[key] = when;
  }
  next[fingerprint(entry)] = now;
  await api.storage.set(FROM_CLOUD_KEY, next).catch(() => {});
}

async function takeFromCloud(api, file) {
  const saved = (await api.storage.get(FROM_CLOUD_KEY)) ?? {};
  const key = fingerprint(file);
  const when = saved[key];
  if (typeof when !== 'number' || Date.now() - when > FROM_CLOUD_TTL_MS) return false;
  delete saved[key];
  await api.storage.set(FROM_CLOUD_KEY, saved).catch(() => {});
  return true;
}

/**
 * Copy one file into the archive folder. Resolves to the path in OpenCloud.
 * A file with the same name and size already there is left alone, so
 * attaching the same file twice does not create duplicates.
 */
export async function archiveCopy(api, conn, file, settings = {}) {
  const folder = settings.archiveFolder || 'Attachments';
  const layout = settings.archiveLayout || 'date';
  const dir = uploadFolder(folder, layout);
  const client = createClient(api, conn);
  await client.mkdirp(dir);

  const existing = await client.list(dir);
  const clean = sanitizeFileName(file.name || 'attachment');
  const same = existing.find((e) => !e.isFolder && e.name === clean && Number(e.size) === Number(file.size));
  if (same) return same.path;

  const dest = joinPath(dir, uniqueName(clean, existing.map((e) => e.name)));
  await uploadFile(api, conn, file, dest);
  return dest;
}

function copyOf(file, bytes, name) {
  const type = file.type || 'application/octet-stream';
  const lastModified = Number(file.lastModified) || Date.now();
  try {
    return new File([bytes], name, { type, lastModified });
  } catch {
    const blob = new Blob([bytes], { type });
    blob.name = name;
    return blob;
  }
}

/**
 * onBeforeBlobUpload handler: copy a locally attached file to OpenCloud and
 * return undefined, so the composer still attaches the original file.
 *
 * The copy is awaited: the composer deletes its staged file as soon as this
 * hook returns, so a background upload would race that deletion. Reading the
 * bytes and finishing the copy here keeps the staged file alive.
 */
export async function autoArchive(api, payload) {
  const settings = await loadPluginSettings(api).catch(() => null);
  if (!settings || settings.archiveAttachments === false) return undefined;

  let file = payload?.file ?? null;
  if (!file) {
    const id = typeof payload === 'string' ? payload : payload?.fileId;
    if (typeof id !== 'string' || !id) return undefined;
    file = await api.upfiles.get(id).catch(() => null);
  }
  if (!file || !Number.isFinite(Number(file.size))) return undefined;
  if (await takeFromCloud(api, file).catch(() => false)) return undefined;

  const name = file.name || payload?.name || 'attachment';
  let copy;
  try {
    copy = copyOf(file, await file.arrayBuffer(), name);
  } catch (err) {
    api.log?.warn?.('OpenCloud archive could not read the attachment', err);
    return undefined;
  }

  let conn;
  try {
    conn = await getConnection(api);
  } catch (err) {
    api.log?.warn?.('OpenCloud archive skipped', err);
    return undefined;
  }
  if (!conn) return undefined;

  try {
    const path = await archiveCopy(api, conn, copy, settings);
    if (settings.archiveNotify !== false) {
      api.toast.success(api.i18n.t('archive.done', { name, path }));
    }
  } catch (err) {
    if (err instanceof NcError && err.code === 'cancelled') return undefined;
    api.toast.error(api.i18n.t('archive.failed', { name, error: errorText(api.i18n.t, err) }));
  }
  return undefined;
}
