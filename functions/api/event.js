// Anonymous, cookie-free first-party interaction funnel endpoint.
// Logs structured interaction events to Cloudflare Pages Function Logs; stores no PII.
const ALLOWED_EVENTS = new Set([
  'outbound_play_clicked',
  'hero_find_game_clicked',
  'controls_tab_switched',
  'keybind_filter_used',
  'mission_toggled',
  'missions_milestone',
  'faq_opened',
]);

function clean(value, maxLen) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

export async function onRequest(context) {
  const { request } = context;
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

  const record = {
    ts: new Date().toISOString(),
    event,
    placement: clean(body?.placement, 40),
    detail: clean(body?.detail, 64),
    page: clean(body?.page, 80) || '/',
    vid: clean(body?.vid, 36),
    country: request.cf?.country || 'XX',
  };

  console.log(JSON.stringify(record));
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}
