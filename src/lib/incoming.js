// Automatic copies of attachments from newly received mail. This is opt-in:
// the user enables it in the plugin's own Settings page.

import { archiveCopy } from './archive.js';
import { getConnection } from './connection.js';
import { loadPluginSettings } from './settings.js';

/** api.email.getAttachment cannot read more than this in one piece. */
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const SEEN_KEY = 'incomingSeen';
const SEEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SEEN_MAX = 2000;

function keyFor(summary, attachment) {
  return [summary.accountId ?? '', summary.id, attachment.blobId, attachment.name ?? ''].join('|');
}

async function readSeen(api) {
  const saved = await api.storage.get(SEEN_KEY).catch(() => null);
  return saved && typeof saved === 'object' ? saved : {};
}

async function isSeen(api, key) {
  const saved = await readSeen(api);
  const when = saved[key];
  return typeof when === 'number' && Date.now() - when <= SEEN_TTL_MS;
}

async function markSeen(api, key) {
  const now = Date.now();
  const saved = await readSeen(api);
  const next = {};
  for (const [entry, when] of Object.entries(saved)) {
    if (typeof when === 'number' && now - when <= SEEN_TTL_MS) next[entry] = when;
  }
  next[key] = now;
  const entries = Object.entries(next).sort((a, b) => a[1] - b[1]);
  while (entries.length > SEEN_MAX) delete next[entries.shift()[0]];
  await api.storage.set(SEEN_KEY, next).catch(() => {});
}

function fileCopy(attachment, data) {
  const name = attachment.name || 'attachment';
  const type = attachment.type || 'application/octet-stream';
  try {
    return new File([data], name, { type, lastModified: Date.now() });
  } catch {
    const blob = new Blob([data], { type });
    blob.name = name;
    return blob;
  }
}

/**
 * onNewEmailReceived observer: copy attachments of a new message to OpenCloud
 * when the user enabled incoming archives. It is best effort and never
 * affects receiving the mail.
 */
export async function archiveIncoming(api, summary) {
  if (!summary || summary.hasAttachment !== true) return;
  try {
    const settings = await loadPluginSettings(api).catch(() => null);
    if (!settings?.archiveIncoming) return;

    const keywords = new Set(summary.keywords ?? []);
    if (keywords.has('$junk') || keywords.has('$phishing') || keywords.has('$deleted')) return;

    const mailboxes = await api.mailboxes.list().catch(() => []);
    const roleById = new Map((Array.isArray(mailboxes) ? mailboxes : []).map((box) => [box.id, box.role]));
    if ((summary.mailboxIds ?? []).some((id) => ['junk', 'trash'].includes(roleById.get(id)))) return;

    const conn = await getConnection(api).catch(() => null);
    if (!conn) return;

    const email = await api.email.get(summary.id, summary.accountId).catch(() => null);
    if (!email || !Array.isArray(email.attachments)) return;

    for (const attachment of email.attachments) {
      if (!attachment?.blobId || attachment.inline) continue;
      if (Number(attachment.size) > MAX_ATTACHMENT_BYTES) {
        api.log?.warn?.('OpenCloud incoming attachment is larger than 25 MB', attachment.name);
        continue;
      }
      const key = keyFor(summary, attachment);
      if (await isSeen(api, key)) continue;
      try {
        const data = await api.email.getAttachment(summary.id, attachment.blobId, summary.accountId);
        await archiveCopy(api, conn, fileCopy(attachment, data?.data ?? data), settings);
        await markSeen(api, key);
      } catch (err) {
        api.log?.warn?.('OpenCloud incoming attachment copy failed', err);
      }
    }
  } catch (err) {
    api.log?.warn?.('OpenCloud incoming archive failed', err);
  }
}
