# Plan: Apple profile web application for Stalwart

A Stalwart Web Application where a user signs in with their Stalwart account and
gets a `.mobileconfig` that sets up Mail, Calendar and Contacts on iPhone, iPad
and Mac.

Target: Stalwart server `v1.4.0`, installed through the Web Applications section
of WebUI `v2.3.1`.

## 1. What the server does

Checked against the source of both tags and, unless marked *(source)*, against a
local `v1.4.0` container with a self-signed certificate.

| Topic | Fact | Consequence |
| --- | --- | --- |
| Hosting | A Web Application is a zip of static files (max 100 MB *(source)*) under one URL prefix. It has no backend. | Everything runs in the browser. |
| Manifest | The zip needs `stalwart-app.json` (`id`, `version`, `minServerVersion`) at its root. | Generate it at build time. |
| Index rewrite | `<base href="/"` is rewritten to the prefix. The `oauth-client-id` and `oauth-scopes` meta tags are filled only if an admin sets them on the Application. | Keep all three strings verbatim. Fall back to `<origin>/apple/oauth-client.json` as client id. |
| Routing | Unknown paths, including missing `.js` files, return `index.html` with status 200. | SPA routing works. |
| Files and caching | `.mjs` and `.webmanifest` are served as `application/octet-stream`. Everything but `index.html` is cached for a year as immutable. | Emit `.js` with hashed file names. |
| Headers | Only `X-Frame-Options: DENY` and CSP `frame-ancestors 'none'`. | The app must bring its own CSP. |
| Prefix | One path segment. `mail`, `calendar`, `auth`, `api`, `login` and others are reserved. | Use `/apple`. |
| OAuth | A bundled `oauth-client.json` makes the app a public client with PKCE, on trusted hosts only. | No client registration by hand. |
| Token power | Installed apps get **no consent screen** and **always a full-access token**, whatever scope they request. | The app holds everything the user can do, including admin rights for an admin. |
| App passwords | JMAP `x:AppPassword/set` creates one and returns the secret once. Default quota: 5. | Handle `overQuota` and `forbidden`. |
| App password power | By default it inherits **all** account permissions, ignores MFA, and can create further passwords. With `permissions: Replace` it can be limited to mail and DAV. | Always limit it (section 3). |
| Server settings | `/mail/config-v1.1.xml?emailaddress=…` returns IMAP 993, SMTP 465, CalDAV and CardDAV hosts. STARTTLS entries may appear too. | Pick the SSL entries. DAV URLs carry no port, so use 443. |
| DAV discovery | `/.well-known/caldav` and `carddav` redirect to `/dav/cal` and `/dav/card`. | Probably no `PrincipalURL` needed. Test on devices. |

## 2. User flow

1. Open `https://<host>/apple/`, enter the email address, sign in on Stalwart's
   own login page.
2. Choose what to set up (Mail, Calendar, Contacts) and name the device.
3. The app creates a limited app password, builds the profile and offers
   **Download**.
4. Install:
   - iOS: Settings > Profile Downloaded. The download expires after 8 minutes.
     With Stolen Device Protection, installing away from familiar places may
     require turning it off.
   - macOS: open the downloaded file, then double-click it under System Settings
     > General > Device Management.
   - Then delete the downloaded file.
5. A list shows the account's app passwords with creation date and permissions,
   each with **Revoke**. Removing a profile from a device does not revoke its
   password.

On iOS, tell the user to use Safari and offer a copy-link button. In-app browsers
and other browsers may not install profiles.

### QR code

The QR code holds only a link: `https://<host>/apple/#user=<email>`. The part
after `#` stays out of server logs. The user scans it, signs in on the phone and
downloads there.

It cannot hand over a ready-made profile:

- The app has no server side, so the phone cannot fetch a file generated on the
  desktop.
- A three-service profile is about 4,000 bytes as a `data:` URL, more than the
  largest QR code holds (2,953 bytes).
- A QR code containing the password would expose it to anyone who sees it.

A true "scan and install" without a second sign-in needs a small companion
service issuing one-time links. That is out of scope unless wanted.

## 3. Design

Vite and TypeScript, no UI framework. One runtime dependency for QR rendering
(`qrcode`).

```
public/oauth-client.json    client metadata, redirect "oauth/callback"
index.html                  three rewritable strings, CSP
src/auth.ts                 discovery, PKCE, token exchange, revocation
src/jmap.ts                 session, x:AppPassword set/query/get
src/autoconfig.ts           fetch and parse config-v1.1.xml
src/mobileconfig.ts         pure function: settings + password -> plist XML
src/download.ts             hand the file to the browser
src/ui/                     sign-in, options, result
scripts/package.mjs         dist -> app.zip with stalwart-app.json
```

### Profile

| Payload | Keys |
| --- | --- |
| `Configuration` | identifier, UUID, version 1, display name |
| `com.apple.mail.managed` | `EmailAccountType=EmailTypeIMAP`, `EmailAddress`, incoming and outgoing host, port, SSL, username, password, authentication `EmailAuthPassword` |
| `com.apple.caldav.account` | `CalDAVHostName`, `CalDAVPort`, `CalDAVUseSSL`, `CalDAVUsername`, `CalDAVPassword` |
| `com.apple.carddav.account` | `CardDAVHostName`, `CardDAVPort`, `CardDAVUseSSL`, `CardDAVUsername`, `CardDAVPassword` |

Derive identifiers and UUIDs from account and service, so that a reinstall
updates the profile and two accounts do not collide.

### App password permissions

`{"@type": "Replace", "permissions": …}`, only for the selected services:

- always: `authenticate`, `authenticateWithAlias`
- mail: `emailSend`, `emailReceive`, `imap*`
- calendar: `davCal*`, `calendarSchedulingSend`, `calendarSchedulingReceive`
  (without them no invitations are sent); contacts: `davCard*`
- calendar or contacts: `davPrincipal*`, `davSyncCollection`,
  `davExpandProperty`

No `sys*` or `jmap*` permission, ever. Intersect the list with the account's own
permissions, because creation fails if it names one the account lacks. A set of
77 such permissions (which also had `davFile*`) worked for IMAP, SMTP, CalDAV and
CardDAV while JMAP calls were refused. Retest the trimmed, per-service sets.

### Security rules

- **The token is full access.** Keep it in memory, discard the refresh token,
  call `/auth/revoke` when done and on sign-out. Admins should use a non-admin
  account. Say in the UI and README what signing in grants.
- **A separate URL prefix is not a security boundary.** The app shares the origin
  with WebUI and every other installed app.
- CSP meta tag: `default-src 'none'; script-src 'self'; style-src 'self';
  img-src 'self' data: blob:; connect-src 'self'; base-uri 'self';
  form-action 'none'`, plus `<meta name="referrer" content="no-referrer">`.
- Render values with `textContent`. XML-escape them in the plist and strip
  characters XML forbids.
- Validate `#user=` as an email, remove it with `history.replaceState`, encode it
  in request paths. A link alone never creates a password.
- Accept only same-origin OAuth and JMAP endpoints. The JMAP session advertises
  the configured public URL, so resolve paths against the current origin.
- Fetch and check the server settings **before** creating the password. Create it
  only on click, named `Apple profile: <device>`, and destroy it if building the
  file fails. Before creating, offer to replace one with the same device name.
- Revoke the blob URL after download.
- No third-party requests, fonts or scripts.

## 4. Phases

**0. Go/no-go on real devices** (before building the UI)

- Stalwart on HTTPS that a phone trusts.
- On an iPhone and a Mac: does a browser-generated file
  (`application/x-apple-aspen-config`) start the profile install? Try in order:
  blob URL, service worker answering `/apple/profile.mobileconfig`, `data:` URL.
  If none works, we need the companion service.
- With that profile: do Mail, Calendar and Contacts connect? Does reinstalling,
  also with a service deselected, update cleanly?

**1. Core:** `mobileconfig.ts` and `autoconfig.ts` with unit tests. Validate with
`plutil -lint`.

**2. Sign-in and limited app passwords:** `auth.ts`, `jmap.ts`, including quota
and missing-permission errors.

**3. UI:** options, download, install instructions, QR code, revoke list, German
and English.

**4. Release**

- CI builds `app.zip` and attaches it to a GitHub release on `v*` tags, with
  SHA-256 and build attestation.
- The server does not verify the zip. Protect tags, make releases immutable, pin
  CI actions by commit SHA, commit the lockfile, use `npm ci --ignore-scripts`.
- Install instructions use `.../releases/latest/download/app.zip` (owner's
  decision, so that updates arrive without editing the server). The newest stable
  release is marked "Latest". The risk and the versioned alternative are in the
  README, along with how to schedule the update action.

**5. Later, optional:** signed profiles (needs a private key, so not in the
browser), expiry dates for app passwords, external identity providers
(`oauthClientId`).

## 5. Acceptance

- Fresh iPhone and Mac: install, send and receive mail, sync one calendar event
  and one contact both ways.
- With the profile's password, JMAP `x:AppPassword/set` and `x:ApiKey/set` are
  refused.
- Revoking stops the device from connecting, including open IMAP sessions.
- Works with an MFA account. Clear errors for a full quota and for an account
  without app password permission.
- A security review of the code before the first release.

## 6. Not yet tested

- Profile installation on any Apple device, and Apple's DAV discovery.
- The sign-in page in a real browser (the test drove `/api/auth` directly), MFA,
  passkeys, external directories.
- The CSP, token revocation and per-service permission sets.
- Whether changing a password or disabling an external-directory user also
  disables app passwords. Assume not until tested.

## 7. Open points

- Is the GitHub repository public? The server downloads the release without
  credentials.
- Do accounts come from Stalwart's internal directory or an external provider?
- Is "scan, sign in on the phone, download" acceptable for the QR code?
