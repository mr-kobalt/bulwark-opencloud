# Changelog

## Unreleased

### Added
- OpenCloud support: connect with an OpenCloud username and App Token through
  Bulwark's secret proxy.
- Discover the personal space with Libre Graph, browse and search it over
  WebDAV, and use OpenCloud's old chunked upload for large files.
- Copy files attached in the composer to `Attachments/<date>` in the user's
  OpenCloud, with duplicate detection.
- Create public read-only share links with Libre Graph `createLink`.
- Settings for attachment copies and share-link expiry on the plugin's own
  Settings page.
- Optional automatic archive of attachments from newly received mail, off by
  default and using the same `Attachments/<date>` folder.

### Fixed
- Outgoing attachment copies now finish before the composer can delete the
  staged file, which previously surfaced as `Cancelled` and left no copy.
- Share links now always carry a password, as OpenCloud's sharing service
  requires by default, and the password is shown after creation.
- “Use another OpenCloud account” no longer removes the current token when the
  dialog is cancelled.
- Account hints and connection instructions now describe username + App Token
  instead of an OpenCloud page sign-in.
- Graph error messages are shown in the UI instead of only a bare 400.
- The Attach dialog keeps its buttons in the same order and with the same
  names while the link options are open.

### Changed
- Rebranded from Nextcloud to OpenCloud.
- Removed the Nextcloud Talk meeting button and the large-file "upload and
  replace with a link" flow. Share links remain available manually; local
  attachments are archived instead.

## Upstream Nextcloud plugin history

## 1.2.3 (2026-12-08)

### Fixed
- Uploading a file with the Upload button on the Files page no longer crashes the tab in Chrome and Edge ("RESULT_CODE_KILLED_BAD_MESSAGE") #57

## 1.2.2 (2026-12-02)

### Fixed
- Closing the "Large attachment" dialog leaves the file out of the message. Before, it was attached as if you had clicked "Attach as usual" #43
- Connecting to Nextcloud no longer fails while you approve the sign-in when a reverse proxy in front of the webmail replaces Nextcloud's "not yet" answers with its own error page #40

## 1.2.1 (2026-10-31)

### Added
- Screenshots in the extension directory
