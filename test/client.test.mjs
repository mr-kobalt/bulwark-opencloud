import { describe, it, expect } from 'vitest';
import { fakeApi, proxyResponse } from '../test-utils/fake-api.mjs';
import { createClient, localPassword, BUFFERED_LIMIT } from '../src/lib/client.js';

const SPACE = 'storage-users-1$abc';
const conn = { origin: 'https://c.example', spaceId: SPACE };
const ROOT = `https://c.example/dav/spaces/${encodeURIComponent(SPACE)}`;
const LIST = `<d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">
<d:response><d:href>/dav/spaces/storage-users-1$abc/Docs/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype><oc:name>Docs</oc:name></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
<d:response><d:href>/dav/spaces/storage-users-1$abc/Docs/b.txt</d:href><d:propstat><d:prop><d:getcontentlength>2</d:getcontentlength><d:resourcetype/><oc:name>b.txt</oc:name><oc:fileid>storage-users-1$abc!b</oc:fileid></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
<d:response><d:href>/dav/spaces/storage-users-1$abc/Docs/Sub/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype><oc:name>Sub</oc:name></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
</d:multistatus>`;

const STAT = `<d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">
<d:response><d:href>/dav/spaces/storage-users-1$abc/Docs/b.txt</d:href><d:propstat><d:prop><d:getcontentlength>2</d:getcontentlength><d:resourcetype/><oc:name>b.txt</oc:name><oc:fileid>storage-users-1$abc!b</oc:fileid></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
</d:multistatus>`;

function api(handler) {
  return fakeApi({ handlers: { 'proxy.fetch': handler } });
}

describe('the OpenCloud client', () => {
  it('lists a folder with PROPFIND depth 1, without the folder itself, folders first', async () => {
    const a = api(async () => proxyResponse(LIST, { status: 207 }));
    const entries = await createClient(a, conn).list('/Docs');
    expect(entries.map((e) => e.name)).toEqual(['Sub', 'b.txt']);
    const [cred, url, init] = a.calls('proxy.fetch')[0].args;
    expect(cred).toBe('opencloud');
    expect(url).toBe(`${ROOT}/Docs/`);
    expect(init.method).toBe('PROPFIND');
    expect(init.headers.Depth).toBe('1');
  });

  it('searches by name and lists recent files with REPORT', async () => {
    const a = api(async () => proxyResponse(LIST, { status: 207 }));
    const client = createClient(a, conn);
    expect(await client.search('  ')).toEqual([]);
    expect(a.calls('proxy.fetch')).toHaveLength(0);
    await client.search('rep');
    await client.recent();
    const [first, second] = a.calls('proxy.fetch').map((c) => c.args);
    expect(first[1]).toBe(`${ROOT}/`);
    expect(first[2].method).toBe('REPORT');
    expect(first[2].body).toContain('<oc:pattern>name:"*rep*"</oc:pattern>');
    expect(second[2].body).toContain('<oc:pattern>name:*</oc:pattern>');
  });

  it('sorts recent results by modification time', async () => {
    const xml = LIST.replaceAll('</oc:name>', '</oc:name><d:getlastmodified>Wed, 14 Oct 2026 02:37:30 GMT</d:getlastmodified>');
    const a = api(async () => proxyResponse(xml, { status: 207 }));
    const entries = await createClient(a, conn).recent();
    expect(entries.map((e) => e.name)).toEqual(['b.txt']);
  });

  it('creates a public read-only link with password and expiry', async () => {
    const a = api(async (cred, url) => {
      if (url.endsWith('/createLink')) {
        return proxyResponse(JSON.stringify({ id: '7', link: { webUrl: 'https://c.example/s/xyz' } }));
      }
      return proxyResponse(STAT, { status: 207 });
    });
    const share = await createClient(a, conn).share('/Docs/b.txt', { password: 'pw', expireDate: '2026-11-01' });
    expect(share).toMatchObject({ id: '7', url: 'https://c.example/s/xyz', password: 'pw', expireDate: '2026-11-01', name: 'b.txt' });
    const [, url, init] = a.calls('proxy.fetch')[1].args;
    expect(url).toBe(`${ROOT.replace('/dav/spaces/', '/graph/v1beta1/drives/').replace(/\/$/, '')}/items/${encodeURIComponent('storage-users-1$abc!b')}/createLink`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ type: 'view', password: 'pw', expirationDateTime: '2026-11-01T23:59:59Z' });
  });

  it('generates a password when the share link has none', async () => {
    const bodies = [];
    const a = api(async (cred, url, init) => {
      if (url.endsWith('/createLink')) {
        bodies.push(JSON.parse(init.body));
        return proxyResponse(JSON.stringify({ id: '8', link: { webUrl: 'https://c.example/s/new' } }));
      }
      return proxyResponse(STAT, { status: 207 });
    });
    const share = await createClient(a, conn).share('/Docs/b.txt');
    expect(share.password).toHaveLength(20);
    expect(bodies[0].password).toBe(share.password);
    expect(bodies[0].expirationDateTime).toBeUndefined();
  });

  it('says plainly when sharing is not allowed', async () => {
    const a = api(async (cred, url) => {
      if (url.endsWith('/createLink')) return proxyResponse('<d:error><s:message>Public link sharing is disabled by the administrator</s:message></d:error>', { status: 403 });
      return proxyResponse(STAT, { status: 207 });
    });
    await expect(createClient(a, conn).share('/Docs/b.txt')).rejects.toMatchObject({ code: 'share_forbidden', detail: 'Public link sharing is disabled by the administrator' });
  });

  it('downloads small files in one piece and large ones as a stream', async () => {
    const small = api(async () => proxyResponse(new Uint8Array([1, 2, 3]).buffer));
    expect([...await createClient(small, conn).download({ path: '/a', size: 3 })]).toEqual([1, 2, 3]);
    expect(small.calls('proxy.fetch')[0].args[2].responseType).toBe('arraybuffer');

    const chunks = [new Uint8Array([1, 2]), new Uint8Array([3])];
    const big = api(async () => proxyResponse(new ReadableStream({ start(c) { for (const x of chunks) c.enqueue(x); c.close(); } })));
    const progress = [];
    const bytes = await createClient(big, conn).download({ path: '/big', size: BUFFERED_LIMIT + 1 }, { onProgress: (l) => progress.push(l) });
    expect([...bytes]).toEqual([1, 2, 3]);
    expect(progress).toEqual([2, 3]);
    expect(big.calls('proxy.fetch')[0].args[2].responseType).toBe('stream');
  });

  it('makes missing parent folders and accepts existing ones', async () => {
    const existing = new Set(['/A']);
    const a = api(async (cred, url, init) => {
      const path = decodeURIComponent(url.replace(ROOT, '')).replace(/\/$/, '');
      if (init.method === 'PROPFIND') return existing.has(path) ? proxyResponse(`<d:multistatus xmlns:d="DAV:"><d:response><d:href>/dav/spaces/storage-users-1$abc${path}/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`, { status: 207 }) : proxyResponse('', { status: 404 });
      if (init.method === 'MKCOL') { existing.add(path); return proxyResponse('', { status: 201 }); }
      return proxyResponse('', { status: 500 });
    });
    await createClient(a, conn).mkdirp('/A/B c/D');
    expect(a.calls('proxy.fetch').filter((c) => c.args[2].method === 'MKCOL').map((c) => c.args[1])).toEqual([
      `${ROOT}/A/B%20c/`,
      `${ROOT}/A/B%20c/D/`,
    ]);
  });

  it('makes a strong password itself', async () => {
    const a = api(async () => proxyResponse('', { status: 500 }));
    const pw = await createClient(a, conn).generatePassword();
    expect(pw).toHaveLength(20);
    expect(pw).toMatch(/[A-Z]/);
    expect(pw).toMatch(/[a-z]/);
    expect(pw).toMatch(/[0-9]/);
    expect(pw).toMatch(/[-_+!#]/);
    expect(localPassword(() => 0)).toHaveLength(20);
    expect(a.calls('proxy.fetch')).toHaveLength(0);
  });

  it('turns a full quota into a plain error', async () => {
    const a = api(async () => proxyResponse('<d:error xmlns:d="DAV:" xmlns:s="http://sabredav.org/ns"><s:message>Insufficient space</s:message></d:error>', { status: 507 }));
    await expect(createClient(a, conn).put('/x', new Uint8Array(1))).rejects.toMatchObject({ code: 'quota' });
  });

  it('uses the private link for opening a file in the web UI', () => {
    const client = createClient(api(async () => proxyResponse('')), conn);
    expect(client.webUrl({ fileId: 'storage-users-1$abc!b', privateLink: 'https://c.example/f/storage-users-1$abc%21b' }))
      .toBe('https://c.example/f/storage-users-1$abc%21b');
    expect(client.webUrl({ fileId: 'storage-users-1$abc!b' }))
      .toBe(`https://c.example/f/${encodeURIComponent('storage-users-1$abc!b')}`);
  });
});
