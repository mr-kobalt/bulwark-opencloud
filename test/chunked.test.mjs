import { describe, it, expect } from 'vitest';
import { fakeApi, proxyResponse } from '../test-utils/fake-api.mjs';
import { uploadFile, discardUpload, resumeKey, UPLOADS_KEY } from '../src/lib/chunked.js';

const SPACE = 'storage-users-1$abc';
const conn = { origin: 'https://c.example', spaceId: SPACE };
const BASE = 'https://c.example/dav/spaces/storage-users-1%24abc/Up/big.bin';

function file(size, name = 'big.bin') {
  const blob = new Blob([new Uint8Array(size)]);
  return Object.assign(blob, { name, lastModified: 1 });
}

/** An OpenCloud that records old-chunking uploads. `failOn(method, url)` can make one request fail. */
function server({ failOn } = {}) {
  const transfers = new Map(); // id -> Map(index -> size)
  const files = new Map();
  const log = [];
  const handler = async (cred, url, init) => {
    const method = init.method;
    log.push(`${method} ${url.replace('https://c.example/dav/spaces/storage-users-1%24abc', 'F')}`);
    if (failOn) {
      const fail = failOn(method, url);
      if (fail) return fail;
    }
    if (method === 'PUT') {
      const m = url.match(/-chunking-([a-z0-9]+)-(\d+)-(\d+)$/);
      if (!m) {
        files.set(url, init.body.size);
        init.onProgress?.(init.body.size, init.body.size);
        return proxyResponse('', { status: 201 });
      }
      const [, id, , index] = m;
      if (!transfers.has(id)) transfers.set(id, new Map());
      transfers.get(id).set(Number(index), init.body.size);
      init.onProgress?.(init.body.size, init.body.size);
      const total = [...transfers.get(id).values()].reduce((a, b) => a + b, 0);
      files.set(url.replace(/-chunking-[a-z0-9]+-\d+-\d+$/, ''), total);
      return proxyResponse('', { status: 201 });
    }
    return proxyResponse('', { status: 500 });
  };
  return { handler, transfers, files, log };
}

describe('uploading to OpenCloud', () => {
  it('sends a small file in one PUT', async () => {
    const s = server();
    const api = fakeApi({ handlers: { 'proxy.fetch': s.handler } });
    const res = await uploadFile(api, conn, file(5), '/Up/big.bin', { chunkSize: 10 });
    expect(res).toEqual({ path: '/Up/big.bin', chunked: false, resumed: false });
    expect(s.log).toEqual(['PUT F/Up/big.bin']);
  });

  it('sends a copy of a picked file, not the File itself (#57)', async () => {
    const bodies = [];
    const api = fakeApi({ handlers: { 'proxy.fetch': async (cred, url, init) => { bodies.push(init.body); return proxyResponse('', { status: 201 }); } } });
    const picked = new File([new Uint8Array([1, 2, 3, 4, 5])], 'shot.png', { type: 'image/png', lastModified: 1 });
    await uploadFile(api, conn, picked, '/Up/shot.png', { chunkSize: 10 });
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toBeInstanceOf(Blob);
    expect(bodies[0]).not.toBeInstanceOf(File);
    expect(bodies[0].type).toBe('image/png');
    expect([...new Uint8Array(await bodies[0].arrayBuffer())]).toEqual([1, 2, 3, 4, 5]);
  });

  it('sends a large file as numbered old-chunking parts', async () => {
    const s = server();
    const api = fakeApi({ handlers: { 'proxy.fetch': s.handler } });
    const progress = [];
    const res = await uploadFile(api, conn, file(25), '/Up/big.bin', { chunkSize: 10, onProgress: (l, t) => progress.push(`${l}/${t}`) });
    expect(res.chunked).toBe(true);
    const urls = s.log.map((l) => l.replace(/-chunking-[a-z0-9]+-/, '-chunking-ID-'));
    expect(urls).toEqual([
      'PUT F/Up/big.bin-chunking-ID-3-0',
      'PUT F/Up/big.bin-chunking-ID-3-1',
      'PUT F/Up/big.bin-chunking-ID-3-2',
    ]);
    expect(s.files.get(BASE)).toBe(25);
    expect(progress.at(-1)).toBe('25/25');
    expect(progress).toContain('20/25');
    const loaded = progress.map((p) => Number(p.split('/')[0]));
    expect(loaded).toEqual([...loaded].sort((a, b) => a - b));
    expect(await api.storage.get(UPLOADS_KEY)).toEqual({});
  });

  it('keeps the transfer id after a failure and resumes it', async () => {
    let failing = true;
    const s = server({ failOn: (method, url) => (failing && method === 'PUT' && url.endsWith('-3-1') ? proxyResponse('', { status: 507 }) : null) });
    const api = fakeApi({ handlers: { 'proxy.fetch': s.handler } });
    const f = file(25);
    await expect(uploadFile(api, conn, f, '/Up/big.bin', { chunkSize: 10 })).rejects.toMatchObject({ code: 'quota' });
    expect(Object.keys(await api.storage.get(UPLOADS_KEY))).toEqual([resumeKey('/Up/big.bin', f)]);

    failing = false;
    s.log.length = 0;
    const res = await uploadFile(api, conn, f, '/Up/big.bin', { chunkSize: 10 });
    expect(res.resumed).toBe(true);
    expect(s.log).toHaveLength(3);
    expect(s.files.get(BASE)).toBe(25);
  });

  it('reuses a saved transfer id on a later attempt', async () => {
    const s = server();
    const api = fakeApi({ handlers: { 'proxy.fetch': s.handler } });
    const f = file(25);
    await api.storage.set(UPLOADS_KEY, { [resumeKey('/Up/big.bin', f)]: { id: 'chunking-saved', total: 3, chunkSize: 10 } });
    const res = await uploadFile(api, conn, f, '/Up/big.bin', { chunkSize: 10 });
    expect(res.resumed).toBe(true);
    expect(s.log[0]).toMatch(/-chunking-saved-3-0$/);
  });

  it('retries a chunk after a network hiccup, but not after a full quota', async () => {
    let fails = 1;
    const s = server({ failOn: (method, url) => (method === 'PUT' && url.endsWith('-3-0') && fails-- > 0 ? proxyResponse('', { status: 502, proxyError: 'unreachable' }) : null) });
    const api = fakeApi({ handlers: { 'proxy.fetch': s.handler } });
    await uploadFile(api, conn, file(25), '/Up/big.bin', { chunkSize: 10, wait: async () => {} });
    expect(s.log.filter((l) => l.endsWith('-3-0'))).toHaveLength(2);
  });

  it('stops between chunks when cancelled and keeps the transfer id', async () => {
    const ctrl = new AbortController();
    const s = server();
    const api = fakeApi({ handlers: { 'proxy.fetch': s.handler } });
    let seen = 0;
    const onProgress = (loaded) => { if (loaded >= 10 && ++seen === 2) ctrl.abort(); };
    await expect(uploadFile(api, conn, file(25), '/Up/big.bin', { chunkSize: 10, signal: ctrl.signal, onProgress })).rejects.toMatchObject({ code: 'cancelled' });
    expect(s.log.some((l) => l.endsWith('-3-1'))).toBe(false);
    expect(Object.keys(await api.storage.get(UPLOADS_KEY))).toHaveLength(1);
  });

  it('can throw an unfinished upload away', async () => {
    const api = fakeApi({});
    const f = file(25);
    await api.storage.set(UPLOADS_KEY, { [resumeKey('/Up/big.bin', f)]: { id: 'chunking-x', total: 3, chunkSize: 10 } });
    expect(await discardUpload(api, conn, f, '/Up/big.bin')).toBe(true);
    expect(await api.storage.get(UPLOADS_KEY)).toEqual({});
    expect(await discardUpload(api, conn, f, '/Up/big.bin')).toBe(false);
  });
});
