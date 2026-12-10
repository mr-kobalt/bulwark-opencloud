import { describe, it, expect } from 'vitest';
import { fakeApi, proxyResponse } from '../test-utils/fake-api.mjs';
import { adminServer, approveServer, getConnection, disconnect } from '../src/lib/connection.js';

const ORIGIN = 'https://cloud.example.com';

describe('connecting an OpenCloud account through the proxy', () => {
  it('reads the server the admin fixed', async () => {
    const api = fakeApi({ handlers: { 'config.get': async () => ({ serverUrl: 'cloud.example.com/opencloud/' }) } });
    expect(await adminServer(api)).toBe(ORIGIN);
    const none = fakeApi({ handlers: { 'config.get': async () => { throw new Error('no'); } } });
    expect(await adminServer(none)).toBeNull();
  });

  it('asks the host for the user id and app token in password mode', async () => {
    const api = fakeApi({ handlers: { 'proxy.connect': async () => ({ connected: true, origin: ORIGIN }) } });
    expect(await approveServer(api, { fixedServer: ORIGIN })).toBe(ORIGIN);
    expect(api.calls('proxy.connect')[0].args).toEqual(['opencloud', { mode: 'password', server: ORIGIN }]);
  });

  it('returns null when the user cancels the host dialog', async () => {
    const api = fakeApi({ handlers: { 'proxy.connect': async () => ({ connected: false }) } });
    expect(await approveServer(api, {})).toBeNull();
  });

  it('refuses and forgets a server other than the fixed one', async () => {
    const api = fakeApi({ handlers: {
      'proxy.connect': async () => ({ connected: true, origin: 'https://evil.example' }),
      'proxy.disconnect': async () => true,
    } });
    await expect(approveServer(api, { fixedServer: ORIGIN })).rejects.toMatchObject({ code: 'wrong_server' });
    expect(api.calls('proxy.disconnect')).toHaveLength(1);
  });
});

describe('the connection', () => {
  const account = { credentialId: 'opencloud', origin: ORIGIN, username: 'user-uuid', connected: true };

  function graphApi({ me = { id: 'user-uuid', displayName: 'Alice Example', onPremisesSamAccountName: 'alice' }, drives = { value: [{ id: 'storage-users-1$abc', driveType: 'personal' }] }, status = 200 } = {}) {
    return fakeApi({ handlers: {
      'proxy.accounts': async () => [account],
      'proxy.fetch': async (cred, url) => {
        if (status !== 200) return proxyResponse('', { status });
        if (url.endsWith('/graph/v1.0/me')) return proxyResponse(JSON.stringify(me));
        if (url.endsWith('/graph/v1.0/me/drives')) return proxyResponse(JSON.stringify(drives));
        return proxyResponse('', { status: 404 });
      },
    } });
  }

  it('is null without a connected account', async () => {
    const api = fakeApi({ handlers: { 'proxy.accounts': async () => [{ ...account, connected: false }] } });
    expect(await getConnection(api, { fixedServer: null })).toBeNull();
  });

  it('looks up the user and personal drive once and caches both', async () => {
    const api = graphApi();
    const conn = await getConnection(api, { fixedServer: null });
    expect(conn).toEqual({
      origin: ORIGIN,
      username: 'user-uuid',
      userId: 'alice',
      displayName: 'Alice Example',
      spaceId: 'storage-users-1$abc',
    });
    expect(api.calls('proxy.fetch').map((c) => c.args[1])).toEqual([
      `${ORIGIN}/graph/v1.0/me`,
      `${ORIGIN}/graph/v1.0/me/drives`,
    ]);
    await getConnection(api, { fixedServer: null });
    expect(api.calls('proxy.fetch')).toHaveLength(2);
  });

  it('reports an expired app token', async () => {
    const api = graphApi({ status: 401 });
    await expect(getConnection(api, { fixedServer: null })).rejects.toMatchObject({ code: 'auth' });
  });

  it('refuses an account without a user id', async () => {
    const api = fakeApi({ handlers: { 'proxy.accounts': async () => [{ ...account, username: '' }] } });
    await expect(getConnection(api, { fixedServer: null })).rejects.toMatchObject({ code: 'auth' });
  });

  it('does not use an account for another server than the fixed one', async () => {
    const api = fakeApi({ handlers: { 'proxy.accounts': async () => [account] } });
    await expect(getConnection(api, { fixedServer: 'https://other.example' })).rejects.toMatchObject({ code: 'wrong_server' });
  });

  it('forgets the token locally when disconnecting', async () => {
    const api = fakeApi({ handlers: {
      'proxy.accounts': async () => [account],
      'proxy.disconnect': async () => true,
    } });
    await disconnect(api);
    expect(api.calls('proxy.fetch')).toHaveLength(0);
    expect(api.calls('proxy.disconnect')).toHaveLength(1);
  });
});
