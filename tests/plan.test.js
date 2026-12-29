const assert = require('assert'), C = require('../core.js'), P = require('../plan.js');
let n = 0, bad = 0;
const t = (name, f) => { n++; try { f(); } catch (e) { bad++; console.log('FAIL', name, '\n  ', e.message.split('\n').slice(0, 14).join('\n   ')); } };
const eq = assert.deepStrictEqual, NOW = 1_800_000_000_000, W = '2027-01-11', T = '2027-01-13';
const freeze = o => { Object.values(o || {}).forEach(v => v && typeof v === 'object' && freeze(v)); return Object.freeze(o); };
const ing = (amount, unit, name) => ({ amount, unit, name, said: '', group: '' });
const R = (id, title, serves, ingredients, f = {}) => ({ id, title, version: '', of: null, serves, tags: [], steps: [], ingredients, createdAt: 1, updatedAt: 1, ...f });
const base = () => ({ ...C.applyOps({ stores: [], ingredients: [], items: [], home: null }, C.seedOps(NOW)), meals: [], recipes: [
  R('curry', 'Test curry', 4, [ing('500', 'g', 'Chicken'), ing('2', '', 'Onions'), ing('2', 'tbsp', 'Soy sauce'), ing('1', 'cup', 'Water'), ing('', '', 'Cilantro')]),
  R('stew', 'Test stew', 2, [ing('1', 'kg', 'Chicken'), ing('1', '', 'Onion'), ing('1/2', 'cup', 'Soy sauce')])] });
const plan = (s, id, day, f = {}) => { s = C.applyOps(s, P.addMeal(id, { week: P.weekOf(day || W), day }, { recipe: s.recipes.find(r => r.id === f.recipe), title: f.title, now: NOW + s.meals.length, by: 'one' })); return C.applyOps(s, P.editMeal(s.meals.find(m => m.id === id), { ...(f.serves ? { serves: f.serves } : {}), ...(f.loose ? { loose: f.loose } : {}) }, NOW + 1)); };
const build = (s, choice = {}, week = W, today = T) => C.applyOps(s, P.buildList(s, week, choice, { now: NOW + 9, by: 'one', today }).ops);
const items = s => Object.fromEntries(s.items.map(i => [i.id, i.amount]).sort());
const two = () => plan(plan(base(), 'a', '2027-01-11', { recipe: 'curry' }), 'b', '2027-01-12', { recipe: 'stew' });

t('weeks start on Monday, across years and clock changes', () => { eq(P.weekOf('2027-01-01'), '2026-12-28'); eq(P.weekOf('2027-01-11'), '2027-01-11'); eq(P.weekOf('2027-01-17'), '2027-01-11'); eq(P.daysOf('2026-12-28')[6], '2027-01-03'); eq(P.addDays('2027-03-14', 1), '2027-03-15'); eq(P.localDay(new Date(2027, 0, 5, 23, 59)), '2027-01-05'); });
for (const [sums, text] of [[{ g: 1500 }, '1 1/2 kg'], [{ g: 300 }, '300 g'], [{ each: 3 }, '3'], [{ tbsp: 2, cup: 0.5 }, '2/3 cup'], [{ tsp: 1, tbsp: 1 }, '1 1/3 tbsp'], [{ clove: 4, head: 1 }, '4 cloves + 1 head'], [{ cup: 2, g: 200 }, '2 cups + 200 g'], [{ lb: 1, g: 100 }, '554 g'], [{ oz: 8, lb: 1 }, '1 1/2 lb'], [{ can: 2 }, '2 cans'], [{ L: 1, ml: 500 }, '1 1/2 L'], [{ tbsp: 6 }, '6 tbsp'], [{}, '']]) t('amount ' + text, () => eq(P.amountText(sums), text));
t('two meals share one line per ingredient, with water left out', () => { const s = two(), l = P.needs(s, W); eq(l.map(e => [e.name, e.amount, e.from.length]), [['Chicken', '1 1/2 kg', 2], ['Cilantro', '', 1], ['Onions', '3', 2], ['Soy sauce', '2/3 cup', 2]]); });
t('servings scale one meal and leave the recipe alone', () => { const s = plan(base(), 'a', '2027-01-11', { recipe: 'curry', serves: 2 }); eq(P.needs(s, W).find(e => e.key === 'chicken').amount, '250 g'); eq(s.recipes[0].ingredients[0].amount, '500'); });
t('a free-text meal can carry its own shopping', () => { const s = plan(base(), 'a', null, { title: 'Something with squash', loose: ['1 butternut squash', 'sage'] }); eq(P.needs(s, W).map(e => [e.name, e.amount]), [['Butternut squash', '1'], ['Sage', '']]); eq(P.needs(s, '2027-01-18'), []); });
t('building the list twice changes nothing', () => { const s = build(two()); eq(items(s), { chicken: '1 1/2 kg', cilantro: '', onion: '3', 'soy-sauce': '2/3 cup' }); eq(P.buildList(s, W, {}, { now: NOW + 20, today: T }).ops.length, 1); eq(P.signature(s, W), P.listInfo(s, W).sig); });
t('removing a meal takes back only what it added', () => { let s = build(two()); s = build(C.applyOps(s, [{ op: 'delete', path: 'meals/a' }])); eq(items(s), { chicken: '1 kg', onion: '1', 'soy-sauce': '1/2 cup' }); });
t('your own items, edits and notes stay', () => {
  let s = C.applyOps(base(), C.addItem(base(), { name: 'Onions', amount: '5 kg', now: NOW }).ops); s.recipes = base().recipes; s = build(plan(s, 'a', '2027-01-11', { recipe: 'curry' }));
  eq(items(s).onion, '5 kg'); s = C.applyOps(s, C.editItem(s, 'chicken', { name: 'Chicken', amount: '2 packs', note: '', stores: ['costco'], section: 'Meat and fish' }, NOW).ops);
  s = build(plan(s, 'b', '2027-01-12', { recipe: 'stew' })); eq(items(s).chicken, '2 packs'); s = build(C.applyOps(s, [{ op: 'delete', path: 'meals/a' }, { op: 'delete', path: 'meals/b' }])); eq(items(s), { chicken: '2 packs', onion: '5 kg' });
});
t('what is bought stays bought, unless more is needed', () => {
  let s = build(plan(base(), 'a', '2027-01-11', { recipe: 'curry' })); s = C.applyOps(s, C.setBought(s.items.find(i => i.id === 'onion'), true, NOW)); const need = P.needs(s, W).find(e => e.key === 'onion'); eq(P.gotIt(s, W, need), true);
  s = build(s, { skip: ['onion'] }); eq(s.items.find(i => i.id === 'onion').bought, true); s = plan(s, 'b', '2027-01-12', { recipe: 'stew' }); eq(P.gotIt(s, W, P.needs(s, W).find(e => e.key === 'onion')), false);
});
t('two weeks add up, and a week that is over stops counting', () => {
  let s = build(plan(base(), 'a', '2027-01-11', { recipe: 'curry' })); s = plan(s, 'b', '2027-01-18', { recipe: 'stew' }); s = build(s, {}, '2027-01-18'); eq(items(s).chicken, '1 1/2 kg');
  s = build(s, {}, '2027-01-18', '2027-01-18'); eq(items(s).chicken, '1 kg'); eq(items(s).cilantro, '');
});
t('staples: only low and out reach the list, and buying one means you have it', () => {
  let s = build(two(), { staples: { 'soy-sauce': 'have', 'olive-oil': 'out' }, names: { 'olive-oil': 'Olive oil' } }); eq(Object.keys(items(s)), ['chicken', 'cilantro', 'olive-oil', 'onion']); eq(s.ingredients.find(g => g.id === 'soy-sauce').staple, 'have');
  s = C.applyOps(s, C.setBought(s.items.find(i => i.id === 'olive-oil'), true, NOW)); eq(s.ingredients.find(g => g.id === 'olive-oil').staple, 'have');
  s = C.applyOps(s, C.setBought(s.items.find(i => i.id === 'olive-oil'), false, NOW)); eq(s.ingredients.find(g => g.id === 'olive-oil').staple, 'out');
  s = build(s, { staples: { 'soy-sauce': 'low' } }); eq(items(s)['soy-sauce'], '');
});
t('a changed store is used and remembered', () => { let s = build(two(), { stores: { chicken: ['costco'], onion: ['walmart', 'superstore'] } }); eq(s.items.find(i => i.id === 'chicken').stores, ['costco']); eq(s.ingredients.find(g => g.id === 'onion').stores, ['walmart', 'superstore']); s = build(s, { stores: { chicken: ['walmart'] } }); eq(s.items.find(i => i.id === 'chicken').stores, ['walmart']); });
t('an unticked item stays off and is remembered', () => { const s = build(build(two()), { skip: ['cilantro'] }); assert(!('cilantro' in items(s))); eq(P.listInfo(s, W).skip, ['cilantro']); eq(P.signature(s, W), P.listInfo(s, W).sig); });
t('undo puts everything back', () => { const s = build(two()), more = plan(s, 'c', null, { title: 'x', loose: ['2 leeks', '3 onions'] }), ops = P.buildList(more, W, { skip: ['cilantro'] }, { now: NOW, today: T }).ops, back = C.applyOps(C.applyOps(more, ops), P.undoOf(more, ops, W)); const by = (a, b) => a.id < b.id ? -1 : 1; eq([...back.items].sort(by), [...more.items].sort(by)); eq([...back.ingredients].sort(by), [...more.ingredients].sort(by)); eq(back.home.lists[W], more.home.lists[W]); });
t('a removed recipe leaves the meal its title', () => { const s = two(); s.recipes = []; eq(P.label(s, s.meals[0]), 'Test curry'); eq(P.needs(s, W), []); });
t('changing a recipe makes the list out of date', () => { const s = build(two()); s.recipes[0] = { ...s.recipes[0], ingredients: [...s.recipes[0].ingredients, ing('1', '', 'Lime')] }; assert(P.signature(s, W) !== P.listInfo(s, W).sig); });
t('a renamed item is yours from then on', () => { let s = build(two()); s = C.applyOps(s, C.editItem(s, 'onion', { name: 'Leeks', amount: '3', note: '', stores: [], section: 'Produce' }, NOW).ops); assert(!s.items.find(i => i.id === 'leek').plan); });
t('the database never gets undefined, an empty name or a changed input', () => { const s = freeze(two()), { ops } = P.buildList(s, W, { staples: { salt: 'low' } }, { now: NOW, today: T }); eq(JSON.parse(JSON.stringify(ops)), ops); assert(!/"":/.test(JSON.stringify(ops))); });

console.log(`${n - bad} of ${n} passed`); process.exit(bad ? 1 : 0);
