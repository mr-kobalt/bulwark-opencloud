import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { offerFirstRun, slots } from '../src/index.js';
import manifest from '../manifest.json' with { type: 'json' };

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('first run', () => {
  it('points a user without an OpenCloud account to Settings once', async () => {
    const api = fakeApi({ translations: manifest.locales, handlers: { 'proxy.accounts': async () => [] } });
    expect(await offerFirstRun(api)).toBe(true);
    expect(api.calls('toast.info')[0].args[0]).toBe(manifest.locales.en['firstrun.offer']);
    expect(await offerFirstRun(api)).toBe(false);
    expect(api.calls('toast.info')).toHaveLength(1);
  });

  it('says nothing when OpenCloud is already connected', async () => {
    const api = fakeApi({ handlers: { 'proxy.accounts': async () => [{ credentialId: 'opencloud', origin: 'https://c', connected: true }] } });
    expect(await offerFirstRun(api)).toBe(false);
    expect(api.calls('toast.info')).toHaveLength(0);
  });
});

describe('manifest', () => {
  it('keeps the app token in a user credential, never in settings', () => {
    expect(manifest.credentials.opencloud).toEqual({ label: 'OpenCloud', scope: 'user', inject: { type: 'basic' } });
    expect(manifest.credentials.nextcloud).toBeUndefined();
    expect(manifest.settingsSchema).toBeUndefined();
    const fields = JSON.stringify(manifest.configSchema).toLowerCase();
    expect(fields).not.toMatch(/password"\s*:\s*\{\s*"type"\s*:\s*"string"/);
    expect(Object.keys(manifest.configSchema)).toContain('serverUrl');
  });

  it('offers a settings section', () => {
    expect(typeof slots['settings-section'].component).toBe('function');
    expect(manifest.permissions).toContain('ui:settings-section');
  });

  it('references screenshots that exist', () => {
    expect(manifest.screenshots.length).toBeGreaterThan(0);
    for (const screenshot of manifest.screenshots) {
      expect(existsSync(path.join(DIR, screenshot)), screenshot).toBe(true);
    }
  });
});
