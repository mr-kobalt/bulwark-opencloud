import { describe, it, expect, vi } from 'vitest';
import { fakeApi, proxyResponse } from '../test-utils/fake-api.mjs';
import { archiveCopy, autoArchive, markFromCloud } from '../src/lib/archive.js';
import { uploadFolder } from '../src/lib/paths.js';
import manifest from '../manifest.json' with { type: 'json' };

const SPACE = 'storage-users-1$abc';
const ORIGIN = 'https://c.example';
const conn = { origin: ORIGIN, spaceId: SPACE };
const ROOT = `${ORIGIN}/dav/spaces/${encodeURIComponent(SPACE)}`;

function file(name = 'file.pdf', size = 5) {
  return {
    name,
    size,
    type: 'application/pdf',
    arrayBuffer: async () => new Uint8Array(size).fill(1).buffer,
  };
}

function apiFor({ settings = {}, upfiles = {}, fetchHandler } = {}) {
  return fakeApi({
    translations: manifest.locales,
    settings,
    handlers: {
      'proxy.accounts': async () => [{ credentialId: 'opencloud', origin: ORIGIN, username: 'user-uuid', connected: true }],
      'proxy.fetch': fetchHandler ?? (async (cred, url, init) => {
        if (url.endsWith('/graph/v1.0/me')) {
          return proxyResponse(JSON.stringify({ id: 'user-uuid', displayName: 'Alice', onPremisesSamAccountName: 'alice' }));
        }
        if (url.endsWith('/graph/v1.0/me/drives')) {
          return proxyResponse(JSON.stringify({ value: [{ id: SPACE, driveType: 'personal' }] }));
        }
        if (init?.method === 'PROPFIND' && init.headers?.Depth === '0') {
          return proxyResponse('', { status: 404 });
        }
        if (init?.method === 'PROPFIND') {
          return proxyResponse(`<d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">
<d:response><d:href>/dav/spaces/storage-users-1$abc/Attachments/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
</d:multistatus>`, { status: 207 });
        }
        if (init?.method === 'MKCOL') return proxyResponse('', { status: 201 });
        if (init?.method === 'PUT') return proxyResponse('', { status: 201 });
        return proxyResponse('', { status: 500 });
      }),
      'upfiles.get': async () => upfiles.file ?? file(),
      'toast.success': async () => {},
      'toast.error': async () => {},
      ...upfiles.handlers,
    },
  });
}

describe('archiving attachments in OpenCloud', () => {
  it('uploads a file to Attachments/<date>', async () => {
    const puts = [];
    const api = apiFor({ fetchHandler: async (cred, url, init) => {
      if (url.endsWith('/graph/v1.0/me')) return proxyResponse(JSON.stringify({ id: 'u', displayName: 'Alice', onPremisesSamAccountName: 'alice' }));
      if (url.endsWith('/graph/v1.0/me/drives')) return proxyResponse(JSON.stringify({ value: [{ id: SPACE, driveType: 'personal' }] }));
      if (init?.method === 'PROPFIND' && init.headers?.Depth === '0') return proxyResponse('', { status: 404 });
      if (init?.method === 'PROPFIND') return proxyResponse(`<d:multistatus xmlns:d="DAV:"><d:response><d:href>/dav/spaces/storage-users-1$abc/Attachments/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`, { status: 207 });
      if (init?.method === 'MKCOL') return proxyResponse('', { status: 201 });
      if (init?.method === 'PUT') { puts.push([url, init.body]); return proxyResponse('', { status: 201 }); }
      return proxyResponse('', { status: 500 });
    } });
    const dest = await archiveCopy(api, conn, file(), { archiveFolder: 'Attachments', archiveLayout: 'date' });
    const dir = uploadFolder('Attachments', 'date');
    expect(dest).toBe(`${dir}/file.pdf`);
    expect(puts).toHaveLength(1);
    expect(puts[0][0]).toBe(`${ROOT}${dir.replaceAll(' ', '%20')}/file.pdf`);
    expect(puts[0][1].size).toBe(5);
  });

  it('does not duplicate the same name and size', async () => {
    const dir = uploadFolder('Attachments', 'date');
    const api = apiFor({ fetchHandler: async (cred, url, init) => {
      if (url.endsWith('/graph/v1.0/me')) return proxyResponse(JSON.stringify({ id: 'u', displayName: 'Alice', onPremisesSamAccountName: 'alice' }));
      if (url.endsWith('/graph/v1.0/me/drives')) return proxyResponse(JSON.stringify({ value: [{ id: SPACE, driveType: 'personal' }] }));
      if (init?.method === 'PROPFIND' && init.headers?.Depth === '0') return proxyResponse('', { status: 404 });
      if (init?.method === 'PROPFIND') {
        const rel = decodeURIComponent(url.replace(ROOT, ''));
        return proxyResponse(`<d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">
<d:response><d:href>/dav/spaces/storage-users-1$abc${rel}</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
<d:response><d:href>/dav/spaces/storage-users-1$abc${rel}file.pdf</d:href><d:propstat><d:prop><d:resourcetype/><oc:name>file.pdf</oc:name><oc:size>5</oc:size></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
</d:multistatus>`, { status: 207 });
      }
      if (init?.method === 'MKCOL') return proxyResponse('', { status: 201 });
      return proxyResponse('', { status: 201 });
    } });
    const dest = await archiveCopy(api, conn, file(), { archiveFolder: 'Attachments', archiveLayout: 'date' });
    expect(dest).toBe(`${dir}/file.pdf`);
    expect(api.calls('proxy.fetch').filter((c) => c.args[2]?.method === 'PUT')).toHaveLength(0);
  });

  it('takes the staged file id the composer passes and finishes before returning', async () => {
    const puts = [];
    const api = apiFor({ fetchHandler: async (cred, url, init) => {
      if (url.endsWith('/graph/v1.0/me')) return proxyResponse(JSON.stringify({ id: 'u', displayName: 'Alice', onPremisesSamAccountName: 'alice' }));
      if (url.endsWith('/graph/v1.0/me/drives')) return proxyResponse(JSON.stringify({ value: [{ id: SPACE, driveType: 'personal' }] }));
      if (init?.method === 'PROPFIND' && init.headers?.Depth === '0') return proxyResponse('', { status: 404 });
      if (init?.method === 'PROPFIND') return proxyResponse(`<d:multistatus xmlns:d="DAV:"><d:response><d:href>/dav/spaces/storage-users-1$abc/Attachments/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`, { status: 207 });
      if (init?.method === 'MKCOL') return proxyResponse('', { status: 201 });
      if (init?.method === 'PUT') { puts.push([url, init.body]); return proxyResponse('', { status: 201 }); }
      return proxyResponse('', { status: 500 });
    } });

    const result = await autoArchive(api, 'staged-1');

    expect(result).toBeUndefined();
    expect(api.calls('upfiles.get')[0].args).toEqual(['staged-1']);
    // Awaited: the copy must be finished before the composer deletes its
    // staged file, or the upload is cancelled mid-transfer.
    expect(puts).toHaveLength(1);
    expect(puts[0][1].size).toBe(5);
    expect(api.calls('toast.success')).toHaveLength(1);
    expect(api.calls('toast.success')[0].args[0]).toContain('Copied file.pdf to OpenCloud');
  });

  it('skips files that were just attached from OpenCloud', async () => {
    const api = apiFor();
    await markFromCloud(api, { name: 'file.pdf', size: 5 });
    await autoArchive(api, { fileId: 'f1' });
    await new Promise((r) => setTimeout(r, 20));
    expect(api.calls('toast.success')).toHaveLength(0);
    expect(api.calls('proxy.fetch')).toHaveLength(0);
  });

  it('does nothing when automatic copies are turned off', async () => {
    const api = apiFor({ settings: { archiveAttachments: false } });
    expect(await autoArchive(api, { fileId: 'f1' })).toBeUndefined();
    await new Promise((r) => setTimeout(r, 20));
    expect(api.calls('upfiles.get')).toHaveLength(0);
  });

  it('reports a failed copy without throwing', async () => {
    const api = apiFor({ fetchHandler: async (cred, url, init) => {
      if (url.endsWith('/graph/v1.0/me')) return proxyResponse(JSON.stringify({ id: 'u', displayName: 'Alice', onPremisesSamAccountName: 'alice' }));
      if (url.endsWith('/graph/v1.0/me/drives')) return proxyResponse(JSON.stringify({ value: [{ id: SPACE, driveType: 'personal' }] }));
      if (init?.method === 'PROPFIND' && init.headers?.Depth === '0') return proxyResponse('', { status: 404 });
      if (init?.method === 'PROPFIND') return proxyResponse('', { status: 507 });
      return proxyResponse('', { status: 500 });
    } });
    await autoArchive(api, { fileId: 'f1' });
    await vi.waitFor(() => expect(api.calls('toast.error')).toHaveLength(1));
    expect(api.calls('toast.error')[0].args[0]).toContain("Couldn't copy file.pdf to OpenCloud");
  });
});
