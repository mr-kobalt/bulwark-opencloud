// The plugin's Settings page: connection, plus the OpenCloud-specific
// archiving and share-link options.

import { createElement as h, useCallback, useEffect, useState } from 'react';
import {
  Input, Section, Select, SettingRow, Spinner, Stack, Switch, Text,
} from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { loadPluginSettings, savePluginSettings } from '../lib/settings.js';
import { ConnectionSettings, useConnection } from './connection-ui.js';

function usePluginSettings(api) {
  const [settings, setSettings] = useState(null);

  useEffect(() => {
    let live = true;
    loadPluginSettings(api)
      .then((next) => { if (live) setSettings(next); })
      .catch(() => {});
    return () => { live = false; };
  }, [api]);

  const update = useCallback((patch) => {
    setSettings((current) => {
      if (!current) return current;
      const next = { ...current, ...patch };
      void savePluginSettings(api, next);
      return next;
    });
  }, [api]);

  return [settings, update];
}

function PluginOptions({ api, settings, update }) {
  const t = api.i18n.t;
  return h(Section, { title: t('settings.options'), description: t('settings.optionsHelp') },
    h(SettingRow, {
      label: t('setting.archiveAttachments'),
      description: t('setting.archiveAttachments.help'),
    }, h(Switch, {
      checked: settings.archiveAttachments,
      onChange: (checked) => update({ archiveAttachments: checked }),
      label: t('setting.archiveAttachments'),
    })),
    h(SettingRow, {
      label: t('setting.archiveIncoming'),
      description: t('setting.archiveIncoming.help'),
    }, h(Switch, {
      checked: settings.archiveIncoming,
      onChange: (checked) => update({ archiveIncoming: checked }),
      label: t('setting.archiveIncoming'),
    })),
    h(SettingRow, {
      label: t('setting.archiveFolder'),
      description: t('setting.archiveFolder.help'),
      htmlFor: 'opencloud-archive-folder',
    }, h(Input, {
      id: 'opencloud-archive-folder',
      value: settings.archiveFolder,
      onChange: (e) => update({ archiveFolder: e.target.value }),
      className: 'w-56',
    })),
    h(SettingRow, {
      label: t('setting.archiveLayout'),
      description: t('setting.archiveLayout.help'),
    }, h(Select, {
      value: settings.archiveLayout,
      options: [
        { value: 'date', label: t('date') },
        { value: 'flat', label: t('flat') },
      ],
      onChange: (value) => update({ archiveLayout: value }),
      'aria-label': t('setting.archiveLayout'),
    })),
    h(SettingRow, {
      label: t('setting.archiveNotify'),
      description: t('setting.archiveNotify.help'),
    }, h(Switch, {
      checked: settings.archiveNotify,
      onChange: (checked) => update({ archiveNotify: checked }),
      label: t('setting.archiveNotify'),
    })),
    h(SettingRow, {
      label: t('setting.expiryDays'),
      description: t('setting.expiryDays.help'),
      htmlFor: 'opencloud-expiry-days',
    }, h(Input, {
      id: 'opencloud-expiry-days',
      type: 'number',
      min: 0,
      max: 365,
      value: settings.expiryDays,
      onChange: (e) => update({ expiryDays: Number(e.target.value) }),
      className: 'w-24',
    })),
    h(Text, { tone: 'muted', size: 'xs' }, t('settings.sharePasswordNote')),
  );
}

export function SettingsSection() {
  const api = getApi();
  const connection = useConnection(api);
  const [settings, update] = usePluginSettings(api);
  return h(Stack, { gap: 4 },
    h(ConnectionSettings, { api, connection }),
    settings
      ? h(PluginOptions, { api, settings, update })
      : h(Spinner, { label: api.i18n.t('settings.loading') }),
  );
}
