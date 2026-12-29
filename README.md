# Apple profile setup for Stalwart

A Stalwart Web Application: users sign in with their Stalwart account and
download a `.mobileconfig` that sets up Mail, Calendar and Contacts on iPhone,
iPad and Mac.

For Stalwart `v1.4.0`. Installation on real Apple devices is **not yet tested**.

## Build

```sh
npm ci --ignore-scripts
npm test
npm run build      # -> dist/app.zip
```

`dist/app.zip` is the file Stalwart imports.

## Install

Stalwart fetches the zip from a URL, there is no upload field. In WebUI, open
Web Applications and add one:

- **Resource URL:** `file:///path/on/the/server/app.zip`, or a versioned release
  URL such as `https://github.com/<owner>/<repo>/releases/download/v0.1.0/app.zip`.
  Do not use `latest`: the server does not verify what it downloads.
- **URL prefix:** `/apple`

Then run the "update applications" action (or restart) and open
`https://<host>/apple/`. The host must be the server's public URL or one of its
JMAP or DAV service hostnames, with a certificate the devices trust.

## What it does with your account

- Signing in gives the page **full access** to the account: Stalwart grants
  installed web applications no less. The token stays in memory and is revoked on
  sign-out, after 10 idle minutes and when the page unloads. A page the browser
  keeps for "back" is not unloaded; the token then expires within an hour. Administrators should
  use a normal account.
- The profile holds a new **app password** limited to the chosen services, never
  your account password. Delete the file after installing.
- Removing a profile from a device does not revoke its password. Revoke it in
  the app.
- The profile is unsigned.

Accounts from an external sign-in provider are not supported.
