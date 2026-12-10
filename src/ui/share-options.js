// The share options form (password and expiry), used by the picker and the
// Files page's share dialog. OpenCloud requires a password for public links
// by default, so the password is always on and generated when the form opens.

import { createElement as h, useEffect, useRef } from 'react';
import { Checkbox, Field, Input, Stack } from '@plugin-host/ui';
import { dateInDays } from '../lib/format.js';

export function ShareOptions({ api, client, value, onChange }) {
  const t = api.i18n.t;
  const set = (patch) => onChange({ ...value, ...patch });
  const latest = useRef(value);
  latest.current = value;
  // A password that fits OpenCloud's policy; generated once and editable.
  useEffect(() => {
    if (value.password) return undefined;
    let live = true;
    client.generatePassword().then((password) => {
      if (live && !latest.current.password) onChange({ ...latest.current, password });
    });
    return () => { live = false; };
  }, [value.password]);
  return h(Stack, { gap: 4 },
    h(Field, { label: t('share.password'), hint: t('share.passwordRequired') },
      h(Input, { type: 'text', autoComplete: 'off', spellCheck: false, value: value.password, onChange: (e) => set({ password: e.target.value }) })),
    h(Checkbox, {
      checked: value.includePassword, onChange: (on) => set({ includePassword: on }),
      label: t('share.includePassword'), hint: value.includePassword ? undefined : t('share.sendSeparately'),
    }),
    h(Field, { label: t('share.expiry'), hint: value.expireDate ? t('share.expiryHint') : t('share.noExpiry') },
      h(Input, { type: 'date', value: value.expireDate, min: dateInDays(1), onChange: (e) => set({ expireDate: e.target.value }) })),
  );
}

/** Starting share options from the user's settings. */
export function defaultShareOptions(settings) {
  return {
    usePassword: true,
    password: '',
    includePassword: true,
    expireDate: dateInDays(Number(settings?.expiryDays ?? 0)),
  };
}
