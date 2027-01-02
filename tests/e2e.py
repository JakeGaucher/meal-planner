"""Two simulated iPhones against the local emulators. Fails on any page error or console error."""
import json, os, re, sys, time, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import serve
from playwright.sync_api import sync_playwright, expect
SHOTS = os.environ.get('SHOTS', '/tmp/shots'); os.makedirs(SHOTS, exist_ok=True)
CHROME = os.environ.get('CHROME'); PORT = 8700; URL = f'http://127.0.0.1:{PORT}/meal-planner/'
op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
def req(method, url, body=None):
    r = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None, headers={'Authorization': 'Bearer owner', 'Content-Type': 'application/json'})
    return op.open(r).read()
req('DELETE', 'http://127.0.0.1:8085/emulator/v1/projects/demo-meal/databases/(default)/documents')
req('DELETE', 'http://127.0.0.1:9099/emulator/v1/projects/demo-meal/accounts')
for uid, mail in (('FIRST_USER_ID', 'one@example.com'), ('SECOND_USER_ID', 'two@example.com'), ('stranger', 'three@example.com')):
    req('POST', 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-meal/accounts', {'localId': uid, 'email': mail, 'password': 'test-pass-1'})
serve.start(PORT)
# Counts list documents stored on the phone.
CACHED = "indexedDB.databases().then(async l=>{let n=0;for(const {name} of l.filter(d=>d.name.startsWith('firestore/'))){const d=await new Promise(r=>{const q=indexedDB.open(name);q.onsuccess=()=>r(q.result)});if(d.objectStoreNames.contains('remoteDocumentsV14'))n+=await new Promise(r=>{const q=d.transaction('remoteDocumentsV14').objectStore('remoteDocumentsV14').count();q.onsuccess=()=>r(q.result)});d.close()}return n})"
errors, passed = [], []
def ok(name): passed.append(name); print('ok  ', name)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME) if CHROME else p.chromium.launch()
    def phone(name, device='iPhone 14', scheme='light'):
        d = dict(p.devices[device]); d.pop('default_browser_type', None); d['device_scale_factor'] = 1
        c = b.new_context(**d, color_scheme=scheme, accept_downloads=True); g = c.new_page(); g.set_default_timeout(10000)
        g.on('pageerror', lambda e: errors.append(f'{name}: {e}'))
        def con(m):
            offline_noise = 'ERR_INTERNET_DISCONNECTED' in m.text or 'Could not reach Cloud Firestore' in m.text or 'status of 400' in m.text
            if m.type == 'error' and not offline_noise: errors.append(f'{name}: {m.text}')
        g.on('console', con); return c, g
    def signin(g, mail, pw='test-pass-1'):
        g.goto(URL); g.fill('#email', mail); g.fill('#password', pw); g.click('#signin-go')
    shopping = lambda g: g.evaluate("getComputedStyle(document.querySelector('#shop')).visibility==='visible' && !document.querySelector('#shop').inert")
    def home(g):
        if shopping(g): g.click('#back')
        expect(g.locator('#shop')).to_be_hidden()
    def goto(g, store): home(g); g.locator('.store-row', has=g.locator('b', has_text=re.compile(f'^{store}$'))).click(); expect(g.locator('#shop-name')).to_have_text(store); g.wait_for_timeout(350)
    def add(g, t): i = '#add-shop-text' if shopping(g) else '#add-home-text'; g.fill(i, t); g.press(i, 'Enter')
    row = lambda g, n: g.locator('#list .row', has=g.locator('[data-tick] span', has_text=re.compile(f'^{n}')))
    tick = lambda g, n: row(g, n).locator('.tick').click()
    edit = lambda g, n: row(g, n).locator('.more').click()
    count = lambda g, store: g.locator('.store-row', has=g.locator('b', has_text=re.compile(f'^{store}$'))).locator('em')
    def touch(g, x0, x1, y0=300, y1=300, ms=10):
        c = g.context.new_cdp_session(g); f = lambda t, *p: c.send('Input.dispatchTouchEvent', {'type': t, 'touchPoints': [{'x': p[0], 'y': p[1]}] if p else []})
        f('touchStart', x0, y0)
        for k in range(1, 11): f('touchMove', x0 + (x1 - x0) * k / 10, y0 + (y1 - y0) * k / 10); g.wait_for_timeout(ms)
        f('touchEnd'); g.wait_for_timeout(400)
    cA, A = phone('A'); cB, B = phone('B', 'iPhone SE')

    signin(A, 'one@example.com', 'wrong'); expect(A.locator('#signin-error')).to_be_visible(); A.screenshot(path=f'{SHOTS}/signin.png'); ok('wrong password is explained')
    signin(A, 'one@example.com'); expect(A.locator('.store-row')).to_have_count(5); expect(A.locator('#sync')).to_have_text('Nothing to get'); ok('first sign-in creates five stores')
    A.screenshot(path=f'{SHOTS}/empty.png')
    signin(B, 'two@example.com'); expect(B.locator('.store-row')).to_have_count(5)
    t = time.time(); add(A, '2 kg onions'); expect(count(B, 'No store yet')).to_have_text('1'); ok(f'item reaches the other phone ({time.time()-t:.1f}s here)')
    A.screenshot(path=f'{SHOTS}/ask.png'); A.click('#ask button:has-text("Local stores")'); expect(count(B, 'Local stores')).to_have_text('1'); expect(B.locator('.store-row')).to_have_count(5); ok('a new item asks for its store once')
    add(A, 'onion'); expect(A.locator('#toast')).to_contain_text('already on the list'); expect(A.locator('#sync')).to_have_text('1 to get'); ok('no duplicate for another spelling')

    A.click('#open-paste'); A.fill('#paste-text', 'Walmart / Superstore\n- [ ] Milk 2\n- [x] Butter\nBananas\n12 eggs\nPaper towels\nCostco list\nRice 10 kg\nFrozen peas\nAsian market\nBok choy\nToasted sesame seed oil from the brand with the yellow label')
    expect(A.locator('#paste-go')).to_have_text('Add 8 items'); A.screenshot(path=f'{SHOTS}/paste.png'); A.click('#paste-go')
    expect(B.locator('#sync')).to_have_text('9 to get'); expect(count(B, 'Costco')).to_have_text('2'); ok('pasted Notes list arrives on the other phone, ticked line skipped')
    A.wait_for_timeout(3600); A.screenshot(path=f'{SHOTS}/home.png')
    goto(B, 'Superstore'); expect(row(B, 'Milk')).to_contain_text('or Walmart'); goto(A, 'Walmart'); tick(B, 'Milk'); expect(A.locator('.row.on')).to_contain_text('Milk'); expect(A.locator('#shop-left')).to_have_text('3 to get'); ok('either-store item bought at one store leaves the other')
    A.screenshot(path=f'{SHOTS}/store.png')
    tick(A, 'Milk'); expect(B.locator('.row.on')).to_have_count(0); ok('un-tick puts it back')
    add(A, 'Yogurt'); expect(row(A, 'Yogurt')).to_be_visible(); home(A); expect(count(A, 'Walmart')).to_have_text('5'); ok('adding inside a store puts it on that store')

    # Categories
    goto(A, 'Walmart'); goto(B, 'Walmart'); under = lambda g, n: row(g, n).evaluate("r=>{while(r&&r.tagName!=='H2')r=r.previousElementSibling;return r.textContent}")
    add(A, 'Zorp'); expect(row(B, 'Zorp')).to_be_visible(); assert under(B, 'Zorp') == 'Other' and under(B, 'Milk') == 'Dairy and eggs'
    edit(A, 'Zorp'); A.select_option('#edit-section', 'Frozen'); A.click('#edit-form .primary'); expect(B.locator('#list h2', has_text='Frozen')).to_be_visible(); assert under(B, 'Zorp') == 'Frozen'
    add(B, 'Spicy zorp'); expect(row(A, 'Spicy zorp')).to_be_visible(); assert under(A, 'Spicy zorp') == 'Frozen'
    for n in ('Zorp', 'Spicy zorp'): edit(A, n); A.click('#edit-remove'); expect(row(B, n)).to_have_count(0)
    A.wait_for_timeout(300); ok('a changed category is remembered and used for a similar item on the other phone')
    tick(A, 'Milk'); A.wait_for_timeout(900); assert 'line-through' in row(A, 'Milk').locator('span').evaluate('e=>getComputedStyle(e).textDecorationLine'); A.screenshot(path=f'{SHOTS}/checked.png'); tick(A, 'Milk'); expect(B.locator('.row.on')).to_have_count(0); home(A); home(B); ok('a checked item is struck through')

    # Swipe back
    goto(A, 'Walmart'); touch(A, 120, 320); expect(A.locator('#shop')).to_be_hidden(); expect(count(A, 'Walmart')).to_have_text('5')
    goto(A, 'Walmart'); touch(A, 120, 160, ms=60); assert shopping(A); touch(A, 200, 206, 420, 260); assert shopping(A); touch(A, 300, 100); assert shopping(A); expect(A.locator('.row.on')).to_have_count(0); ok('swipe right goes back; short, vertical and left swipes do not; none tick an item')

    goto(A, 'Local stores'); edit(A, 'Onions'); A.fill('#edit-amount', '3 kg'); A.fill('#edit-note', 'red ones'); A.click('#edit-stores button:has-text("Asian market")'); A.screenshot(path=f'{SHOTS}/edit.png'); A.click('#edit-form .primary')
    goto(B, 'Asian market'); expect(row(B, 'Onions')).to_contain_text('3 kg'); expect(row(B, 'Onions')).to_contain_text('red ones · or Local stores'); ok('edit reaches the other phone')
    edit(A, 'Onions'); A.fill('#edit-name', 'rice'); A.click('#edit-form .primary'); expect(A.locator('#edit-error')).to_contain_text('already'); A.click('#edit-cancel'); ok('rename onto another item is refused')
    goto(A, 'Walmart'); goto(B, 'Walmart'); edit(A, 'Bananas'); A.click('#edit-remove'); expect(row(B, 'Bananas')).to_have_count(0); A.click('#toast-undo'); expect(row(B, 'Bananas')).to_be_visible(); ok('remove, then undo')

    # Offline
    goto(B, 'Costco'); goto(A, 'Costco')
    B.wait_for_function('navigator.serviceWorker.controller !== null'); cB.set_offline(True); expect(B.locator('#shop-left')).to_have_text('Offline')
    tick(B, 'Rice'); add(B, 'Limes 6'); expect(row(B, 'Limes')).to_be_visible()
    add(A, 'limes'); add(A, 'Tofu'); edit(A, 'Rice'); A.fill('#edit-note', 'jasmine'); A.click('#edit-form .primary')
    B.reload(); expect(B.locator('#shop-name')).to_have_text('Costco'); expect(B.locator('.row.on')).to_contain_text('Rice'); expect(row(B, 'Limes')).to_be_visible(); B.wait_for_timeout(300); B.screenshot(path=f'{SHOTS}/offline.png'); ok('offline phone reopens on the same store with its unsent changes, still signed in')
    cB.set_offline(False)
    for g in (A, B):
        expect(g.locator('.row.on')).to_contain_text('jasmine', timeout=30000); expect(row(g, 'Tofu')).to_be_visible(timeout=30000); expect(row(g, 'Limes')).to_have_count(1)
    expect(B.locator('#shop-left')).to_have_text('3 to get', timeout=30000); ok('both phones agree after reconnecting; both edits to Rice kept')
    home(A); home(B)

    # Recipes
    tab = lambda g, n: g.click(f'#tabs button[data-tab="{n}"]')
    home(A); home(B); tab(A, 'recipes'); tab(B, 'recipes'); expect(A.locator('#recipe-list')).to_contain_text('No recipes yet'); A.screenshot(path=f'{SHOTS}/recipes-empty.png')
    A.click('#new-recipe'); A.fill('#r-text', 'https://example.com/soup'); A.click('#r-go'); expect(A.locator('#r-read')).to_contain_text('can’t read other websites')
    A.fill('#r-text', 'Test Noodle Soup\nServes 4\nIngredients\n1 1/2 cups chicken broth\n2 large eggs, beaten\n1 pack zorp noodles (about 200 g)\nLarge handful fresh cilantro leaves and tender stems (plus extra for garnish)\nInstructions\n1. Boil the broth.\n2. Add everything else and serve.'); A.click('#r-go')
    expect(A.locator('#r-rows .ing')).to_have_count(4); expect(A.locator('#r-title')).to_have_value('Test Noodle Soup'); expect(A.locator('#r-serves')).to_have_value('4')
    names = lambda g: g.locator('.r-name').evaluate_all('l=>l.map(i=>i.value)'); print(names(A)); assert 'Cilantro' in names(A) and 'Eggs' in names(A)
    expect(A.locator('.ing.check')).to_have_count(1); A.screenshot(path=f'{SHOTS}/recipe-new.png'); A.locator('.ing.check').scroll_into_view_if_needed(); A.screenshot(path=f'{SHOTS}/recipe-rows.png'); ok('a pasted recipe becomes one row per ingredient, unknown name marked')
    A.reload(); expect(A.locator('#recipe-form')).to_be_visible(); expect(A.locator('#r-rows .ing')).to_have_count(4); expect(A.locator('#r-title')).to_have_value('Test Noodle Soup'); ok('an unsaved recipe survives iOS closing the app')
    A.locator('.ing.check .r-name').fill('Rice noodles'); expect(A.locator('.ing.check')).to_have_count(0); A.locator('.r-amount').first.fill('2'); A.fill('#r-tags', 'Quick, soup')
    A.click('#r-add'); A.locator('.r-name').last.fill('1/2 cup sour cream'); A.locator('.r-name').last.press('Enter'); expect(A.locator('.ing')).to_have_count(6); assert names(A)[4] == 'Sour cream', names(A); expect(A.locator('.r-amount').nth(4)).to_have_value('1/2')
    A.locator('#recipe-form .primary').click(); expect(A.locator('#recipe-title')).to_have_text('Test Noodle Soup'); expect(A.locator('.line')).to_have_count(5); A.wait_for_timeout(500); A.screenshot(path=f'{SHOTS}/recipe.png')
    B.locator('.recipe-row').click(); expect(B.locator('.line')).to_have_count(5); expect(B.locator('#recipe-body')).to_contain_text('Large handful fresh cilantro'); ok('rows can be corrected and added; the saved recipe reaches the other phone')
    A.click('#recipe-vary'); A.locator('#recipe-form .primary').click(); expect(A.locator('#r-error')).to_contain_text('different'); A.fill('#r-version', 'With tofu'); A.locator('.r-name').first.fill('Tofu'); A.screenshot(path=f'{SHOTS}/recipe-vary.png'); A.locator('#recipe-form .primary').click()
    expect(A.locator('.chips button')).to_have_count(2); expect(B.locator('.chips button')).to_have_count(2); expect(A.locator('.line').first).not_to_contain_text('broth'); expect(B.locator('.line').first).to_contain_text('broth'); A.wait_for_timeout(300); A.screenshot(path=f'{SHOTS}/recipe-versions.png'); ok('a variation is saved beside the original')
    touch(A, 120, 320); expect(A.locator('#recipe')).to_be_hidden(); A.wait_for_timeout(300); A.screenshot(path=f'{SHOTS}/recipes.png'); expect(A.locator('.recipe-row')).to_have_count(1); expect(A.locator('.recipe-row')).to_contain_text('2 versions')
    A.fill('#find', 'tofu'); A.locator('.recipe-row').click(); expect(A.locator('.chips [aria-pressed=true]')).to_have_text('With tofu'); A.click('#recipe-back'); A.fill('#find', 'beef'); expect(A.locator('#recipe-list')).to_contain_text('No recipe matches'); A.fill('#find', ''); ok('search finds an ingredient and opens that version; swipe goes back')
    B.click('#recipe-back'); B.click('#new-recipe'); B.fill('#r-text', 'Ingredients\n1 pack zorp noodles\n2 cups chicken broth'); B.click('#r-go'); expect(B.locator('.ing')).to_have_count(2); assert names(B) == ['Rice noodles', 'Chicken stock'], names(B); B.fill('#r-title', 'Second'); B.screenshot(path=f'{SHOTS}/recipe-new-se.png'); ok('a name corrected on one phone is known on the other')
    B.click('#r-cancel'); expect(B.locator('#recipe-form')).to_be_hidden(); B.click('#toast-undo'); expect(B.locator('#r-title')).to_have_value('Second'); B.click('#r-cancel'); ok('cancel can be undone')
    A.locator('.recipe-row').click(); A.click('#recipe-edit'); A.click('#r-remove'); expect(B.locator('#recipe-list')).not_to_contain_text('versions'); expect(B.locator('.recipe-row')).to_have_count(1); expect(B.locator('.recipe-row')).to_contain_text('Tofu'); A.click('#toast-undo'); expect(B.locator('#recipe-list')).to_contain_text('2 versions'); expect(B.locator('.recipe-row')).to_have_count(1); ok('removing the original keeps the variation, and undo brings it back')
    cB.set_offline(True); B.click('#new-recipe'); B.fill('#r-title', 'Offline stew'); B.locator('#recipe-form .primary').click(); expect(B.locator('#recipe-title')).to_have_text('Offline stew'); B.wait_for_timeout(500); B.reload(); expect(B.locator('#recipe-title')).to_have_text('Offline stew'); cB.set_offline(False); expect(A.locator('.recipe-row')).to_have_count(2, timeout=30000); B.click('#recipe-back'); ok('a name-only recipe saved offline arrives later')
    for g in (A, B): assert g.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'sideways scroll'
    A.reload(); expect(A.locator('#recipe-list')).to_be_visible(); tab(A, 'groceries'); tab(B, 'groceries'); expect(A.locator('.store-row').first).to_be_visible(); ok('the app reopens on the last tab')

    # Settings and export
    A.click('#open-settings'); A.fill('#store-name', 'Bakery'); A.click('#store-add button'); expect(B.locator('#stores')).to_contain_text('Bakery')
    A.click('[aria-label="Move Costco up"]'); expect(B.locator('.store-row').nth(1)).to_contain_text('Costco'); A.screenshot(path=f'{SHOTS}/settings.png')
    with A.expect_download() as dl: A.click('#export')
    data = json.load(open(dl.value.path())); assert len(data['items']) == 12 and len(data['stores']) == 6, (len(data['items']), len(data['stores'])); expect(A.locator('#backup-age')).to_contain_text('today'); ok('stores can be added and moved; export holds everything')
    goto(B, 'Costco'); A.click('[aria-label="Remove Costco"]'); expect(B.locator('#shop')).to_be_hidden(); expect(count(B, 'No store yet')).to_have_text('3'); A.click('#toast-undo'); expect(count(B, 'Costco')).to_have_text('3'); ok('removing a store keeps its items, undo restores it')
    goto(A, 'Walmart'); B.fill('#add-home-text', 'yog'); expect(B.locator('#suggest')).to_be_hidden(); tick(A, 'Yogurt'); expect(count(B, 'Walmart')).to_have_text('4'); B.fill('#add-home-text', '2 yog'); B.click('#suggest button:has-text("Yogurt")'); expect(row(A, 'Yogurt')).to_contain_text('2'); ok('typing suggests known items that are not on the list')
    for g in (A, B): assert g.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'sideways scroll'
    small = B.evaluate("[...document.querySelectorAll('#app button')].filter(b=>b.offsetParent&&(b.offsetHeight<40||b.offsetWidth<40)).map(b=>b.textContent)"); assert not small, small; ok('no sideways scroll, tap targets at least 40px')

    # Reopen, update, sign out, stranger
    B.close(); B = cB.new_page(); B.on('pageerror', lambda e: errors.append(str(e))); B.goto(URL); expect(B.locator('#app')).to_be_visible(); ok('stays signed in after closing')
    serve.H.bump = b"'9.9.9'"; B.evaluate('navigator.serviceWorker.getRegistration().then(r=>r.update())'); expect(B.locator('#update')).to_be_visible(); B.screenshot(path=f'{SHOTS}/update.png')
    with B.expect_navigation(): B.click('#reload')
    expect(B.locator('#app')).to_be_visible(); assert B.evaluate('caches.keys()') == ['meal-planner-9.9.9']; ok('update banner loads the new version')
    assert B.evaluate(CACHED) > 0, 'cache check is not measuring anything'
    B.click('#open-settings'); B.click('#signout'); expect(B.locator('#signin')).to_be_visible(); B.wait_for_timeout(500)
    left = B.evaluate(CACHED); assert left == 0, left; ok('sign out clears the lists from the phone')
    cC, C = phone('C', scheme='dark'); signin(C, 'three@example.com'); expect(C.locator('#message')).to_contain_text('not on the list'); assert 'Toasted sesame' not in C.content() and 'Noodle Soup' not in C.content(); ok('a third account sees nothing')
    cD, D = phone('D', scheme='dark'); signin(D, 'one@example.com'); goto(D, 'Asian market'); tick(D, 'Bok choy'); D.wait_for_timeout(800); expect(row(D, 'Onions')).to_be_visible(); D.screenshot(path=f'{SHOTS}/dark.png')
    home(D); tab(D, 'recipes'); D.locator('.recipe-row').last.click(); D.wait_for_timeout(500); D.screenshot(path=f'{SHOTS}/recipe-dark.png'); D.click('#recipe-edit'); D.screenshot(path=f'{SHOTS}/recipe-edit-dark.png'); D.click('#r-cancel'); cD.close()
    # Before the recipe rules are published, the groceries must keep working.
    rules = open(os.path.join(serve.ROOT, 'firestore.rules')).read(); older = rules.replace(", 'recipes', 'meals'", ''); assert older != rules
    publish = lambda text: req('PUT', 'http://127.0.0.1:8085/emulator/v1/projects/demo-meal:securityRules', {'rules': {'files': [{'name': 'firestore.rules', 'content': text}]}})
    try:
        publish(older); cE, E = phone('E'); errors_before = len(errors); signin(E, 'one@example.com'); expect(E.locator('.store-row').first).to_be_visible(); add(E, 'Plums'); expect(E.locator('#sync')).to_contain_text('to get')
        tab(E, 'recipes'); expect(E.locator('#recipes-setup')).to_be_visible(); expect(E.locator('#new-recipe')).to_be_hidden(); E.screenshot(path=f'{SHOTS}/recipes-setup.png')
        del errors[errors_before:]
    finally: publish(rules)
    E.click('#recipes-retry'); expect(E.locator('.recipe-row')).to_have_count(2); ok('groceries work before the recipe rules are published; Try again opens the recipes after'); D = E
    # Speed with a large list
    ms = D.evaluate("""async()=>{const C=Core,now=Date.now();let s=C.applyOps({stores:[],ingredients:[],items:[],home:{}},C.seedOps(now));const l=[];for(let i=0;i<300;i++)l.push({name:'thing number '+i+' q',amount:'2',stores:['costco']});s=C.applyOps(s,C.addMany(s,l,{now}).ops);const t=performance.now();for(let i=0;i<20;i++)C.view(s,'all',now);return (performance.now()-t)/20}"""); assert ms < 50; ok(f'300-item list computed in {ms:.1f} ms')
    b.close()
print(f'{len(passed)} browser checks passed'); 
if errors: print('PAGE ERRORS', *errors, sep='\n'); sys.exit(1)
