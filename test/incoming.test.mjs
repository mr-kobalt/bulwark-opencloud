import { describe, it, expect } from 'vitest';
import { fakeApi, proxyResponse } from '../test-utils/fake-api.mjs';
import { archiveIncoming } from '../src/lib/incoming.js';
import { DEFAULT_SETTINGS, SETTINGS_KEY } from '../src/lib/settings.js';
import { uploadFolder } from '../src/lib/paths.js';

const SPACE = 'storage-users-1$abc';
const ORIGIN = 'https://c.example';
const ROOT = `${ORIGIN}/dav/spaces/${encodeURIComponent(SPACE)}`;

function apiFor({
  archiveIncoming = true,
  attachments = [{ blobId: 'b1', name: 'x.pdf', type: 'application/pdf', size: 5, inline: false }],
  mailboxes = [],
} = {}) {
  const puts = [];
  const api = fakeApi({
    handlers: {
      'proxy.accounts': async () => [{ credentialId: 'opencloud', origin: ORIGIN, username: 'kobalt', connected: true }],
      'proxy.fetch': async (cred, url, init) => {
        if (url.endsWith('/graph/v1.0/me')) {
          return proxyResponse(JSON.stringify({ id: 'kobalt', displayName: 'Vasiliy', onPremisesSamAccountName: 'kobalt' }));
        }
        if (url.endsWith('/graph/v1.0/me/drives')) {
          return proxyResponse(JSON.stringify({ value: [{ id: SPACE, driveType: 'personal' }] }));
        }
        if (init?.method === 'PROPFIND' && init.headers?.Depth === '0') {
          return proxyResponse('', { status: 404 });
        }
        if (init?.method === 'PROPFIND') {
          const rel = decodeURIComponent(url.replace(ROOT, ''));
          return proxyResponse(`<d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">
<d:response><d:href>/dav/spaces/storage-users-1$abc${rel}</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
</d:multistatus>`, { status: 207 });
        }
        if (init?.method === 'MKCOL') return proxyResponse('', { status: 201 });
        if (init?.method === 'PUT') { puts.push([url, init.body]); return proxyResponse('', { status: 201 }); }
        return proxyResponse('', { status: 500 });
      },
      'mailboxes.list': async () => mailboxes,
      'email.get': async () => ({ attachments }),
      'email.getAttachment': async () => ({ data: new Uint8Array(5).buffer, name: 'x.pdf', type: 'application/pdf', size: 5 }),
    },
  });
  if (archiveIncoming) {
    return api.storage.set(SETTINGS_KEY, { ...DEFAULT_SETTINGS, archiveIncoming: true }).then(() => ({ api, puts }));
  }
  return api.storage.set(SETTINGS_KEY, { ...DEFAULT_SETTINGS, archiveIncoming: false }).then(() => ({ api, puts }));
}

const summary = (over = {}) => ({
  id: 'e1',
  hasAttachment: true,
  mailboxIds: ['inbox'],
  keywords: [],
  accountId: 'account-1',
  ...over,
});

describe('incoming attachment archive', () => {
  it('copies received attachments into Attachments/<date>', async () => {
    const { api, puts } = await apiFor();
    await archiveIncoming(api, summary());
    const dir = uploadFolder('Attachments', 'date');
    expect(puts).toHaveLength(1);
    expect(puts[0][0]).toBe(`${ROOT}${dir}/x.pdf`);
    expect(puts[0][1].size).toBe(5);
    expect(api.calls('email.get')[0].args).toEqual(['e1', 'account-1']);
    expect(api.calls('email.getAttachment')[0].args).toEqual(['e1', 'b1', 'account-1']);
  });

  it('does not copy the same attachment twice', async () => {
    const { api, puts } = await apiFor();
    await archiveIncoming(api, summary());
    await archiveIncoming(api, summary());
    expect(puts).toHaveLength(1);
    expect(api.calls('email.getAttachment')).toHaveLength(1);
  });

  it('does nothing unless the user enabled it', async () => {
    const { api, puts } = await apiFor({ archiveIncoming: false });
    await archiveIncoming(api, summary());
    expect(api.calls('email.get')).toHaveLength(0);
    expect(puts).toHaveLength(0);
  });

  it('skips inline images, junk and trash', async () => {
    const { api: inline, puts: inlinePuts } = await apiFor({
      attachments: [{ blobId: 'b1', name: 'logo.png', type: 'image/png', size: 5, inline: true }],
    });
    await archiveIncoming(inline, summary());
    expect(inlinePuts).toHaveLength(0);

    const { api: junk, puts: junkPuts } = await apiFor();
    await archiveIncoming(junk, summary({ keywords: ['$junk'] }));
    expect(junk.calls('email.get')).toHaveLength(0);
    expect(junkPuts).toHaveLength(0);

    const { api: trash, puts: trashPuts } = await apiFor({ mailboxes: [{ id: 't1', role: 'trash' }] });
    await archiveIncoming(trash, summary({ mailboxIds: ['t1'] }));
    expect(trash.calls('email.get')).toHaveLength(0);
    expect(trashPuts).toHaveLength(0);
  });

  it('skips files over the 25 MB attachment-read limit', async () => {
    const { api, puts } = await apiFor({
      attachments: [{ blobId: 'b1', name: 'big.bin', type: 'application/octet-stream', size: 26 * 1024 * 1024, inline: false }],
    });
    await archiveIncoming(api, summary());
    expect(api.calls('email.getAttachment')).toHaveLength(0);
    expect(puts).toHaveLength(0);
  });
});
