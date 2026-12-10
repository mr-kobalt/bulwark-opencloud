// Uploads to OpenCloud. Small files go up in one PUT. Bigger ones use
// OpenCloud's old chunking: each part is PUT to
// "<destination>-<chunking-id>-<total>-<index>", and the server assembles
// them when the last part arrives. The upload id is remembered per file, so
// a failed upload can be retried without inventing a second transfer.

import { ncRequest } from './client.js';
import { NcError } from './errors.js';
import { davFilesUrl } from './paths.js';

export const CHUNK_SIZE = 10 * 1024 * 1024;
export const UPLOADS_KEY = 'uploads';
const RETRYABLE = new Set(['unreachable', 'timeout', 'server', 'maintenance', 'rate_limited']);

/** Identifies "the same file to the same place" across attempts. */
export function resumeKey(destPath, file) {
  return `${destPath}|${file.size}|${file.lastModified ?? 0}|${file.name ?? ''}`;
}

function newUploadId() {
  return `chunking-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}

/**
 * The bytes of `blob` as a Blob with no file behind it. The webmail page
 * sends the request, but the file was picked in the plugin's frame, so
 * Chrome and Edge kill the tab when the page uploads the picked File
 * itself (#57).
 */
export async function inMemory(blob) {
  return new Blob([await blob.arrayBuffer()], { type: blob.type });
}

async function withRetry(fn, { retries, signal, wait }) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (signal?.aborted) throw new NcError('cancelled');
      if (!(err instanceof NcError) || !RETRYABLE.has(err.code) || attempt >= retries) throw err;
      await wait(1000 * (attempt + 1));
    }
  }
}

/**
 * Upload `file` (a Blob/File) to `destPath`. onProgress(loaded, total).
 * Resolves to { path, chunked, resumed }.
 */
export async function uploadFile(api, conn, file, destPath, {
  onProgress, signal, chunkSize = CHUNK_SIZE, retries = 2, wait = (ms) => new Promise((r) => setTimeout(r, ms)),
} = {}) {
  const size = file.size;
  const destUrl = davFilesUrl(conn.origin, conn.spaceId, destPath);
  if (size <= chunkSize) {
    const body = await inMemory(file);
    await withRetry(() => ncRequest(api, destUrl, {
      method: 'PUT',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body,
      onProgress,
      signal,
    }), { retries, signal, wait });
    onProgress?.(size, size);
    return { path: destPath, chunked: false, resumed: false };
  }

  const key = resumeKey(destPath, file);
  const saved = (await api.storage.get(UPLOADS_KEY)) ?? {};
  let record = saved[key] ?? null;
  const resumed = !!record;
  if (!record) {
    record = {
      id: newUploadId(),
      total: Math.ceil(size / chunkSize),
      chunkSize,
      startedAt: Date.now(),
    };
    saved[key] = record;
    await api.storage.set(UPLOADS_KEY, saved);
  }

  const partSize = Number(record.chunkSize) || chunkSize;
  const total = Number(record.total) || Math.ceil(size / partSize);
  let sent = 0;
  onProgress?.(0, size);

  for (let i = 0; i < total; i++) {
    if (signal?.aborted) throw new NcError('cancelled');
    const start = i * partSize;
    const end = Math.min(size, start + partSize);
    const target = `${destUrl}-${record.id}-${total}-${i}`;
    const base = sent;
    const body = await inMemory(file.slice(start, end));
    await withRetry(() => ncRequest(api, target, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body,
      onProgress: (loaded) => onProgress?.(base + loaded, size),
      signal,
    }), { retries, signal, wait });
    sent = end;
    onProgress?.(sent, size);
  }

  const after = (await api.storage.get(UPLOADS_KEY)) ?? {};
  delete after[key];
  await api.storage.set(UPLOADS_KEY, after);
  return { path: destPath, chunked: true, resumed };
}

/** Give up on an unfinished upload: forget its transfer id. */
export async function discardUpload(api, conn, file, destPath) {
  const key = resumeKey(destPath, file);
  const saved = (await api.storage.get(UPLOADS_KEY)) ?? {};
  if (!saved[key]) return false;
  delete saved[key];
  await api.storage.set(UPLOADS_KEY, saved);
  return true;
}
