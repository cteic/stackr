/**
 * Where the Worker will deliver a push. A signed-in user writes their own
 * `push_subscriptions.endpoint`, and the sweep POSTs to it, so a row that
 * points anywhere but a browser vendor's push service would turn the Worker
 * into a relay. Only `https:` URLs on these hosts are delivered to.
 *
 * Migration `0006_push_endpoint_and_row_caps.sql` holds the same list as a
 * check constraint. Change both together.
 */
const PUSH_SERVICE_HOSTS: readonly string[] = [
  // Chrome, Edge, Brave, Opera, Samsung Internet (Firebase Cloud Messaging)
  'fcm.googleapis.com',
  // Firefox
  'push.services.mozilla.com',
  // Edge on Windows (Windows Notification Service)
  'notify.windows.com',
  // Safari
  'push.apple.com',
];

/** Rows used per user in one sweep. The database caps stored rows at the same number. */
export const MAX_PUSH_SUBSCRIPTIONS_PER_USER = 10;

function isPushServiceHost(hostname: string): boolean {
  return PUSH_SERVICE_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
}

export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  return (
    url.protocol === 'https:' &&
    url.port === '' &&
    url.username === '' &&
    url.password === '' &&
    isPushServiceHost(url.hostname)
  );
}
