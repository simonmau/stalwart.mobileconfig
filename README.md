# Apple profile setup for Stalwart

A Stalwart Web Application: users sign in with their Stalwart account and
download a `.mobileconfig` that sets up Mail, Calendar and Contacts on iPhone,
iPad and Mac.

For Stalwart `v1.4.0`. Installation on real Apple devices is **not yet tested**.

## Build

Angular and Tailwind CSS; needs Node 22.22.3, 24.15 or newer.

```sh
npm ci --ignore-scripts
npm test
npm run build      # -> dist/app.zip
```

`dist/app.zip` is the file Stalwart imports.

## Install

Stalwart fetches the zip from a URL, there is no upload field. In WebUI, open
Web Applications and add one:

- **Resource URL:**
  `https://github.com/simonmau/stalwart.mobileconfig/releases/latest/download/app.zip`
  (the repository must be public), or `file:///path/on/the/server/app.zip`.
- **URL prefix:** `/mobile`

Then run the "update applications" action and open `https://<host>/mobile/`. The
host must be the server's public URL or one of its JMAP or DAV service
hostnames, with a certificate the devices trust.

## Releasing

```sh
npm version patch        # bumps package.json and creates the next tag
git push --follow-tags   # the very first release: git tag v0.1.0 && git push origin v0.1.0
```

The tag builds `app.zip` and publishes a GitHub release. The highest stable
version is marked "Latest"; pre-releases and older hotfixes are not.

## Automatic updates

Stalwart does not look for new releases by itself. It downloads again when the
"update applications" action runs (or at a restart after its cached copy has
expired, by default after 90 days). To update automatically, schedule that
action.

1. As an administrator, create an API key (`/account` > Credentials > API Keys)
   with "Replace all permissions" and only:
   *Sign in to the server*, *Actions Management: Create actions* and
   *Action: Application Management: Update applications*.
2. Run this on a schedule, for example daily from cron:

```sh
curl -fsS https://<host>/jmap/ \
  -H "Authorization: Bearer $(cat /etc/stalwart/update-apps.key)" \
  -H 'Content-Type: application/json' \
  -d '{"using":["urn:ietf:params:jmap:core","urn:stalwart:jmap"],"methodCalls":[["x:Action/set",{"create":{"u":{"@type":"UpdateApps"}}},"0"]]}'
```

This updates **all** web applications, WebUI included. A failed download keeps
the old version and still reports success.

With `latest`, whoever can publish a release in the repository gets code running
with your users' full account access, and the server does not verify it. Protect
`v*` tags, use two-factor sign-in, or use a versioned URL
(`.../releases/download/vX.Y.Z/app.zip`) and upgrade by hand.

## What it does with your account

- After signing in, the app offers one profile for Mail, Calendar and Contacts,
  and a QR code that opens the app on a phone (sign in there again).
- Signing in gives the page **full access** to the account: Stalwart grants
  installed web applications no less. The token stays in memory and is revoked on
  sign-out, after 10 idle minutes and when the page unloads. Administrators should
  use a normal account.
- The profile holds a new **app password** limited to mail, calendar and
  contacts, never your account password. Delete the file after installing.
- Removing a profile from a device does not revoke its password. Delete it in the
  Stalwart account settings (`/account`), by default limited to 5.
- The profile is unsigned. Mail ports are taken to be 993 and 465.

Accounts from an external sign-in provider are not supported.
