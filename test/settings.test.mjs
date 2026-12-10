import { describe, it, expect } from 'vitest';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { DEFAULT_SETTINGS, loadPluginSettings, savePluginSettings, SETTINGS_KEY } from '../src/lib/settings.js';

describe('plugin settings', () => {
  it('starts with the OpenCloud defaults', async () => {
    const api = fakeApi();
    expect(await loadPluginSettings(api)).toEqual(DEFAULT_SETTINGS);
  });

  it('migrates legacy host settings and then prefers storage', async () => {
    const api = fakeApi({
      settings: {
        archiveAttachments: false,
        archiveFolder: 'Old mail',
        archiveLayout: 'flat',
        archiveNotify: false,
        expiryDays: 0,
      },
    });
    expect(await loadPluginSettings(api)).toMatchObject({
      archiveAttachments: false,
      archiveFolder: 'Old mail',
      archiveLayout: 'flat',
      archiveNotify: false,
      expiryDays: 0,
    });

    await api.storage.set(SETTINGS_KEY, {
      archiveAttachments: true,
      archiveFolder: 'New mail',
      archiveLayout: 'date',
      archiveNotify: true,
      expiryDays: 0,
    });
    expect(await loadPluginSettings(api)).toMatchObject({
      archiveAttachments: true,
      archiveFolder: 'New mail',
      archiveLayout: 'date',
      archiveNotify: true,
      expiryDays: 0,
    });
  });

  it('normalizes values and saves them', async () => {
    const api = fakeApi({ settings: { archiveLayout: 'bad', archiveFolder: '   ', expiryDays: 999 } });
    expect(await loadPluginSettings(api)).toMatchObject({ archiveLayout: 'date', archiveFolder: 'Attachments', expiryDays: 0 });
    await savePluginSettings(api, { archiveAttachments: false, archiveFolder: 'Copies', archiveLayout: 'flat', archiveNotify: false, expiryDays: 14 });
    expect(await api.storage.get(SETTINGS_KEY)).toEqual({
      archiveAttachments: false,
      archiveIncoming: false,
      archiveFolder: 'Copies',
      archiveLayout: 'flat',
      archiveNotify: false,
      expiryDays: 14,
    });
  });
});
