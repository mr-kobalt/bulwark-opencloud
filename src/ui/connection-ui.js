// The connection state and what the user sees about it, shared by every slot.

import { createElement as h, useCallback, useEffect, useRef, useState } from 'react';
import {
  Button, EmptyState, Loading, Row, Section, SettingRow, Spinner, Stack, Text,
} from '@plugin-host/ui';
import { adminServer, approveServer, disconnect, getConnection } from '../lib/connection.js';
import { NcError, errorText, needsSignIn } from '../lib/errors.js';
import { hostOf } from '../lib/format.js';
import { connectedText } from '../lib/account.js';

/**
 * status: loading | connecting | disconnected | connected | expired | error
 */
export function useConnection(api) {
  const [state, setState] = useState({ status: 'loading' });
  const mounted = useRef(true);

  const set = (next) => { if (mounted.current) setState(next); };

  const refresh = useCallback(async () => {
    let fixed = null;
    try {
      fixed = await adminServer(api);
      const conn = await getConnection(api, { fixedServer: fixed });
      set(conn ? { status: 'connected', conn, fixed } : { status: 'disconnected', fixed });
      return conn;
    } catch (err) {
      if (err instanceof NcError && err.code === 'wrong_server') set({ status: 'disconnected', fixed, error: err });
      else if (needsSignIn(err)) set({ status: 'expired', fixed, error: err });
      else set({ status: 'error', fixed, error: err });
      return null;
    }
  }, [api]);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => { mounted.current = false; };
  }, [refresh]);

  const connect = useCallback(async ({ suggestedServer } = {}) => {
    const fixed = await adminServer(api);
    set({ status: 'connecting', fixed });
    try {
      const origin = await approveServer(api, {
        fixedServer: fixed,
        suggestedServer: suggestedServer ?? state.conn?.origin,
        suggestedUsername: state.conn?.username,
      });
      if (!origin) { await refresh(); return null; }
      const conn = await getConnection(api, { fixedServer: fixed });
      if (!conn) throw new NcError('not_connected');
      set({ status: 'connected', fixed, conn });
      api.toast.success(api.i18n.t('connect.done', { host: hostOf(conn.origin) }));
      return conn;
    } catch (err) {
      if (err instanceof NcError && err.code === 'cancelled') { await refresh(); return null; }
      set({ status: 'error', fixed, error: err });
      return null;
    }
  }, [api, refresh, state.conn]);

  const signOut = useCallback(async () => {
    try {
      await disconnect(api);
    } catch (err) {
      api.toast.error(errorText(api.i18n.t, err));
    }
    await refresh();
  }, [api, refresh]);

  /**
   * Replace the account. The connect dialog saves the new token only when
   * the user submits it, so cancelling keeps the existing connection.
   */
  const switchAccount = useCallback(async () => {
    return connect({ suggestedServer: state.conn?.origin });
  }, [connect, state.conn]);

  /** Call with any error from an OpenCloud request: switches to "expired" when the token stopped working. */
  const report = useCallback((err) => {
    if (needsSignIn(err)) set({ status: 'expired', fixed: state.fixed, error: err });
  }, [state.fixed]);

  return { ...state, refresh, connect, signOut, switchAccount, report };
}

/** Title and text for a connection that isn't usable (yet). */
export function connectionMessage(t, c) {
  const fixedHost = c.fixed ? hostOf(c.fixed) : '';
  if (c.status === 'loading') return { icon: 'cloud', title: t('connect.checking') };
  if (c.status === 'connecting') return { icon: 'cloud', title: t('connect.connecting') };
  if (c.status === 'expired') return { icon: 'lock', title: t('connect.expiredTitle'), text: t('connect.expired') };
  if (c.status === 'error') return { icon: 'alert-triangle', title: t('error.unknown'), text: errorText(t, c.error) };
  const intro = c.error?.code === 'wrong_server' ? t('error.wrong_server_host', { host: fixedHost }) : t('connect.introToken');
  const server = fixedHost ? ` ${t('connect.server', { host: fixedHost })}` : '';
  return { icon: 'cloud', title: t('connect.title'), text: `${intro}${server}` };
}

/** The main button for a connection that isn't usable, or null. */
export function connectLabel(t, c) {
  if (c.status === 'disconnected' || c.status === 'error') return t('connect.button');
  if (c.status === 'expired') return t('connect.again');
  return null;
}

/**
 * The not-connected states as the Files app's empty state, for the page
 * and dialog bodies. With `actions: false` the buttons go elsewhere (a
 * dialog's footer).
 */
export function ConnectionEmpty({ api, connection, actions = true, compact = false }) {
  const t = api.i18n.t;
  const c = connection;
  if (c.status === 'loading' || c.status === 'connecting') {
    return h(Loading, { label: c.status === 'connecting' ? t('connect.connecting') : t('connect.checking') });
  }
  const m = connectionMessage(t, c);
  const label = connectLabel(t, c);
  const buttons = actions && label
    ? h(Button, { icon: 'cloud', onClick: () => void c.connect() }, label)
    : null;
  return h(EmptyState, { icon: m.icon, title: m.title, description: m.text, actions: buttons, compact });
}

/** The account as Settings shows it: Section and SettingRows, like the app's settings. */
export function ConnectionSettings({ api, connection }) {
  const t = api.i18n.t;
  const c = connection;
  let row;
  if (c.status === 'connected') {
    row = h(SettingRow, { label: connectedText(t, c.conn), description: t('connect.accountHintToken') },
      h(Row, { gap: 2 },
        h(Button, { variant: 'secondary', onClick: () => void c.switchAccount() }, t('connect.switch')),
        h(Button, { variant: 'secondary', onClick: () => void c.signOut() }, t('connect.disconnect'))));
  } else if (c.status === 'loading' || c.status === 'connecting') {
    row = h(SettingRow, { label: connectionMessage(t, c).title }, h(Spinner, {}));
  } else {
    const m = connectionMessage(t, c);
    row = h(SettingRow, { label: m.title, description: m.text },
      h(Button, { onClick: () => void c.connect() }, connectLabel(t, c)));
  }
  return h(Stack, { gap: 4 },
    h(Section, { title: t('settings.title'), description: t('settings.privacyOpenCloud') }, row),
    h(Section, { title: t('connect.howtoTitle') },
      h(Stack, { gap: 2 },
        h(Text, { tone: 'muted', size: 'xs' }, t('connect.howtoUsername')),
        h(Text, { tone: 'muted', size: 'xs' }, t('connect.howtoToken')),
        h(Text, { tone: 'muted', size: 'xs' }, t('connect.howtoDialog')))));
}
