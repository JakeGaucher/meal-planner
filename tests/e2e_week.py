"""The Week tab on two simulated iPhones. Uses its own emulator project, so it can run beside e2e.py."""
import json, os, re, sys, urllib.request
os.environ['PROJECT'] = P = 'demo-week'
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import serve
from playwright.sync_api import sync_playwright, expect
SHOTS = os.environ.get('SHOTS', '/tmp/shots'); os.makedirs(SHOTS, exist_ok=True)
CHROME = os.environ.get('CHROME'); PORT = 8701; URL = f'http://127.0.0.1:{PORT}/meal-planner/'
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
    tab(A, 'week'); expect(A.locator('.day')).to_have_count(8); expect(A.locator('.day.now')).to_have_count(1); expect(A.locator('#make-list')).to_be_disabled(); shot(A, 'week-empty')
    def recipe(g, text, tags=''):
        tab(g, 'recipes'); g.click('#new-recipe'); g.fill('#r-text', text); g.click('#r-go'); g.fill('#r-tags', tags); g.locator('#recipe-form .primary').click(); expect(g.locator('#recipe-form')).to_be_hidden(); g.click('#recipe-back')
    recipe(A, 'Ginger chicken rice bowls\nServes 4\nIngredients\n800 g chicken thighs\n2 cups rice\n3 tbsp soy sauce\n4 cloves garlic\n2 cucumbers\nInstructions\n1. Cook it.')
    recipe(A, 'Tomato sauce\nServes 8\nIngredients\n4 cans whole tomatoes\n2 onions\n6 cloves garlic\n60 ml olive oil\nInstructions\n1. Simmer it.')
    tab(A, 'week'); tab(B, 'week'); day = lambda g, n: g.locator('.day').nth(n)
    A.click('.day >> nth=0 >> .icon'); expect(A.locator('#sheet .pick')).to_have_count(2); A.fill('#meal-find', 'garl'); expect(A.locator('#sheet .pick')).to_have_count(3); shot(A, 'week-add'); A.click('#sheet .pick:has-text("Ginger")')
    expect(day(B, 0)).to_contain_text('Ginger chicken rice bowls'); expect(day(B, 0)).to_contain_text('serves 4'); ok('a recipe planned on a day reaches the other phone')
    B.click('.day >> nth=2 >> .icon'); B.fill('#meal-find', 'Something with squash'); B.press('#meal-find', 'Enter'); expect(B.locator('#sheet-title')).to_have_text('Something with squash'); B.fill('#meal-loose', '1 butternut squash\nsage'); shot(B, 'week-meal-dark'); B.click('#sheet .primary'); expect(day(A, 2)).to_contain_text('Butternut squash, Sage'); ok('any text can be a meal, with its own shopping')
    tab(A, 'recipes'); A.click('.recipe-row:has-text("Tomato")'); A.click('#recipe-plan'); shot(A, 'week-plan'); A.click('#sheet .chips button:has-text("Any day")'); expect(A.locator('#toast')).to_contain_text('planned for any day'); A.click('#recipe-back'); tab(A, 'week'); expect(day(A, 7)).to_contain_text('Tomato sauce'); ok('a recipe can be planned from its own page')
    A.click('.day >> nth=7 >> .meal'); A.click('[aria-label="Fewer servings"]', click_count=4, delay=30); expect(A.locator('.step b')).to_have_text('4'); A.click('#sheet .chips button:has-text("Fri")'); A.click('#sheet .primary'); expect(day(B, 4)).to_contain_text('Tomato sauce'); expect(day(B, 4)).to_contain_text('serves 4'); expect(day(B, 7).locator('.meal')).to_have_count(0); ok('servings and day can be changed'); shot(A, 'week')
    A.click('[aria-label="Week after"]'); expect(A.locator('.meal')).to_have_count(0); expect(A.locator('#week-days .span')).to_contain_text('Next week'); A.click('[aria-label="Week before"]')

    A.click('#make-list'); need = lambda g, n: g.locator('.need', has=g.locator('label span', has_text=re.compile('^' + n)))
    expect(need(A, 'Garlic')).to_contain_text('7 cloves'); expect(need(A, 'Canned tomatoes')).to_contain_text('2 cans'); shot(A, 'list')
    need(A, 'Soy sauce').locator('select').select_option('home'); expect(need(A, 'Soy sauce')).to_have_count(0); expect(A.locator('.staple')).to_have_count(1)
    A.fill('.staple-add input', 'Salt'); A.press('.staple-add input', 'Enter'); expect(need(A, 'Salt')).to_contain_text('running low')
    need(A, 'Garlic').locator('select').select_option('superstore+walmart'); need(A, 'Chicken').locator('select').select_option('costco'); need(A, 'Rice').locator('input').uncheck(); shot(A, 'list-changed')
    A.click('#sheet-cancel'); tab(A, 'groceries'); expect(A.locator('#sync')).to_have_text('Nothing to get'); tab(A, 'week'); A.click('#make-list'); expect(A.locator('.staple')).to_have_count(0); ok('Cancel changes nothing')
    need(A, 'Soy sauce').locator('select').select_option('home'); need(A, 'Garlic').locator('select').select_option('superstore+walmart'); need(A, 'Chicken').locator('select').select_option('costco'); need(A, 'Rice').locator('input').uncheck(); n = int(re.search(r'\d+', A.locator('#sheet .title .primary').inner_text()).group()); A.locator('#sheet .title .primary').click()
    tab(B, 'groceries'); expect(B.locator('#sync')).to_have_text(f'{n} to get'); B.click('.store-row:has-text("Costco")'); expect(B.locator('#list')).to_contain_text('Ginger chicken rice bowls'); shot(B, 'list-store-dark'); B.locator('#list .tick').first.click(); B.wait_for_timeout(900); B.click('#back'); ok('the week becomes the lists, by store, with the choices made on the way')
    A.click('#toast-undo'); expect(B.locator('#sync')).to_have_text(re.compile('Nothing')); expect(A.locator('#make-list')).to_have_text('Make the grocery list'); ok('making the list can be undone')
    A.click('#make-list'); need(A, 'Chicken').locator('select').select_option('costco'); A.locator('#sheet .title .primary').click(); tab(A, 'week'); expect(A.locator('#make-list')).to_have_text('The grocery list is up to date'); expect(B.locator('#sync')).to_contain_text('to get')
    B.click('.store-row:has-text("Costco")'); B.locator('#list .tick').first.click(); B.wait_for_timeout(900); B.click('#back')
    A.click('.day >> nth=2 >> .meal'); A.click('#sheet .danger'); expect(A.locator('#make-list')).to_have_text('Update the grocery list'); A.click('#make-list'); expect(need(A, 'Chicken')).to_contain_text('already bought'); expect(need(A, 'Chicken').locator('input')).not_to_be_checked(); A.locator('#sheet .title .primary').click()
    B.wait_for_timeout(500); assert 'squash' not in B.locator('#stores').inner_text().lower(); expect(B.locator('#stores')).to_contain_text('Garlic'); ok('updating removes what is no longer needed and keeps what is bought')
    cB.set_offline(True); tab(B, 'week'); B.click('.day >> nth=6 >> .icon'); B.fill('#meal-find', 'Leftovers'); B.press('#meal-find', 'Enter'); B.click('#sheet .primary'); B.reload(); expect(day(B, 6)).to_contain_text('Leftovers'); cB.set_offline(False); tab(A, 'week'); expect(day(A, 6)).to_contain_text('Leftovers', timeout=30000); ok('the week works offline and reopens on its tab')
    for g in (A, B):
        assert g.evaluate('document.documentElement.scrollWidth <= innerWidth && document.querySelector("#tabs").scrollWidth <= document.querySelector("#tabs").clientWidth'), 'too wide'
        small = g.evaluate("[...document.querySelectorAll('#app button')].filter(b=>b.offsetParent&&(b.offsetHeight<40||b.offsetWidth<40)).map(b=>b.textContent)"); assert not small, small
    shot(B, 'week-dark'); ok('fits a small phone, tap targets at least 40px'); b.close()
print(f'{len(passed)} week checks passed')
if errors: print('PAGE ERRORS', *errors, sep='\n'); sys.exit(1)
