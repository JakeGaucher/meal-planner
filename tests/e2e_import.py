"""Loading a recipe file, on two simulated iPhones. Uses its own emulator project, so it can run beside the others."""
import json, os, re, sys, urllib.request
os.environ['PROJECT'] = P = 'demo-import'
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import serve
from playwright.sync_api import sync_playwright, expect
SHOTS = os.environ.get('SHOTS', '/tmp/shots'); os.makedirs(SHOTS, exist_ok=True)
CHROME = os.environ.get('CHROME'); PORT = 8702; URL = f'http://127.0.0.1:{PORT}/meal-planner/'
op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
def req(method, url, body=None):
    return op.open(urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None, headers={'Authorization': 'Bearer owner', 'Content-Type': 'application/json'})).read()
req('PUT', f'http://127.0.0.1:8085/emulator/v1/projects/{P}:securityRules', {'rules': {'files': [{'name': 'firestore.rules', 'content': open(os.path.join(serve.ROOT, 'firestore.rules')).read()}]}})
req('DELETE', f'http://127.0.0.1:8085/emulator/v1/projects/{P}/databases/(default)/documents')
# The sign-in emulator uses the project it was started with, whichever one the app names, so these may already exist.
for uid, mail in (('FIRST_USER_ID', 'one@example.com'), ('SECOND_USER_ID', 'two@example.com')):
    try: req('POST', 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-meal/accounts', {'localId': uid, 'email': mail, 'password': 'test-pass-1'})
    except urllib.error.HTTPError as e: assert e.code == 400
serve.start(PORT)
ing = lambda amount, unit, name, **f: {'amount': amount, 'unit': unit, 'name': name, 'said': f'{amount} {unit} {name}', **f}
RECIPES = [{'title': 'Zorp soup', 'serves': 4, 'tags': ['quick'], 'steps': ['Boil it.', 'Serve it.'], 'notes': ['The photo cut off the last step.'], 'ingredients': [ing('2', 'cup', 'Chicken stock'), ing('', 'cup', 'Flour', check='Amount is smudged')]},
  {'title': 'Zorp stew', 'steps': ['Stew it.'], 'ingredients': [ing('3', 'slice', 'Streaky bacon')]},
  *[{'title': f'Filler recipe {n}', 'steps': ['Cook it slowly. ' * 30] * 8, 'ingredients': [ing('1', 'cup', 'Rice') for _ in range(12)]} for n in range(1, 61)]]
FILE = lambda recipes, kind='recipes': [{'name': 'recipes.json', 'mimeType': 'application/json', 'buffer': json.dumps({'app': 'meal-planner', 'kind': kind, 'recipes': recipes}).encode()}]
errors, passed = [], []
def ok(name): passed.append(name); print('ok  ', name)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME) if CHROME else p.chromium.launch()
    def phone(name, device, mail, scheme='light'):
        d = dict(p.devices[device]); d.pop('default_browser_type', None); d['device_scale_factor'] = 1
        c = b.new_context(**d, color_scheme=scheme); g = c.new_page(); g.set_default_timeout(8000)
        g.on('pageerror', lambda e: errors.append(f'{name}: {e}')); g.on('console', lambda m: m.type == 'error' and 'Could not reach' not in m.text and errors.append(f'{name}: {m.text}'))
        g.goto(URL); g.fill('#email', mail); g.fill('#password', 'test-pass-1'); g.click('#signin-go'); expect(g.locator('.store-row')).to_have_count(5); return g
    shot = lambda g, n: (g.wait_for_timeout(300), g.screenshot(path=f'{SHOTS}/{n}.png'))
    def choose(g, files):
        if not g.locator('#settings').is_visible(): g.click('#open-settings')
        with g.expect_file_chooser() as fc: g.click('#open-import')
        fc.value.set_files(files)
    A = phone('A', 'iPhone 14', 'one@example.com'); B = phone('B', 'iPhone SE', 'two@example.com', 'dark')
    choose(A, FILE([], 'backup')); expect(A.locator('#import-error')).to_contain_text('backup'); expect(A.locator('#import')).to_be_hidden(); A.locator('#open-import').scroll_into_view_if_needed(); shot(A, 'import-settings'); ok('the wrong file is explained')
    choose(A, FILE(RECIPES)); expect(A.locator('#import-about')).to_have_text('62 recipes in this file. 1 line to check.'); expect(A.locator('#import-go')).to_have_text('Save 62'); expect(A.locator('#import-list')).to_contain_text('photo cut off'); expect(A.locator('.import-name')).to_have_count(1); shot(A, 'import'); ok('the file is listed for checking before anything is saved')
    row = A.locator('#import .ing'); row.locator('.r-amount').fill('1/2'); expect(A.locator('#import .ing.check')).to_have_count(0)
    A.locator('#import-list input[type=checkbox]').nth(1).uncheck(); expect(A.locator('.import-name')).to_have_count(0); expect(A.locator('#import-go')).to_have_text('Save 61'); A.locator('#import-list input[type=checkbox]').nth(1).check()
    A.click('.import-name button'); expect(A.locator('.import-name input')).to_have_value('Bacon'); A.locator('.import-name').scroll_into_view_if_needed(); shot(A, 'import-names'); ok('a line can be fixed, a recipe left out and a new name matched')
    assert A.evaluate('(() => { const d = document.querySelector("#import"); return d.scrollWidth <= d.clientWidth })()'), 'sideways scroll'
    A.click('#import-go'); expect(A.locator('#toast')).to_contain_text('62 recipes saved'); B.click('#tabs button[data-tab="recipes"]'); expect(B.locator('.recipe-row')).to_have_count(62, timeout=20000); ok('all 62 recipes reach the other phone')
    A.click('#toast-undo'); expect(B.locator('.recipe-row')).to_have_count(0, timeout=20000); ok('undo takes them all back')
    choose(B, FILE(RECIPES)); B.locator('#import .r-amount').fill('1/2'); shot(B, 'import-dark'); B.click('.import-name button'); B.click('#import-go'); expect(A.locator('.recipe-row')).to_have_count(62, timeout=20000)
    A.fill('#find', 'zorp stew'); A.locator('.recipe-row').click(); expect(A.locator('.line')).to_contain_text('Bacon'); A.click('#recipe-back'); A.fill('#find', 'zorp soup'); A.locator('.recipe-row').click(); expect(A.locator('.line').nth(1)).to_contain_text('1/2'); A.click('#recipe-back'); ok('the fixes are in the saved recipes')
    choose(A, FILE(RECIPES)); expect(A.locator('#import-go')).to_be_disabled(); expect(A.locator('#import-list')).to_contain_text('You already have this one'); shot(A, 'import-again'); A.click('#import-cancel'); ok('loading the same file again adds nothing')
    b.close()
print(f'{len(passed)} browser checks passed')
if errors: print('PAGE ERRORS', *errors, sep='\n'); sys.exit(1)
