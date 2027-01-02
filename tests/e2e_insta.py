"""Importing from an Instagram link on two simulated iPhones. Instagram is a stand-in page here, so this can't show that the real site still works.
Uses its own emulator project, so it can run beside the others."""
import json, os, re, sys, urllib.request
os.environ['PROJECT'] = P = 'demo-insta'
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import serve
from playwright.sync_api import sync_playwright, expect
SHOTS = os.environ.get('SHOTS', '/tmp/shots'); os.makedirs(SHOTS, exist_ok=True)
CHROME = os.environ.get('CHROME'); PORT = 8702; URL = f'http://127.0.0.1:{PORT}/meal-planner/'
op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
def req(method, url, body=None):
    return op.open(urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None, headers={'Authorization': 'Bearer owner', 'Content-Type': 'application/json'})).read()
req('PUT', f'http://127.0.0.1:8085/emulator/v1/projects/{P}:securityRules', {'rules': {'files': [{'name': 'firestore.rules', 'content': open(os.path.join(serve.ROOT, 'firestore.rules')).read()}]}})
req('DELETE', f'http://127.0.0.1:8085/emulator/v1/projects/{P}/databases/(default)/documents'); req('DELETE', f'http://127.0.0.1:9099/emulator/v1/projects/{P}/accounts')
for uid, mail in (('FIRST_USER_ID', 'one@example.com'), ('SECOND_USER_ID', 'two@example.com')):
    req('POST', f'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/{P}/accounts', {'localId': uid, 'email': mail, 'password': 'test-pass-1'})
serve.start(PORT)
errors, passed = [], []
def ok(name): passed.append(name); print('ok  ', name)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME) if CHROME else p.chromium.launch()
    def phone(name, device, mail, scheme='light'):
        d = dict(p.devices[device]); d.pop('default_browser_type', None); d['device_scale_factor'] = 1
        c = b.new_context(**d, color_scheme=scheme, timezone_id='America/New_York'); g = c.new_page(); g.set_default_timeout(8000)
        g.on('pageerror', lambda e: errors.append(f'{name}: {e}')); g.on('console', lambda m: m.type == 'error' and 'ERR_INTERNET' not in m.text and 'Could not reach' not in m.text and errors.append(f'{name}: {m.text}'))
        g.goto(URL); g.fill('#email', mail); g.fill('#password', 'test-pass-1'); g.click('#signin-go'); expect(g.locator('.store-row')).to_have_count(5); return c, g
    shot = lambda g, n: (g.wait_for_timeout(350), g.screenshot(path=f'{SHOTS}/{n}.png'))
    tab = lambda g, n: g.click(f'#tabs button[data-tab="{n}"]')
    cA, A = phone('A', 'iPhone 14', 'one@example.com'); cB, B = phone('B', 'iPhone SE', 'two@example.com', 'dark')
    POST = """<body style="font:15px sans-serif"><div style="height:260px;background:#dcd"></div><div id="c">some.cook<br>Zorp noodles 🍜 so good!!<br><br>INGREDIENTS (serves 2)<br>• 200g/7oz udon noodles<br>• 2 tbsp soy sauce<br>• Peanut butter - 1 tbsp<br><br>METHOD<br>1️⃣ Cook the noodles.<br>2️⃣ Toss it all together.<br>#noodles #dinner</div><p>View all 12 comments</p></body>"""
    seen = []
    for c in (cA, cB):
        c.route('https://www.instagram.com/**', lambda r: (seen.append(r.request.url), r.fulfill(status=200, content_type='text/html; charset=utf-8', body=POST)))
        c.grant_permissions(['clipboard-read', 'clipboard-write'])
    LINK = 'https://www.instagram.com/reel/DAbc12x/'; form = '#recipe-form '
    tab(A, 'recipes'); A.click('#new-recipe'); expect(A.locator('#r-insta')).to_be_hidden(); A.fill('#r-text', LINK + '?igsh=abc=='); A.click('#r-go')
    frame = A.frame_locator('#r-insta-post iframe'); expect(frame.locator('#c')).to_contain_text('Zorp noodles'); assert seen == [LINK + 'embed/captioned/'], seen
    expect(A.locator('#r-source')).to_have_value(LINK); expect(A.locator('#r-text')).to_have_value(''); shot(A, 'insta-post'); ok('a pasted Instagram link shows the post, without its tracking code')
    A.evaluate('t => navigator.clipboard.writeText(t)', LINK); A.click('#r-insta-paste'); expect(A.locator('#r-read')).to_contain_text('the link again'); ok('pasting the link again says so')
    A.evaluate('t => navigator.clipboard.writeText(t)', 'You have to try this one!'); A.click('#r-insta-paste'); expect(A.locator('#r-read')).to_contain_text('No recipe found'); expect(A.locator('#r-insta')).to_be_visible(); ok('a description without a recipe says so and keeps the post open')
    copied = frame.locator('body').inner_text(); A.evaluate('t => navigator.clipboard.writeText(t)', copied); A.click('#r-insta-paste'); expect(A.locator('#r-read')).to_contain_text('Found 3 ingredients and 2 steps'); expect(A.locator('#r-insta')).to_be_hidden(); expect(A.locator('#r-insta-post iframe')).to_have_count(0); expect(A.locator('#r-title')).to_have_value('Zorp noodles')
    shot(A, 'insta-read'); ok('the copied description becomes ingredients and steps')
    A.click(form + '.title .primary'); expect(A.locator('#recipe-body')).to_contain_text('Udon noodles'); expect(A.locator('a.source')).to_have_attribute('href', LINK); shot(A, 'insta-recipe')
    tab(B, 'recipes'); B.click('.recipe-row'); expect(B.locator('a.source')).to_have_text('Open the Instagram post'); ok('the saved recipe keeps the link, on both phones'); B.click('#recipe-back')
    B.click('#new-recipe'); B.fill('#r-text', 'instagram.com/some.cook/reel/DAbc12x/'); B.click('#r-go'); expect(B.locator('#r-read')).to_contain_text('already saved'); shot(B, 'insta-dark'); ok('a post that is already saved is pointed out')
    B.reload(); expect(B.frame_locator('#r-insta-post iframe').locator('#c')).to_be_visible(); ok('if iOS closes the app while copying, the post comes back'); B.click('#r-cancel'); expect(B.locator('#r-insta-post iframe')).to_have_count(0)
    B.click('#new-recipe'); B.fill('#r-text', 'https://www.instagram.com/share/reel/BAxyz123'); B.click('#r-go'); expect(B.locator('#r-insta-how')).to_contain_text('doesn’t say which post'); expect(B.locator('#r-insta-post iframe')).to_have_count(0); ok('a share link that hides the post is explained')
    B.fill('#r-text', 'https://example.com/soup'); B.click('#r-go'); expect(B.locator('#r-source')).to_have_value('https://example.com/soup'); expect(B.locator('#r-read')).to_contain_text('can’t read other websites'); ok('other links are kept with the recipe'); B.click('#r-cancel')
    for g in (A, B): assert g.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'too wide'
    b.close()
print(f'{len(passed)} Instagram checks passed')
if errors: print('PAGE ERRORS', *errors, sep='\n'); sys.exit(1)
