// @vitest-environment jsdom
// The connected account is named as an OpenCloud account (display name and
// login), so it can't be taken for the mail account, and can be switched.
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { fakeApi, proxyResponse } from '../test-utils/fake-api.mjs';
import { accountName, connectedText } from '../src/lib/account.js';
import { setApi } from '../src/lib/host.js';
import { SETTINGS_KEY } from '../src/lib/settings.js';
import { SettingsSection } from '../src/ui/settings-section.js';
import manifest from '../manifest.json' with { type: 'json' };

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
afterEach(cleanup);

const ORIGIN = 'http://localhost:18080';

describe('naming the OpenCloud account', () => {
  it('shows the display name with the login when they differ', () => {
    expect(accountName({ displayName: 'Alice Example', userId: 'alice' })).toBe('Alice Example (alice)');
  });

  it('shows one of them when they are the same or one is missing', () => {
    expect(accountName({ displayName: 'admin', userId: 'admin' })).toBe('admin');
    expect(accountName({ displayName: 'Admin', userId: 'admin' })).toBe('Admin');
    expect(accountName({ displayName: '', userId: 'admin' })).toBe('admin');
    expect(accountName({ displayName: '', userId: '', username: 'bob@example.org' })).toBe('bob@example.org');
  });

  it('says it is the OpenCloud account and where', () => {
    const t = fakeApi({ translations: manifest.locales }).i18n.t;
    expect(connectedText(t, { origin: ORIGIN, displayName: 'Alice Example', userId: 'alice' }))
      .toBe('Connected to OpenCloud at localhost:18080 as Alice Example (alice).');
  });
});

describe('the settings section', () => {
  function makeApi() {
    let connected = true;
    const api = fakeApi({
      translations: manifest.locales,
      handlers: {
        'config.get': async () => ({ serverUrl: ORIGIN }),
        'proxy.accounts': async () => [{ credentialId: 'opencloud', origin: ORIGIN, username: 'kobalt', connected }],
        'proxy.fetch': async (id, url) => {
          if (url.endsWith('/graph/v1.0/me')) {
            return proxyResponse(JSON.stringify({ id: 'kobalt', displayName: 'admin', onPremisesSamAccountName: 'admin' }));
          }
          if (url.endsWith('/graph/v1.0/me/drives')) {
            return proxyResponse(JSON.stringify({ value: [{ id: 'storage-users-1$abc', driveType: 'personal' }] }));
          }
          return proxyResponse('{}');
        },
        'proxy.disconnect': async () => { connected = false; return true; },
        // The user cancels the host's connect dialog: the old account stays.
        'proxy.connect': async () => ({ connected: false }),
      },
    });
    setApi(api);
    return api;
  }

  it('names the OpenCloud account with a hint and offers another account', async () => {
    const api = makeApi();
    await act(async () => { render(React.createElement(SettingsSection)); });
    await screen.findByText('Connected to OpenCloud at localhost:18080 as admin.');
    expect(screen.getByText(/This is the OpenCloud account that owns the app token/)).toBeTruthy();

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Use another OpenCloud account' })); });
    // The dialog opens without disconnecting; cancelling keeps the account.
    expect(api.calls('proxy.disconnect')).toHaveLength(0);
    expect(api.calls('proxy.connect')[0].args).toEqual(['opencloud', { mode: 'password', server: ORIGIN, username: 'kobalt' }]);
    await screen.findByText('Connected to OpenCloud at localhost:18080 as admin.');
    expect(screen.getByRole('button', { name: 'Use another OpenCloud account' })).toBeTruthy();
  });

  it('shows the plugin options on the plugin page', async () => {
    const api = makeApi();
    await act(async () => { render(React.createElement(SettingsSection)); });
    await screen.findByText('OpenCloud settings');
    expect(screen.getByText('Keep a copy of attachments in OpenCloud')).toBeTruthy();
    expect(screen.getByDisplayValue('Attachments')).toBeTruthy();

    const folder = screen.getByDisplayValue('Attachments');
    fireEvent.change(folder, { target: { value: 'Mail copies' } });
    await vi.waitFor(async () => {
      expect(await api.storage.get(SETTINGS_KEY)).toMatchObject({ archiveFolder: 'Mail copies' });
    });
  });
});
