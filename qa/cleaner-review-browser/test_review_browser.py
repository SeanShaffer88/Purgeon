"""Exact synthetic Cleaner review browser fixture; no desktop or real scan.
Run with the reviewed LocalDevKit Playwright environment after host admission.
"""
import argparse
import contextlib
import hashlib
import importlib.metadata
import json
import re
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
if not __debug__:
    raise RuntimeError('Run the qualification harness without Python optimization')


def admit_fixture_route(item, allowed):
    assert set(item) == {'path', 'bytes', 'sha256'} and re.fullmatch(r'index\.html|styles\.css|fixture\.js|chunk-[a-zA-Z0-9_-]+\.js', item['path'])
    route = '/' + item['path']
    assert route not in allowed, 'duplicate fixture ledger route'
    return route


def self_test_ledger():
    allowed = {}
    first = {'path': 'fixture.js', 'bytes': 1, 'sha256': 'a' * 64}
    route = admit_fixture_route(first, allowed)
    assert route == '/fixture.js'
    allowed[route] = b'a'
    for duplicate in [first, dict(first, bytes=2, sha256='b' * 64)]:
        try:
            admit_fixture_route(duplicate, allowed)
        except AssertionError as error:
            assert str(error) == 'duplicate fixture ledger route'
        else:
            raise AssertionError('duplicate fixture ledger entry was accepted')
    assert admit_fixture_route(dict(first, path='styles.css'), allowed) == '/styles.css'
    print('PASS duplicate exact and conflicting ledger routes refused; distinct route accepted')


if sys.argv[1:] == ['--self-test-ledger']:
    self_test_ledger()
    raise SystemExit(0)

from playwright.sync_api import sync_playwright, expect

parser = argparse.ArgumentParser()
parser.add_argument('--bundle', required=True, type=Path)
parser.add_argument('--evidence', required=True, type=Path)
parser.add_argument('--chrome', required=True, type=Path)
parser.add_argument('--chrome-sha256', required=True)
args = parser.parse_args()
assert args.bundle.is_absolute() and args.evidence.is_absolute() and args.chrome.is_absolute()
assert args.bundle.is_dir() and not args.bundle.is_symlink() and args.bundle.resolve() == args.bundle
assert not args.evidence.exists() and args.evidence.parent.resolve() == args.evidence.parent
assert args.chrome.is_file() and not args.chrome.is_symlink()
sha = lambda data: hashlib.sha256(data).hexdigest()
assert sha(args.chrome.read_bytes()) == args.chrome_sha256.lower()
assert importlib.metadata.version('playwright') == '1.66.0'
ledger_bytes = (args.bundle / 'fixture-ledger.json').read_bytes()
ledger = json.loads(ledger_bytes)
assert set(ledger) == {'lockSha256', 'files'} and 3 <= len(ledger['files']) <= 128
allowed = {}
for item in ledger['files']:
    route = admit_fixture_route(item, allowed)
    path = args.bundle / item['path']
    assert path.is_file() and not path.is_symlink() and path.resolve().parent == args.bundle
    data = path.read_bytes()
    assert len(data) == item['bytes'] and sha(data) == item['sha256'] and len(data) <= 16 * 1024 * 1024
    allowed[route] = data
assert {'/index.html', '/styles.css', '/fixture.js'} <= allowed.keys()
args.evidence.mkdir()
results = {'status': 'not_run', 'fixture_ledger_sha256': sha(ledger_bytes), 'chrome_sha256': args.chrome_sha256.lower(), 'playwright': '1.66.0', 'checks': [], 'captures': []}

def passed(name):
    results['checks'].append(name)
    print('PASS', name, flush=True)

@contextlib.contextmanager
def server():
    served = []
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path not in allowed:
                self.send_error(404); return
            data = allowed[self.path]; served.append(self.path)
            mime = 'text/html' if self.path.endswith('.html') else 'text/css' if self.path.endswith('.css') else 'text/javascript'
            self.send_response(200); self.send_header('Content-Type', mime + '; charset=utf-8')
            self.send_header('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'")
            self.send_header('Cache-Control', 'no-store'); self.send_header('Content-Length', str(len(data))); self.end_headers(); self.wfile.write(data)
        def log_message(self, *_): pass
    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as http:
        thread = Thread(target=http.serve_forever, daemon=True); thread.start()
        try: yield f'http://127.0.0.1:{http.server_port}', served
        finally: http.shutdown(); thread.join(timeout=5)

def stats(page):
    return page.evaluate('window.__cleanerFixture.stats()')

def action(page, name, *args_):
    return page.evaluate('([name, args]) => window.__cleanerFixture[name](...args)', [name, list(args_)])

def modal(page): return page.get_by_role('dialog', name='Cleaner review preview')
def opener(page): return page.get_by_role('button', name='Review files (preview)', exact=True)
def review_button(page): return modal(page).get_by_role('button', name='Review selected files', exact=True)
def ack_button(page): return modal(page).get_by_role('button', name='Mark review complete', exact=True)
def pending(page, channel): page.wait_for_function('(channel) => window.__cleanerFixture.stats().pending === channel', arg=channel, timeout=5000)
def active_text(page): return page.evaluate('document.activeElement.textContent.trim()')
def focus_text(page, expected): page.wait_for_function('(value) => document.activeElement.textContent.trim() === value', arg=expected, timeout=3000)
def close_dialog(page):
    page.keyboard.press('Escape'); expect(modal(page)).to_have_count(0); expect(opener(page)).to_be_focused()

def open_dialog(page):
    opener(page).focus(); page.keyboard.press('Enter'); expect(modal(page)).to_be_visible(); expect(modal(page).get_by_role('heading', name='Cleaner file review')).to_be_visible(timeout=5000)

def scan(page):
    page.get_by_role('button', name='Scan for junk files', exact=True).click() if page.get_by_role('button', name='Scan for junk files', exact=True).count() else page.get_by_role('button', name='Scan Again', exact=True).click()
    expect(opener(page)).to_be_enabled(timeout=5000)

def layout(page):
    result = modal(page).evaluate('''dialog => {
      const r = dialog.getBoundingClientRect(); const body = dialog.querySelector('.dialog-body');
      const table = dialog.querySelector('.tree'), row = table?.querySelector('tbody tr');
      const bodyRect = body.getBoundingClientRect(), rowRect = row?.getBoundingClientRect();
      const buttons = [...dialog.querySelectorAll('button')].filter(x => x.getClientRects().length).map(x => x.getBoundingClientRect());
      return {inViewport: r.left >= -1 && r.top >= -1 && r.right <= innerWidth+1 && r.bottom <= innerHeight+1,
        noBodyHorizontalOverflow: body.scrollWidth <= body.clientWidth+2, noTableHorizontalOverflow: !table || table.scrollWidth <= table.clientWidth+2,
        buttonsInsideWidth: buttons.every(x=>x.left>=r.left-1&&x.right<=r.right+1),
        firstReviewedRowVisible: !!rowRect && Math.min(rowRect.bottom,bodyRect.bottom)-Math.max(rowRect.top,bodyRect.top) >= 12 };
    }''')
    return result

profile = None
try:
    with server() as (origin, served), sync_playwright() as p:
        browser = p.chromium.launch(executable_path=str(args.chrome), headless=True, chromium_sandbox=True, args=['--enable-automation'], timeout=20000)
        try:
            flags = browser.new_browser_cdp_session().send('Browser.getBrowserCommandLine')['arguments']
            forbidden = {'--no-sandbox','--disable-web-security','--disable-site-isolation-trials','--ignore-certificate-errors'}
            assert not any(x.split('=',1)[0] in forbidden for x in flags)
            profiles = [x.split('=',1)[1] for x in flags if x.startswith('--user-data-dir=')]
            assert len(profiles) == 1 and Path(profiles[0]).name.startswith('playwright_chromiumdev_profile')
            profile = Path(profiles[0]); assert profile.is_dir()
            results['browser_version'] = browser.version
            passed('sandbox requested, forbidden switches absent, ephemeral profile')
            blocked = []
            def context(width=960, height=720):
                ctx = browser.new_context(viewport={'width':width,'height':height}, service_workers='block', accept_downloads=False, ignore_https_errors=False, bypass_csp=False)
                def route_only_fixture(route):
                    if route.request.method == 'GET' and route.request.url in {origin + x for x in allowed}: route.continue_()
                    else: blocked.append('outside approved fixture'); route.abort('blockedbyclient')
                ctx.route('**/*', route_only_fixture)
                return ctx
            def start(ctx):
                page = ctx.new_page(); page.set_default_timeout(5000)
                page.clock.install()
                errors = []; page.on('pageerror', lambda err: errors.append(str(err)))
                page.goto(origin + '/index.html', timeout=10000)
                expect(page.get_by_role('heading', name='Cleaner synthetic review fixture')).to_be_visible()
                return page, errors
            with context() as ctx:
                page, errors = start(ctx)
                assert stats(page)['calls'] == [] and stats(page)['nativeScans'] == 0
                page.get_by_label('Filter categories').fill('nothing'); page.get_by_label('Filter categories').fill('')
                assert stats(page)['calls'] == []
                passed('no scan or review on mount or category filter')
                scan(page)
                expect(page.get_by_role('heading', name='Review cleanup')).to_be_visible()
                table = page.get_by_role('table', name='')
                expect(table.get_by_role('row').filter(has_text='Retained Store app data')).to_contain_text('Protected')
                expect(table.get_by_role('row').filter(has_text='Crash dumps')).to_contain_text('Incomplete scan')
                page.get_by_role('button', name='Temporary files', exact=True).click()
                expect(page.get_by_role('complementary', name='Category details')).to_contain_text('Ready for file review')
                advanced = page.locator('details.cleaner-advanced')
                expect(advanced).not_to_have_attribute('open', '')
                advanced.locator('summary').click()
                expect(advanced.get_by_role('checkbox').first).not_to_be_checked()
                advanced.get_by_role('checkbox').first.check()
                page.get_by_label('Filter categories').fill('nothing')
                expect(advanced.get_by_role('button', name='Clean', exact=False).last).to_be_disabled()
                expect(advanced.get_by_role('alert')).to_contain_text('Clear the category filter')
                page.get_by_label('Filter categories').fill('')
                advanced.locator('summary').click()
                advanced.locator('summary').click()
                expect(advanced.get_by_role('checkbox').first).not_to_be_checked()
                advanced.locator('summary').click()
                assert stats(page)['denied'] == []
                passed('trust workspace status, inspection, empty legacy selection, hidden selection hold and collapse reset')
                open_dialog(page)
                details = modal(page).locator('details')
                summary = details.locator('summary')
                expect(details).not_to_have_attribute('open', '')
                for status in ['completed', 'missing', 'incomplete', 'unavailable']:
                    expect(summary).to_contain_text(status)
                summary.focus(); page.keyboard.press('Enter'); expect(details).to_have_attribute('open', '')
                for label in ['Crash dumps: Incomplete scan','Retained Store app data: Unavailable','Folder not found','Incomplete scan']:
                    expect(modal(page).get_by_text(label, exact=False).first).to_be_visible()
                expect(summary).to_be_focused(); page.keyboard.press('Space'); expect(details).not_to_have_attribute('open', ''); expect(summary).to_be_focused()
                passed('compact typed-count disclosure expands and collapses by keyboard without losing focus')
                expect(modal(page).get_by_role('status').filter(has_text='0 selected files')).to_be_visible()
                assert stats(page)['nativeScans'] > 0
                passed('typed incomplete states and empty explicit selection')
                # Actual shared modal isolation and cyclic keyboard navigation.
                close_button = modal(page).get_by_role('button', name='Close review preview')
                close_button.focus(); page.keyboard.press('Tab'); expect(modal(page).get_by_role('button', name='Close', exact=True)).to_be_focused()
                page.keyboard.press('Shift+Tab'); expect(close_button).to_be_focused()
                assert page.evaluate("Array.from(document.querySelectorAll('[inert]')).length > 0")
                passed('modal Tab / Shift+Tab wrap and background inert')
                boxes = modal(page).get_by_role('checkbox'); expect(boxes).to_have_count(20)
                for i in range(20): boxes.nth(i).check()
                modal(page).get_by_role('navigation', name='Candidate file pages').get_by_role('button', name='Next page').click()
                boxes.nth(0).check(); boxes.nth(1).check()
                modal(page).get_by_label('Filter candidate files').fill('044')
                expect(modal(page).get_by_role('status').filter(has_text='22 selected files hidden by the filter')).to_be_visible()
                assert stats(page)['calls'].count('junk:scan') == 1
                passed('22 selected across pages remain selected while all hidden by filter; no rescan')
                action(page, 'holdNext', 'junk:reviewPrepare'); review_button(page).focus(); page.keyboard.press('Enter'); pending(page, 'junk:reviewPrepare')
                focus_text(page, 'Preparing the exact selected-file review. Nothing is being cleaned.')
                action(page, 'release'); focus_text(page, 'Exact selected files — all pages'); expect(ack_button(page)).to_be_disabled()
                expect(modal(page).get_by_text('1–20 of 22', exact=False)).to_be_visible()
                modal(page).get_by_role('navigation', name='Selected file review pages').get_by_role('button', name='Next page').click()
                expect(modal(page).get_by_text('21–22 of 22', exact=False)).to_be_visible(); expect(ack_button(page)).to_be_enabled()
                passed('Prepare/ready focus recovery and full 20-row page visit gate')
                action(page, 'holdNext', 'junk:reviewAcknowledge'); ack_button(page).focus(); page.keyboard.press('Enter'); pending(page, 'junk:reviewAcknowledge')
                focus_text(page, 'Recording the review only. Nothing is being cleaned.')
                action(page, 'release'); focus_text(page, 'Review marked complete. Nothing was cleaned and no cleanup permission was granted.')
                assert stats(page)['calls'].count('junk:reviewAcknowledge') == 1
                close_dialog(page); passed('acknowledgement focus recovery, no repeated acknowledgement and Escape restores opener')
                # Hold a response and close; then open a fresh session.
                open_dialog(page); modal(page).get_by_role('checkbox').first.check(); action(page, 'holdNext', 'junk:reviewPrepare'); review_button(page).click(); pending(page, 'junk:reviewPrepare'); close_dialog(page); action(page, 'release'); expect(modal(page)).to_have_count(0)
                open_dialog(page); expect(modal(page).get_by_role('status').filter(has_text='0 selected files')).to_be_visible(); passed('late prepare cannot revive closed session')
                modal(page).get_by_role('checkbox').first.check(); action(page, 'holdNext','junk:reviewPrepare'); review_button(page).click(); pending(page,'junk:reviewPrepare'); close_button.focus(); action(page,'release'); expect(modal(page).get_by_role('heading',name='Exact selected files — all pages')).to_be_visible(); expect(close_button).to_be_focused()
                passed('late prepare does not steal meaningful Close focus')
                page.clock.fast_forward(120001); expect(modal(page).get_by_text('This review expired. Prepare a fresh review before marking it complete.')).to_be_visible(); expect(ack_button(page)).to_have_count(0)
                passed('synthetic clock advances through two-minute expiry without action')
                close_dialog(page); open_dialog(page); modal(page).get_by_role('checkbox').first.check(); action(page,'changePolicy'); review_button(page).click(); expect(modal(page).get_by_text('Could not prepare the review. Nothing was cleaned.')).to_be_visible(); action(page,'restorePolicy'); close_dialog(page)
                opener(page).focus(); page.keyboard.press('Enter'); expect(modal(page).get_by_text('Could not open the current review. Close this preview and scan again. Nothing was cleaned.')).to_be_visible(); close_dialog(page)
                scan(page); open_dialog(page); passed('observed policy mismatch refuses review and same-scan revival; new scan recovers')
                assert not stats(page)['denied'] and not errors, (stats(page), errors)
                close_dialog(page)
            for percent, width, height in [(100,960,720),(125,768,576),(150,640,480),(175,549,412),(200,480,360)]:
                with context(width,height) as ctx:
                    page, errors = start(ctx); scan(page); open_dialog(page)
                    modal(page).get_by_role('checkbox').first.check(); review_button(page).click(); expect(modal(page).get_by_role('heading',name='Exact selected files — all pages')).to_be_visible()
                    result=layout(page)
                    shot=args.evidence/f'layout-{percent}.png'; page.screenshot(path=str(shot), animations='disabled'); results['captures'].append({'name':shot.name,'sha256':sha(shot.read_bytes()),'viewport':[width,height],'equivalent_percent':percent,'selection':'single','layout':result})
                    assert all(result.values()), result
                    assert not stats(page)['denied'] and not errors
                    close_dialog(page); passed(f'long-path review fits {percent}% equivalent CSS viewport (not physical DPI)')
            for percent, width, height in [(150,640,480),(175,549,412),(200,480,360)]:
                with context(width,height) as ctx:
                    page,errors=start(ctx);scan(page);open_dialog(page)
                    boxes=modal(page).get_by_role('checkbox')
                    expect(boxes).to_have_count(20)
                    for i in range(20): boxes.nth(i).check()
                    modal(page).get_by_role('navigation',name='Candidate file pages').get_by_role('button',name='Next page').click()
                    boxes.nth(0).check();boxes.nth(1).check()
                    review_button(page).click()
                    expect(modal(page).get_by_role('heading',name='Exact selected files — all pages')).to_be_visible()
                    nav=modal(page).get_by_role('navigation',name='Selected file review pages')
                    previous=nav.get_by_role('button',name='Previous page')
                    next_page=nav.get_by_role('button',name='Next page')
                    expect(previous).to_be_disabled();expect(next_page).to_be_enabled();expect(ack_button(page)).to_be_disabled()
                    expect(modal(page).get_by_text('1–20 of 22',exact=False)).to_be_visible()
                    expect(modal(page).get_by_role('status').filter(has_text='Review pages opened: 1 of 2')).to_be_visible()
                    expect(modal(page).locator('.tree tbody tr').first).to_contain_text('000_')
                    first=layout(page); shot=args.evidence/f'layout-multi-{percent}-page1.png'
                    page.screenshot(path=str(shot),animations='disabled');results['captures'].append({'name':shot.name,'sha256':sha(shot.read_bytes()),'viewport':[width,height],'equivalent_percent':percent,'selection':'multiple','page':1,'layout':first})
                    assert all(first.values()),first
                    next_page.focus();page.keyboard.press('Enter')
                    expect(previous).to_be_focused()
                    expect(previous).to_be_enabled();expect(next_page).to_be_disabled();expect(ack_button(page)).to_be_enabled()
                    expect(modal(page).get_by_text('21–22 of 22',exact=False)).to_be_visible()
                    expect(modal(page).get_by_role('status').filter(has_text='Review pages opened: 2 of 2')).to_be_visible()
                    expect(modal(page).locator('.tree tbody tr').first).to_contain_text('020_')
                    second=layout(page);shot=args.evidence/f'layout-multi-{percent}-page2.png'
                    page.screenshot(path=str(shot),animations='disabled');results['captures'].append({'name':shot.name,'sha256':sha(shot.read_bytes()),'viewport':[width,height],'equivalent_percent':percent,'selection':'multiple','page':2,'layout':second})
                    assert all(second.values()),second
                    previous.focus();page.keyboard.press('Enter')
                    expect(next_page).to_be_focused()
                    expect(ack_button(page)).to_be_enabled();expect(next_page).to_be_enabled()
                    assert not stats(page)['denied'] and not errors
                    close_dialog(page);passed(f'multiple selected exact rows and page gate fit {percent}% equivalent CSS viewport (not physical DPI)')
            assert all(path in allowed for path in served)
            results['served_requests'] = len(served); results['blocked_page_requests'] = len(blocked)
            passed('no denied operation or page error in completed synthetic flows; exact loopback fixture routes only')
        finally: browser.close()
    assert profile is not None and not profile.exists()
    passed('browser closed and ephemeral profile removed'); results['status'] = 'pass'
except BaseException as error:
    results['status'] = 'failed'; results['error'] = str(error)[:1200]; raise
finally:
    results['profile_removed'] = profile is not None and not profile.exists()
    (args.evidence / 'result.json').write_text(json.dumps(results, indent=2) + '\n', encoding='utf-8')
