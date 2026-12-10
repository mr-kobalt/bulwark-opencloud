# Changelog

## Unreleased

### Added
- OpenCloud support: connect with an OpenCloud user ID and App Token through
  Bulwark's secret proxy.
- Discover the personal space with Libre Graph, browse and search it over
  WebDAV, and use OpenCloud's old chunked upload for large files.
- Copy files attached in the composer to `Attachments/<date>` in the user's
  OpenCloud, in the background, with duplicate detection.
- Create public read-only share links with Libre Graph `createLink`.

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
