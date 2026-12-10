// OpenCloud for Bulwark Mail.
//
// The background part registers actions and hooks; each slot is a React
// component in its own iframe. Every request to OpenCloud goes through the
// webmail's secret proxy with the "opencloud" credential, so the app token
// never reaches the plugin.

import { setApi } from './lib/host.js';
import { storedAccount } from './lib/connection.js';
import { autoArchive } from './lib/archive.js';
import { archiveIncoming } from './lib/incoming.js';
import { emlName } from './lib/save.js';
import { applyPickerResult } from './lib/picker-result.js';
import { SettingsSection } from './ui/settings-section.js';
import { PluginDialog } from './ui/dialog.js';
import { FilesPage } from './ui/files-page.js';

const FIRST_RUN_KEY = 'firstRunOffered';

/**
 * Once per account: if OpenCloud isn't connected yet, say where to connect
 * it.
 */
export async function offerFirstRun(api) {
  if (await api.storage.get(FIRST_RUN_KEY)) return false;
  const account = await storedAccount(api);
  await api.storage.set(FIRST_RUN_KEY, true);
  if (account?.connected) return false;
  api.toast.info(api.i18n.t('firstrun.offer'));
  return true;
}

let bg = null;

/** The buttons and menu entries the host draws for the plugin. */
export async function registerActions(api) {
  const t = api.i18n.t;
  await api.ui.setActions('attachment-menu', [{ id: 'save-attachment', label: t('save.attachmentAction'), icon: 'cloud-upload' }]);
  await api.ui.setActions('reader-actions', [{ id: 'save-message', label: t('save.messageAction'), icon: 'cloud-upload', order: 200 }]);
  await api.ui.setActions('composer-attach-menu', [{ id: 'from-opencloud', label: t('composer.attachMenu'), icon: 'cloud' }]);
  await api.ui.setPages([{ id: 'files', title: t('page.title'), icon: 'cloud' }]);
}

export async function activate(api) {
  bg = api;
  setApi(api);
  await registerActions(api).catch((err) => api.log.warn('setActions failed', err));
  api.i18n.onLocaleChange(() => { void registerActions(api).catch(() => {}); });
  await offerFirstRun(api).catch(() => {});
}

/**
 * "From OpenCloud" in the composer's Attach menu: the picker attaches the
 * chosen files to that composer (its composerId goes to the dialog) or
 * hands back share links, which go into the message at the caret.
 */
export async function attachFromOpencloud(api, composerId) {
  if (typeof composerId !== 'string' || !composerId) return { attached: 0, links: 0 };
  const result = await api.ui.openDialog({
    title: api.i18n.t('picker.title'),
    slot: 'plugin-dialog',
    extraProps: { view: 'picker', composerId },
    width: 760,
  });
  return applyPickerResult(api, result, composerId);
}

/**
 * Host-drawn entries: "From OpenCloud" in the Attach menu, and "Save to
 * OpenCloud" on an attachment or a message (ask for a folder, save, say
 * where).
 */
export async function onAction(api, { surface, actionId, context } = {}) {
  const t = api.i18n.t;
  if (surface === 'composer-attach-menu' && actionId === 'from-opencloud') {
    await attachFromOpencloud(api, context?.composerId);
    return;
  }
  let props;
  if (surface === 'attachment-menu' && actionId === 'save-attachment') {
    if (!context?.emailId || !context?.blobId) return;
    props = { kind: 'attachment', emailId: context.emailId, blobId: context.blobId, name: context.name || 'attachment', size: Number(context.size) || 0 };
  } else if (surface === 'reader-actions' && actionId === 'save-message') {
    if (!context?.emailId) return;
    const email = await api.email.get(context.emailId).catch(() => null);
    props = { kind: 'message', emailId: context.emailId, name: emlName(email?.subject), size: 0 };
  } else {
    return;
  }
  const title = props.kind === 'message' ? t('save.titleMessage') : t('save.titleAttachment', { name: props.name });
  const result = await api.ui.openDialog({ title, slot: 'plugin-dialog', extraProps: { view: 'save', ...props }, width: 640 });
  if (result && typeof result.path === 'string') api.toast.success(t('save.saved', { path: result.path }));
}

export const hooks = {
  onAction: (payload) => (bg ? onAction(bg, payload) : undefined),
  // Keep a copy of every locally attached file in OpenCloud. Returning
  // undefined leaves the composer's normal attachment flow untouched.
  onBeforeBlobUpload: (payload) => (bg ? autoArchive(bg, payload) : undefined),
  onNewEmailReceived: (payload) => {
    if (bg) void archiveIncoming(bg, payload);
  },
};

export const slots = {
  'settings-section': { component: SettingsSection },
  'plugin-dialog': { component: PluginDialog },
  'app-page': { component: FilesPage },
};
