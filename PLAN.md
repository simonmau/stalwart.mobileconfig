# Plan: Apple profile web application for Stalwart

A Stalwart Web Application where a user signs in with their Stalwart account and
gets a `.mobileconfig` that sets up Mail, Calendar and Contacts on iPhone, iPad
and Mac.

Target: Stalwart server `v1.4.0`, installed through the Web Applications section
of WebUI `v2.3.1`.

## 1. What the server allows

Read from the source of both tags. Not yet tried against a running server.

| Topic | Fact | Consequence |
| --- | --- | --- |
| Hosting | A Web Application is a zip of static files (max 100 MB) served under one URL prefix. It has no backend. | Everything runs in the browser. |
| Manifest | The zip needs `stalwart-app.json` (`id`, `version`, `minServerVersion`) at its root. | Generate it at build time. |
| Index rewrite | The server rewrites the exact strings `<base href="/"`, `<meta name="oauth-client-id" content=""` and `<meta name="oauth-scopes" content=""`. | Keep them verbatim in the built `index.html`, and use relative asset paths. |
| Routing | Unknown paths fall back to `index.html`. `.js`, `.css`, `.json`, `.png`, `.svg`, `.ico`, `.wasm` get a content type, other files do not. | SPA routing works. Emit `.js`, never `.mjs`. |
| Prefix | One path segment. `mail`, `calendar`, `auth`, `api`, `login` and others are reserved. | Use `/apple`. |
| OAuth | A bundled `oauth-client.json` makes the app a public client. Its client id is `https://<host>/apple/oauth-client.json`, on trusted hosts only. | No client registration by hand. Authorization code with PKCE. |
| Consent | Installed apps are first party, and the consent screen lists them as full access even if they request less. | Say in the README why the app needs access. |
| App passwords | JMAP `x:AppPassword/set` (`urn:stalwart:jmap`) creates one and returns the secret once. It needs the `urn:stalwart:oauth:scope:security` scope. | The profile carries an app password, never the account password. |
| Server settings | `/mail/config-v1.1.xml?emailaddress=…` returns IMAP, SMTP, CalDAV and CardDAV hosts. | No admin configuration in the app. |

## 2. User flow

1. Open `https://<host>/apple/`, enter the email address, sign in on Stalwart's
   own login page (MFA and passkeys are handled there).
2. Choose what to set up (Mail, Calendar, Contacts) and name the device.
3. The app creates an app password, builds the profile and offers **Download**.
4. Install: iOS under Settings > Profile Downloaded, macOS under System Settings
   > General > Device Management.
5. A list shows the app passwords this app created, each with **Revoke**.

### QR code

The QR code holds only a link to the app (`https://<host>/apple/?user=<email>`).
On a desktop the user scans it, signs in on the phone and downloads there.

It cannot hand over a ready-made profile:

- The app has no server side, so there is no URL from which the phone could fetch
  a file generated on the desktop.
- A profile is probably too large for a comfortably scannable QR code, and it is
  doubtful that the iOS camera opens `data:` URLs.
- A QR code containing the password would expose it to anyone who sees the screen.

A true "scan and install" without a second sign-in needs a small companion
service issuing one-time links. That is out of scope unless wanted.

## 3. Design

Vite and TypeScript, no UI framework (three screens). One runtime dependency for
QR rendering (`qrcode`).

```
public/oauth-client.json    client metadata, redirect "oauth/callback"
index.html                  contains the three rewritable strings
src/auth.ts                 discovery (/api/discover/<user>), PKCE, token exchange
src/jmap.ts                 session, x:AppPassword set/query/get
src/autoconfig.ts           fetch and parse config-v1.1.xml
src/mobileconfig.ts         pure function: settings + password -> plist XML
src/download.ts             hand the file to the browser
src/ui/                     sign-in, options, result
scripts/package.mjs         dist -> app.zip with stalwart-app.json
```

Profile payloads:

| Payload | Keys that matter |
| --- | --- |
| `Configuration` | identifier, UUID, version 1, display name |
| `com.apple.mail.managed` | `EmailTypeIMAP`, IMAP 993 SSL, SMTP 465 SSL, `EmailAuthPassword`, `IncomingPassword`, `OutgoingPassword` |
| `com.apple.caldav.account` | `CalDAVHostName`, 443, `CalDAVUsername`, `CalDAVPassword` |
| `com.apple.carddav.account` | `CardDAVHostName`, 443, `CardDAVUsername`, `CardDAVPassword` |

Security rules:

- Tokens stay in memory, only the PKCE verifier and state go to `sessionStorage`.
- Request the narrowest scope that works.
- XML-escape every value placed in the plist.
- Create the app password only on an explicit click, described as
  `Apple profile: <device>`, and revoke it if building the file fails.
- The downloaded file contains the app password in clear text. Say so in the UI.
- No third-party requests, no external fonts or scripts.

## 4. Phases

**0. Prove the risky parts** (before building the UI)

- Run `v1.4.0` locally with HTTPS on a host name a phone can reach and trust.
- Install a placeholder zip at `/apple` and complete the OAuth round trip.
- With only the security scope: create, list and revoke an app password.
- On a real iPhone and a Mac: does a browser-generated file
  (`application/x-apple-aspen-config`, blob URL, then `data:` URL as fallback)
  start the profile install? If neither does, the static-app approach fails and
  we need the companion service.

**1. Core:** `mobileconfig.ts` and `autoconfig.ts` with unit tests (escaping,
missing services, payload selection). Validate output with `plutil -lint`.

**2. Sign-in and app passwords:** `auth.ts`, `jmap.ts`, including quota and
missing-permission errors.

**3. UI:** options, download, install instructions per platform, QR code,
revoke list, German and English.

**4. Release:** CI builds `app.zip` and attaches it to a GitHub release on `v*`
tags. README with install steps: WebUI > Web Applications > add, resource URL
`.../releases/latest/download/app.zip`, prefix `/apple`.

**5. Later, optional:** signed profiles (iOS shows unsigned ones as such; signing
needs a private key, so not in the browser), app passwords limited to mail and
DAV permissions, support for external identity providers (`oauthClientId`).

## 5. Acceptance

- Fresh iPhone and Mac: install the profile, then send and receive mail, and sync
  one calendar event and one contact both ways.
- Revoking the app password in the app stops the device from connecting.
- Works with an MFA account and with an account that has no app password
  permission (clear error).

## 6. Open points

- Is the GitHub repository public? The server downloads the release without
  credentials. If it is private, host the zip elsewhere or use a `file://` URL.
- Do accounts come from Stalwart's internal directory or an external provider?
- Is "scan, sign in on the phone, download" acceptable for the QR code?
- Which `CalDAVPrincipalURL`, if any, Apple clients need: test in phase 0.
