# Design

A Stalwart Web Application (server `v1.4.0`, installed through WebUI `v2.3.1`,
prefix `/mobile`). The user signs in with Stalwart's OAuth and gets a
`.mobileconfig` for Mail, Calendar and Contacts. Only that, nothing more.

## Decisions

- A Web Application is static files with no backend, so the QR code can only open
  the app on the phone; it cannot carry a generated profile.
- Installed apps always get a full-access token without a consent screen. It is
  kept in memory and revoked when the session ends.
- App passwords inherit every permission unless replaced, so the app creates them
  with an allow-list for mail and DAV only.
- Managing and revoking app passwords is left to Stalwart's account settings.
- The server does not verify the zip it downloads. Releases are published as
  "latest" by the owner's decision; protect `v*` tags.
- Components have no own styles: the CSP forbids the `<style>` elements Angular
  would inject.

## Not yet tested

- Profile installation on an iPhone, iPad or Mac, and Apple's DAV discovery. Once
  it is known which download button works, remove the other.
- MFA, passkeys and external directories.
