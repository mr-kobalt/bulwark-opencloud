// "Share link" on the Files page: the link options, then the new link and
// its generated password to copy.

import { createElement as h, useEffect, useState } from 'react';
import {
  Alert, DialogButtons, Field, Input, Stack,
} from '@plugin-host/ui';
import { errorText } from '../lib/errors.js';
import { loadPluginSettings } from '../lib/settings.js';
import { ShareOptions, defaultShareOptions } from './share-options.js';

export function ShareDialog({ api, client, onResult, report, path }) {
  const t = api.i18n.t;
  const [share, setShare] = useState(() => defaultShareOptions());
  const [created, setCreated] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let live = true;
    loadPluginSettings(api).then((settings) => { if (live) setShare(defaultShareOptions(settings)); }).catch(() => {});
    return () => { live = false; };
  }, [api]);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      let password = share.password.trim();
      if (!password) {
        password = await client.generatePassword();
        setShare((current) => ({ ...current, password }));
      }
      const link = await client.share(path, { password, expireDate: share.expireDate });
      setCreated(link);
    } catch (err) {
      report?.(err);
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    return h(Stack, { gap: 4 },
      h(Field, { label: t('files.linkLabel'), hint: t('files.linkReady') },
        h(Input, { readOnly: true, value: created.url, onFocus: (e) => e.target.select() })),
      created.password ? h(Field, { label: t('share.password'), hint: t('files.passwordHint') },
        h(Input, { readOnly: true, value: created.password, onFocus: (e) => e.target.select() })) : null,
      h(DialogButtons, {
        buttons: [{ id: 'close', label: t('common.close'), variant: 'primary' }],
        onClick: () => onResult({ url: created.url, password: created.password }),
      }),
    );
  }
  return h(Stack, { gap: 4 },
    h(ShareOptions, { api, client, value: share, onChange: setShare }),
    error ? h(Alert, { tone: 'danger', icon: 'alert-triangle' }, errorText(t, error)) : null,
    h(DialogButtons, {
      buttons: [
        { id: 'cancel', label: t('common.cancel'), variant: 'secondary' },
        { id: 'create', label: t('files.createLink'), variant: 'primary', busy },
      ],
      onClick: (id) => { if (id === 'cancel') onResult(null); else if (!busy) void create(); },
    }),
  );
}
