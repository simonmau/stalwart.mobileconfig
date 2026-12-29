// Serves one generated profile with Apple's MIME type, which iOS may require.
// The profile lives only in worker memory and is handed out once.
let pending = null;
let expiry;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('message', (event) => {
  if (event.data?.type === 'clear') pending = null;
  if (event.data?.type !== 'profile') return;
  clearTimeout(expiry);
  expiry = setTimeout(() => (pending = null), 60_000);
  pending = { xml: event.data.xml, filename: event.data.filename };
  event.ports[0]?.postMessage('ready');
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || url.pathname !== new URL(self.registration.scope).pathname) return;
  const profile = pending;
  pending = null;
  event.respondWith(
    profile
      ? new Response(profile.xml, {
          headers: {
            'Content-Type': 'application/x-apple-aspen-config',
            'Content-Disposition': `attachment; filename="${profile.filename}"`,
            'Cache-Control': 'no-store',
          },
        })
      : new Response('Expired. Go back and download again.', { status: 410 }),
  );
});
