// Connecting an OpenCloud account through the secret proxy: the host's
// dialog asks for the OpenCloud user id and an App Token, and the proxy
// stores the token without the plugin ever seeing it.

import { CREDENTIAL, graph } from './client.js';
import { NcError } from './errors.js';
import { originOf } from './paths.js';

/**
 * The server the administrator fixed (configSchema serverUrl), as an origin,
 * or null. api.config.get returns the plugin's non-secret admin settings
 * without the admin:config permission.
 */
export async function adminServer(api) {
  try {
    const config = await api.config.get();
    return originOf(config?.serverUrl) ?? null;
  } catch {
    return null;
  }
}

/** The stored account for this plugin, connected or not, or null. */
export async function storedAccount(api) {
  let list;
  try {
    list = await api.proxy.accounts();
  } catch {
    return null;
  }
  const account = Array.isArray(list) ? list.find((a) => a.credentialId === CREDENTIAL) : null;
  return account ?? null;
}

function userKey(origin, username) {
  return `user:${origin}:${username ?? ''}`;
}

/**
 * The connection to use, or null when there is none. Throws NcError
 * "wrong_server" when the account is for a server other than the one the
 * administrator fixed, and the errors of the user lookup.
 */
export async function getConnection(api, { fixedServer } = {}) {
  const account = await storedAccount(api);
  if (!account || !account.connected) return null;
  const fixed = fixedServer === undefined ? await adminServer(api) : fixedServer;
  if (fixed && account.origin !== fixed) throw new NcError('wrong_server');
  if (!account.username) throw new NcError('auth', { detail: 'OpenCloud username missing' });

  const key = userKey(account.origin, account.username);
  const cached = await api.storage.get(key);
  if (cached && typeof cached.spaceId === 'string' && cached.spaceId) {
    return {
      origin: account.origin,
      username: account.username,
      userId: cached.userId ?? account.username,
      displayName: cached.displayName ?? '',
      spaceId: cached.spaceId,
    };
  }

  const me = await graph(api, account.origin, '/graph/v1.0/me');
  const drives = await graph(api, account.origin, '/graph/v1.0/me/drives');
  const personal = Array.isArray(drives?.value)
    ? (drives.value.find((d) => d?.driveType === 'personal') ?? drives.value[0])
    : null;
  if (!me?.id || !personal?.id) throw new NcError('bad_answer', { detail: 'OpenCloud user or drive' });

  const conn = {
    origin: account.origin,
    username: account.username,
    userId: me.onPremisesSamAccountName || me.id,
    displayName: typeof me.displayName === 'string' ? me.displayName : '',
    spaceId: personal.id,
  };
  await api.storage.set(key, conn);
  return conn;
}

/**
 * Step 1: the host's dialog, where the user enters the OpenCloud user id and
 * an App Token. Returns the approved origin, or null when they cancelled.
 */
export async function approveServer(api, { fixedServer, suggestedServer, suggestedUsername } = {}) {
  const server = fixedServer || suggestedServer || undefined;
  const result = await api.proxy.connect(CREDENTIAL, {
    mode: 'password',
    ...(server ? { server } : {}),
    ...(suggestedUsername ? { username: suggestedUsername } : {}),
  });
  if (!result?.connected) return null;
  const origin = result?.origin ? originOf(result.origin) : null;
  if (!origin) return null;
  if (fixedServer && origin !== fixedServer) {
    await api.proxy.disconnect(CREDENTIAL).catch(() => {});
    throw new NcError('wrong_server');
  }
  return origin;
}

/**
 * Forget the account here. OpenCloud app tokens cannot be revoked with the
 * token itself; delete it in OpenCloud Settings > App Tokens to revoke it.
 */
export async function disconnect(api) {
  const account = await storedAccount(api);
  if (account) await api.storage.remove(userKey(account.origin, account.username)).catch(() => {});
  await api.proxy.disconnect(CREDENTIAL);
}
