"""Local browser and static-export checks; does not certify the live host or Google indexation."""
from pathlib import Path
from urllib.parse import urlsplit
from html.parser import HTMLParser
from xml.etree import ElementTree
from playwright.sync_api import sync_playwright
import json

class LocalPage(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.ids, self.links = [], []
        self.feed(path.read_text(encoding='utf-8'))

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if 'id' in attrs:
            self.ids.append(attrs['id'])
        if tag == 'a' and 'href' in attrs:
            self.links.append(attrs['href'])

P = Path(__file__).resolve().parent
ROOT = P.parents[1]
BASE = 'http://127.0.0.1:4311'
ROUTES = ['/', '/controls/', '/missions/', '/map/', '/unblocked/', '/about/', '/contact/', '/privacy/']
report = {'pages': [], 'runtimeErrors': [], 'failedLocalRequests': []}
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe', headless=True)
    page = browser.new_page()
    page.on('pageerror', lambda error: report['runtimeErrors'].append(str(error)))
    page.on('response', lambda response: report['failedLocalRequests'].append(response.url) if response.url.startswith(BASE) and response.status >= 400 else None)
    page.goto(BASE+'/')
    assert page.locator('h1').text_content() == 'Brisbane Streets Game', 'Homepage H1 must be clean plain text'
    graph = page.locator('script[type="application/ld+json"]').evaluate('(e) => JSON.parse(e.textContent)["@graph"]')
    assert graph, 'Homepage must describe the game separately from the guide'
    game = next(node for node in graph if node['@type'] == 'VideoGame')
    guide = next(node for node in graph if node['@type'] == 'WebPage')
    assert game['url'] == 'https://brisbane-streets.pages.dev/'
    assert game['author']['name'] == 'SohybQS' and game['isAccessibleForFree'] is True
    assert guide['about']['@id'] == game['@id']
    assert game['author']['name'] in page.locator('main').text_content()
    assert 'aggregateRating' not in game and 'screenshot' not in game
    page.goto(BASE+'/unblocked/')
    for value in [page.title(), page.locator('h1').text_content(), page.locator('meta[name="description"]').get_attribute('content')]:
        assert 'unblocked' in value.lower(), value
    assert 'cannot remove network restrictions' in page.locator('main').text_content()
    for width in [1440, 768, 390, 320]:
        page.set_viewport_size({'width': width, 'height': 1000})
        for route in ROUTES:
            response = page.goto(BASE+route, wait_until='networkidle')
            assert response.status == 200
            page.evaluate('''async () => {
              for (const img of document.images) {
                img.loading = 'eager';
                if (!img.complete) img.scrollIntoView({behavior: 'instant'});
              }
              await Promise.race([
                Promise.all([...document.images].map(i => i.complete ? null : new Promise(r => { i.addEventListener('load', r, {once: true}); i.addEventListener('error', r, {once: true}); }))),
                new Promise(r => setTimeout(r, 2000))
              ]);
              window.scrollTo({top: 0, behavior: 'instant'});
            }''')
            result = page.evaluate('''() => {
              const visible = [...document.querySelectorAll('body *')].filter(e => e.getClientRects().length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()));
              return {overflow: document.documentElement.scrollWidth > innerWidth,
                minFont: Math.min(...visible.map(e => parseFloat(getComputedStyle(e).fontSize))),
                brokenImages: [...document.images].filter(i => !i.complete || !i.naturalWidth).length,
                headings: document.querySelectorAll('h1').length,
                canonical: document.querySelector('link[rel="canonical"]').href,
                schemas: [...document.querySelectorAll('script[type="application/ld+json"]')].map(e => JSON.parse(e.textContent)),
                resources: [...document.querySelectorAll('[href],[src]')].flatMap(e => ['href','src'].map(a => e.getAttribute(a))).filter(v => v && v.startsWith('/'))};
            }''')
            assert not result['overflow'] and result['minFont'] >= 16 and not result['brokenImages'], (width, route, result)
            assert result['headings'] == 1 and result['canonical'] == 'https://brisbanestreets.online'+route
            for resource in result.pop('resources'):
                relative = urlsplit(resource).path.lstrip('/')
                local = P / relative
                if local.is_dir(): local = local / 'index.html'
                assert local.is_file(), resource
            report['pages'].append({'width': width, 'route': route, **result})
            if width in [1440, 390] and route == '/':
                page.screenshot(path=str(P / f'preview-{width}.png'), full_page=True)
    page.goto(BASE+'/controls/')
    page.get_by_role('tab', name='Mobile / touch').click()
    page.locator('#mobile').wait_for(state='visible')
    page.locator('#desktop').wait_for(state='hidden')
    page.get_by_role('tab', name='Mobile / touch').press('ArrowLeft')
    page.locator('#desktop').wait_for(state='visible')
    page.goto(BASE+'/controls/#mobile')
    page.locator('#mobile').wait_for(state='visible')
    page.goto(BASE+'/controls/#desktop')
    page.locator('#desktop').wait_for(state='visible')
    page.goto(BASE+'/')
    play_link = page.locator('#play').get_by_role('link', name='Open official game')
    assert play_link.get_attribute('href') == 'https://brisbane-streets.pages.dev/'
    assert play_link.get_attribute('target') == '_blank'
    assert 'noopener' in play_link.get_attribute('rel').split()
    banner_link = page.locator('#play .official-banner a.banner-link')
    assert banner_link.get_attribute('href') == 'https://brisbane-streets.pages.dev/'
    assert banner_link.get_attribute('target') == '_blank'
    assert 'noopener' in banner_link.get_attribute('rel').split()
    assert page.locator('a[href*="safety.html"]').count() == 0, 'Use direct /safety URL without 308 redirect'
    for vp in [{'width': 1440, 'height': 844}, {'width': 390, 'height': 844}]:
        page.set_viewport_size(vp)
        page.goto(BASE+'/', wait_until='networkidle')
        nav_clipped = page.evaluate('() => [...document.querySelectorAll("header nav a")].some(a => a.getBoundingClientRect().right > window.innerWidth + 1)')
        assert not nav_clipped, ('Nav link clipped', vp)
        page.locator('.hero a.button[href="#play"]').click()
        page.wait_for_timeout(350)
        cta_box = page.locator('#play .play-panel a.button').bounding_box()
        assert cta_box and 0 <= cta_box['y'] and cta_box['y'] + cta_box['height'] <= vp['height'], ('Play CTA out of viewport after click', vp, cta_box)
    page.set_viewport_size({'width': 1440, 'height': 844})
    page.goto(BASE+'/map/', wait_until='networkidle')
    assert 'coming soon' not in page.content().lower(), 'Avoid automated under-construction phrase on /map/'
    assert len(page.title()) <= 60, ('/map/ title too long', len(page.title()))
    assert len(page.locator('meta[name="description"]').get_attribute('content')) <= 160, '/map/ desc too long'
    page.goto(BASE+'/missions/', wait_until='networkidle')
    assert len(page.title()) <= 60, ('/missions/ title too long', len(page.title()))
    page.locator('input[data-mission-id="swooping-season"]').check()
    assert page.locator('[data-missions-completed]').text_content() == '1 / 13'
    assert page.locator('[data-missions-cash]').text_content() == '$40–$120'
    assert 'Unlocked' in page.locator('[data-missions-helmet]').text_content()
    page.reload(wait_until='networkidle')
    assert page.locator('[data-missions-completed]').text_content() == '1 / 13', 'Mission progress must persist'
    page.locator('[data-missions-reset]').click()
    assert page.locator('[data-missions-completed]').text_content() == '0 / 13'
    page.goto(BASE+'/unblocked/#metro-code', wait_until='networkidle')
    assert page.locator('#metro-code').is_visible()
    page.goto(BASE+'/', wait_until='networkidle')
    assert page.title() == 'Brisbane Streets Game — Play Link, Controls & Player Guide', 'Preserve homepage Title'
    finder = page.locator('#home-keybind-finder')
    finder.locator('[data-cat="driving"]').click()
    assert 0 < finder.locator('[data-keybind-item]:visible').count() < 14
    finder.locator('[data-keybind-reset]').click()
    finder.locator('[data-keybind-search]').fill('wheelie')
    assert finder.locator('[data-keybind-item]:visible').count() == 1
    finder.locator('[data-keybind-reset]').click()
    assert finder.locator('[data-keybind-item]:visible').count() == 14
    events = page.evaluate('() => (window.__bsEvents || []).map(e => e.event)')
    assert 'keybind_filter_used' in events, ('Expected keybind_filter_used event', events)
    assert (P / 'og.png').stat().st_size < 200 * 1024, 'og.png should stay under 200 KB'
    assert page.locator('iframe').count() == 0
    for section in ['missions', 'map', 'tips']:
        assert page.locator('#'+section).is_visible()
    page.locator('summary').first.click()
    assert page.locator('details').first.get_attribute('open') is not None
    page.goto(BASE+'/404.html')
    assert 'noindex' in page.locator('meta[name="robots"]').get_attribute('content')
    nojs = browser.new_context(java_script_enabled=False)
    nojs_page = nojs.new_page()
    nojs_page.goto(BASE+'/controls/')
    assert nojs_page.locator('#desktop').is_visible() and nojs_page.locator('#mobile').is_visible()
    assert nojs_page.locator('[role="tablist"]').is_hidden()
    browser.close()

dist = ROOT / 'dist'
link_count = 0
for path in dist.rglob('*.html'):
    parsed = LocalPage(path)
    assert len(parsed.ids) == len(set(parsed.ids)), ('Duplicate ID', path)
    for href in parsed.links:
        url = urlsplit(href)
        if url.scheme or url.netloc:
            continue
        target = dist / url.path.lstrip('/') if url.path.startswith('/') else path.parent / url.path if url.path else path
        if target.is_dir():
            target = target / 'index.html'
        assert target.is_file(), (path, href)
        if url.fragment:
            assert url.fragment in LocalPage(target).ids, (path, href)
        link_count += 1
for path in dist.rglob('*'):
    if path.is_file():
        relative = path.relative_to(dist)
        assert path.suffix not in ['.py', '.md', '.json'], relative
        assert 'designs' not in relative.parts, relative
        assert path.read_bytes() == (P / relative).read_bytes(), relative
xml = ElementTree.parse(dist/'sitemap.xml')
urls = [node.text for node in xml.findall('.//{http://www.sitemaps.org/schemas/sitemap/0.9}loc')]
assert set(urls) == {'https://brisbanestreets.online'+route for route in ROUTES}
for line in (dist/'_redirects').read_text().splitlines():
    source, target, status = line.split()
    assert status == '301' and (dist/target.lstrip('/')/'index.html').is_file()
assert not report['runtimeErrors'] and not report['failedLocalRequests']
report.update({'interactions':'passed', 'noJavaScriptFallback':'passed', 'cleanExport':'passed', 'sitemapAndRedirectTargets':'passed', 'localLinksAndFragments':link_count, 'outboundPlayEntrance':'passed', 'liveDeployment':'not tested'})
(P/'verification.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(f"PASS: {len(report['pages'])} page/viewport checks; keyboard tabs, hashes, FAQ, no-JS, local links, metadata and clean export. Live host still needs verification.")
