# OpenCloud

Connects Bulwark Mail to your OpenCloud.

This plugin is a fork of the Nextcloud plugin from
[`bulwarkmail/plugins`](https://github.com/bulwarkmail/plugins), adapted to
OpenCloud's authentication, WebDAV and Libre Graph APIs.

## Screenshots

| | |
| --- | --- |
| ![OpenCloud page](screenshots/files-page-light.png) | ![Attach from OpenCloud](screenshots/attach-menu-light.png) |
| ![OpenCloud file picker](screenshots/picker-light.png) | ![OpenCloud settings](screenshots/settings-connected-light.png) |

![Connect OpenCloud](screenshots/connect-dialog-light.png)

## Connecting

Open **Settings > OpenCloud** and choose **Connect OpenCloud**. The webmail
asks for:

- your **OpenCloud username** — the name you use to sign in to OpenCloud.
- an **App Token** — create one under **Settings > App Tokens** in OpenCloud.

In the dialog, enter the username as **Username** and the token as
**Password or key**.

Bulwark's secret proxy stores the token on the server and adds it to every
request; the plugin never sees it. Disconnecting forgets it in the webmail.
To revoke it, delete the token in OpenCloud under **Settings > App Tokens**.

A private or LAN-only OpenCloud must be allowed in Bulwark's proxy. Set:

```text
PLUGIN_PROXY_PRIVATE_ORIGINS=https://cloud.example.com
```

No iframe, OIDC redirect or CORS setup is involved.

## Attach from OpenCloud

In the composer, **Attach > From OpenCloud** opens a file browser. Browse
folders, use **Recent**, or search by name. Selected files are downloaded,
uploaded to Stalwart and attached to the message as normal MIME attachments —
not as share links.

**Share as link…** is also available when you want a public read-only
OpenCloud link instead of an attachment. OpenCloud requires a password for
public links by default; the plugin generates one and shows it so it can be
sent with or separately from the link. Such links are only reachable where the
OpenCloud server is reachable.

## Automatic attachment archive

When you attach a file from your computer, the plugin copies it to:

```text
Attachments/YYYY-MM-DD/
```

in your OpenCloud personal space. The copy finishes before the composer uploads
the attachment, because Bulwark deletes its staged file as soon as the hook
returns. A failure never blocks the message. Files with the same name and size
already in the folder are not copied twice, and files picked from OpenCloud are
skipped.

## Saving mail to OpenCloud

- An attachment's menu (the "…" button) has **Save to OpenCloud**.
- An open message's toolbar has **Save message to OpenCloud**.

Both ask for a folder and save the attachment bytes or the complete `.eml`.

## The OpenCloud page

**OpenCloud** in the navigation opens your personal space in the webmail. From
there you can upload, download, share, or attach a file to a new message, and
open it in the OpenCloud web interface.

## Settings

User settings are on the plugin's own **Settings > OpenCloud** page:

| Setting | Default | Meaning |
| --- | --- | --- |
| Share links expire after (days) | 0 | Default expiry; 0 means no expiry. |
| Keep a copy of attachments in OpenCloud | on | Copy files attached in the composer to the archive folder. |
| Attachment archive folder | `Attachments` | Where automatic copies go. |
| Attachment archive layout | one folder per day | `date` or `flat`. |
| Confirm attachment copies | on | Show a notification when a copy finishes. |

Public links always get a password because OpenCloud's sharing service
requires one by default.

Admin setting (`serverUrl`): fixes the OpenCloud server, for example
`https://cloud.example.com`. Users can only connect to that server and do not
have to type it. Leave empty to let users choose.

## Server requirements

- OpenCloud 9.x or later.
- Basic authentication enabled for the webmail proxy. In OpenCloud's proxy
  configuration set `PROXY_ENABLE_BASIC_AUTH=true`. The token is sent as the
  Basic-auth password.
- Bulwark's plugin proxy must be able to reach the OpenCloud origin. For a
  private address, list the origin in `PLUGIN_PROXY_PRIVATE_ORIGINS`.
- OpenCloud's sharing service requires a password for public links by default
  (`SHARING_PUBLIC_SHARE_MUST_HAVE_PASSWORD=true`). The plugin generates and
  sends one automatically.
- The webmail server needs no CORS configuration; all requests are
  server-to-server through the plugin proxy.

The plugin discovers the personal space with `GET /graph/v1.0/me/drives`,
uses `/dav/spaces/<space-id>/` for files, `REPORT` with `oc:search-files` for
search, and the Libre Graph `createLink` action for share links. Large uploads
use OpenCloud's old chunking endpoint (`<name>-chunking-<id>-<total>-<index>`),
which works through the proxy without exposing TUS response headers.

## Permissions

| Permission | Why |
| --- | --- |
| `http:proxy` | Every OpenCloud request goes through the webmail's secret proxy with the stored app token. |
| `ui:settings-section` | The OpenCloud account section in Settings. |
| `ui:composer-toolbar` | "From OpenCloud" in the composer's Attach menu. |
| `email:blob-write` | Upload files picked in OpenCloud to the mail server and attach them. |
| `email:blob-read` | Read a locally attached file to copy it into OpenCloud. |
| `email:read` | Read message subjects and save attachments/messages. |
| `compose:write` | Add attachments to the composer. |
| `compose:open` | Open a new message with a file attached. |
| `ui:toolbar` | The page toolbar and reader actions. |
| `ui:app-page` | The OpenCloud page and its navigation entry. |
| `ui:download-file` | Download a file from the page. |

The plugin stores the token only in Bulwark's credential vault. It keeps no
OpenCloud password, OIDC token or cookie, and sends no telemetry.

## Development

```bash
bun install
bun run test
bun run build
```

Build output is `dist/index.js` plus the generated `manifest.json`.

Upstream updates:

```bash
git fetch upstream main
git subtree split --prefix=nextcloud upstream/main -b upstream-split
git merge --no-edit upstream-split
```

The `devenv` shell also exposes `sync-upstream` for the same three commands.

## License

AGPL-3.0. This is a modified version of the Nextcloud plugin from
`bulwarkmail/plugins`; see `LICENSE`.

OpenCloud and the OpenCloud logo are trademarks of OpenCloud GmbH. The plugin
icon and banner use the official OpenCloud logo from the
[OpenCloud press kit](https://opencloud.eu/en/about-us/press).
