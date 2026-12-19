// Anonymous, cookie-free first-party interaction funnel endpoint.
// Logs structured events and persists daily unique-visitor keys in Cloudflare KV (90-day TTL); stores no PII.
const ALLOWED_EVENTS = new Set([
  'outbound_play_clicked',
  'hero_find_game_clicked',
  'controls_tab_switched',
  'keybind_filter_used',
  'mission_toggled',
  'missions_milestone',
  'faq_opened',
]);

const TTL_90_DAYS = 7776000;

function clean(value, maxLen) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function cleanKeyPart(value, maxLen) {
  return clean(value, maxLen).replace(/[^a-zA-Z0-9_-]/g, '') || 'anon';
}

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { 'Allow': 'POST, OPTIONS', 'Cache-Control': 'no-store' },
    });
  }
  if (request.method !== 'POST') {
    return new Response('Method Not Allowed', {
      status: 405,
      headers: { 'Allow': 'POST, OPTIONS', 'Cache-Control': 'no-store' },
    });
  }

  let raw = '';
  try {
    raw = await request.text();
  } catch {
    return new Response('Bad Request', { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }
  if (!raw || raw.length > 1024) {
    return new Response('Payload Invalid', { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response('Invalid JSON', { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }

  const event = clean(body?.event, 40);
  if (!ALLOWED_EVENTS.has(event)) {
    return new Response('Unsupported Event', { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }

  const ts = new Date().toISOString();
  const day = ts.slice(0, 10);
  const vid = cleanKeyPart(body?.vid, 36);
  const record = {
    ts,
    event,
    placement: clean(body?.placement, 40),
    detail: clean(body?.detail, 64),
    page: clean(body?.page, 80) || '/',
    vid,
    country: request.cf?.country || 'XX',
  };

  console.log(JSON.stringify(record));

  if (env && env.FUNNEL_KV && typeof env.FUNNEL_KV.put === 'function') {
    const kvKey = `ev:${day}:${event}:${vid}`;
    const metadata = {
      p: record.placement,
      d: record.detail,
      pg: record.page,
      c: record.country,
      ts: record.ts,
    };
    const writePromise = env.FUNNEL_KV.put(kvKey, '1', {
      expirationTtl: TTL_90_DAYS,
      metadata,
    }).catch(() => {});
    if (typeof context.waitUntil === 'function') {
      context.waitUntil(writePromise);
    } else {
      await writePromise;
    }
  }

  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}
