// 301 the production pages.dev mirror to the canonical domain.
// Preview hosts (<hash>.brisbanestreets.pages.dev) are left untouched.
const MIRROR_HOST = 'brisbanestreets.pages.dev';
const CANONICAL_ORIGIN = 'https://brisbanestreets.online';

export async function onRequest({ request, next }) {
  const url = new URL(request.url);
  if (url.hostname === MIRROR_HOST) {
    return Response.redirect(CANONICAL_ORIGIN + url.pathname + url.search, 301);
  }
  return next();
}
