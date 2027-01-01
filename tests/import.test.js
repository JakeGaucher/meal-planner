const assert = require('assert'), C = require('../core.js'), R = require('../reader.js'), I = require('../import.js');
let n = 0, bad = 0;
const t = (name, f) => { n++; try { f(); } catch (e) { bad++; console.log('FAIL', name, '\n  ', e.message.split('\n').slice(0, 14).join('\n   ')); } };
const eq = assert.deepStrictEqual, NOW = 1_800_000_000_000, W = { now: NOW, by: 'one' };
const freeze = o => { Object.values(o || {}).forEach(v => v && typeof v === 'object' && freeze(v)); return Object.freeze(o); };
const base = () => ({ ...C.applyOps({ stores: [], ingredients: [], items: [], home: null }, C.seedOps(NOW)), recipes: [], meals: [] });
const ing = (amount, unit, name, f = {}) => ({ amount, unit, name, said: `${amount} ${unit} ${name}`.trim(), ...f });
const soup = { title: 'Zorp soup', serves: 4, tags: ['Quick'], steps: ['Boil it.'], ingredients: [ing('2', 'cup', 'Chicken broth'), ing('1', 'pack', 'Smoked zorp'), ing('', 'cup', 'Flour', { check: 'Amount is smudged', said: '? cup flour' })] };
const stew = { title: 'Zorp stew', ingredients: [ing('200', 'g', 'smoked zorp'), ing('3', '', 'Streaky bacon')], steps: ['Stew it.'] };
const file = (recipes, f = {}) => JSON.stringify({ app: 'meal-planner', kind: 'recipes', recipes, ...f });
const read = (...r) => I.readFile(file(r)).recipes;
const load = (s, recipes, choice = {}) => I.build(s, recipes, { picked: I.check(s, recipes).map(x => x.id), ...choice }, W);
const names = r => r.ingredients.map(i => i.name);

t('other files are refused with a reason', () => {
  for (const raw of ['', 'hello', 'null', '[]', '{"app":"other"}']) assert.match(I.readFile(raw).error, /isn’t a recipe file/);
  assert.match(I.readFile(JSON.stringify(C.exportData(base(), NOW))).error, /backup/); assert.match(I.readFile(file([])).error, /no recipes/);
  assert.match(I.readFile(file([soup, { title: ' ' }])).error, /Recipe 2 has no name/); assert.match(I.readFile(file([{ title: 'A', ingredients: [ing('1', 'scoop', 'X')] }])).error, /Recipe 1 \(A\).*scoop/); assert.match(I.readFile(file([{ title: 'A', ingredients: [{}] }])).error, /no name/);
});
t('a file with odd values is still safe to save', () => {
  const r = I.readFile('\uFEFF' + file([{ title: 7, serves: 'x', tags: 'no', steps: [null, 'Go'], ingredients: [{ name: 'Salt', amount: 2 }] }])).recipes; eq(r[0].title, '7'); eq(r[0].steps, ['Go']); eq(r[0].ingredients[0].amount, '2');
  const { ops } = load(base(), r); eq(JSON.parse(JSON.stringify(ops)), ops);
});
t('recipes are saved whole, with known names tidied', () => {
  const s0 = freeze(base()), r = load(s0, read(soup, stew)), s = C.applyOps(s0, r.ops); eq(r.count, 2);
  const a = s.recipes.find(x => x.title === 'Zorp soup'); eq(names(a), ['Chicken stock', 'Smoked zorp', 'Flour']); eq(a.serves, 4); eq(a.tags, ['quick']); eq(a.addedBy, 'one'); eq(a.ingredients[2].amount, ''); eq(a.ingredients[2].said, '? cup flour'); assert(!('check' in a.ingredients[2])); assert(!('notes' in a));
});
t('a new name is stored once, however often it is used', () => { const s = C.applyOps(base(), load(base(), read(soup, stew)).ops); eq(s.ingredients.map(g => g.id).sort(), ['smoked-zorp', 'streaky-bacon']); });
t('loading the same file again changes nothing, on either phone', () => {
  const recipes = read(soup, stew), one = load(base(), recipes), s = C.applyOps(base(), one.ops); eq(load(s, recipes).ops, []); eq(I.check(s, recipes).map(x => x.status), ['have', 'have']);
  eq(C.applyOps(s, load(base(), recipes).ops).recipes.length, 2); // both phones offline
});
t('a loaded recipe that was renamed is not loaded again', () => { let s = C.applyOps(base(), load(base(), read(soup)).ops); s = C.applyOps(s, [{ op: 'update', path: 'recipes/' + s.recipes[0].id, data: { title: 'Our soup' } }]); eq(I.check(s, read(soup))[0].status, 'have'); });
t('your own recipe is never overwritten', () => { const s = C.applyOps(base(), [{ op: 'set', path: 'recipes/r1', data: { title: 'ZORP  Soup', version: '', of: null, tags: [], steps: ['Mine'], ingredients: [], createdAt: 1 } }]); eq(load(s, read(soup)).ops, []); });
t('a recipe that is only a name is filled in, keeping its tags', () => { const s = C.applyOps(base(), [{ op: 'set', path: 'recipes/r1', data: { title: 'Zorp soup', version: '', of: null, serves: null, tags: ['mine'], steps: [], ingredients: [], createdAt: 1 } }]); eq(I.check(s, read(soup))[0].status, 'fill'); const after = C.applyOps(s, load(s, read(soup)).ops); eq(after.recipes.length, 1); eq(after.recipes[0].id, 'r1'); eq(after.recipes[0].tags, ['mine', 'quick']); eq(after.recipes[0].steps, ['Boil it.']); });
t('the same name twice in a file is used once', () => { const r = read(soup, { ...stew, title: 'zorp soups' }); eq(I.check(base(), r).map(x => x.status), ['new', 'twice']); const s = C.applyOps(base(), load(base(), r).ops); eq(s.recipes.length, 1); eq(s.recipes[0].steps, ['Boil it.']); });
t('only picked recipes are saved', () => { const r = read(soup, stew), s = C.applyOps(base(), load(base(), r, { picked: [I.check(base(), r)[1].id] }).ops); eq(s.recipes.map(x => x.title), ['Zorp stew']); });
t('new names are listed once, with the closest known name', () => { const l = I.newNames(base(), read(soup, stew)); eq(l.map(x => [x.name, x.like, x.recipes.length]), [['Smoked zorp', '', 2], ['Streaky bacon', 'Bacon', 1]]); });
t('a corrected name applies everywhere and is remembered', () => {
  const s = C.applyOps(base(), load(base(), read(soup, stew), { names: { 'streaky-bacon': 'bacon', 'smoked-zorp': 'Zorp' } }).ops);
  eq(names(s.recipes.find(r => r.title === 'Zorp stew')), ['Zorp', 'Bacon']); eq(names(s.recipes.find(r => r.title === 'Zorp soup'))[1], 'Zorp'); eq(s.ingredients.map(g => g.id).sort(), ['bacon', 'zorp']);
  eq(R.readIngredient('1 pack smoked zorp', R.nameTable(s.ingredients)).name, 'Zorp'); eq(I.newNames(s, read(soup, stew)), []);
});
t('a cleared name keeps the one in the file', () => { const s = C.applyOps(base(), load(base(), read(stew), { names: { 'streaky-bacon': '  ' } }).ops); eq(names(s.recipes[0])[1], 'Streaky bacon'); });
t('a checked line is saved as corrected', () => { const r = read(soup), id = I.check(base(), r)[0].id, s = C.applyOps(base(), load(base(), r, { rows: { [id + '/2']: { amount: '3', unit: 'tbsp', name: 'plain flour' } } }).ops), i = s.recipes[0].ingredients[2]; eq([i.amount, i.unit, i.name], ['3', 'tbsp', 'Flour']); });
t('undo puts everything back', () => { let s = C.applyOps(base(), [{ op: 'set', path: 'ingredients/bacon', data: { name: 'Bacon', aliases: [], stores: ['costco'], section: 'Meat and fish', createdAt: 1 } }, { op: 'set', path: 'recipes/r1', data: { title: 'Zorp soup', version: '', of: null, serves: null, tags: [], steps: [], ingredients: [], createdAt: 1 } }]); const r = load(s, read(soup, stew), { names: { 'streaky-bacon': 'Bacon' } }), after = C.applyOps(s, r.ops); assert(after.ingredients.find(g => g.id === 'bacon').aliases.length); eq(C.applyOps(after, r.undo), s); });

console.log(`${n - bad} of ${n} passed`); process.exit(bad ? 1 : 0);
