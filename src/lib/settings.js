// Per-user OpenCloud plugin settings. Bulwark renders a plugin's
// settingsSchema on the Plugins tab, but the plugin's own Settings page is a
// separate slot and the host does not expose a writer for api.plugin.settings
// there. Keep the values in the plugin's shared storage instead, so the form
// in the plugin page is the single place the user edits them.

export const SETTINGS_KEY = 'settings:v1';

export const DEFAULT_SETTINGS = {
  archiveAttachments: true,
  archiveIncoming: false,
  archiveFolder: 'Attachments',
  archiveLayout: 'date',
  archiveNotify: true,
  expiryDays: 0,
};

function numberInRange(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function normalize(settings) {
  return {
    archiveAttachments: settings.archiveAttachments !== false,
    archiveIncoming: settings.archiveIncoming === true,
    archiveFolder: String(settings.archiveFolder || DEFAULT_SETTINGS.archiveFolder).trim() || DEFAULT_SETTINGS.archiveFolder,
    archiveLayout: settings.archiveLayout === 'flat' ? 'flat' : 'date',
    archiveNotify: settings.archiveNotify !== false,
    expiryDays: numberInRange(settings.expiryDays, DEFAULT_SETTINGS.expiryDays, 0, 365),
  };
}

/** The current settings: defaults, then any legacy plugin settings, then storage. */
export async function loadPluginSettings(api) {
  const legacy = api.plugin?.settings && typeof api.plugin.settings === 'object' ? api.plugin.settings : {};
  let stored = null;
  try { stored = await api.storage.get(SETTINGS_KEY); } catch { /* storage may be unavailable */ }
  // Carry over the old archive fields. The old expiry default (14 days) was
  // not a choice the user made, and OpenCloud may disallow public expiry.
  const migrated = {
    archiveAttachments: legacy.archiveAttachments,
    archiveIncoming: legacy.archiveIncoming,
    archiveFolder: legacy.archiveFolder,
    archiveLayout: legacy.archiveLayout,
    archiveNotify: legacy.archiveNotify,
  };
  return normalize({ ...DEFAULT_SETTINGS, ...migrated, ...(stored && typeof stored === 'object' ? stored : {}) });
}

let saveChain = Promise.resolve();

/** Save a complete settings object, in order, without failing the caller. */
export function savePluginSettings(api, settings) {
  const value = normalize(settings);
  saveChain = saveChain
    .then(() => api.storage.set(SETTINGS_KEY, value, { sync: true }))
    .catch(() => {});
  return saveChain;
}
