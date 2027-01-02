const assert = require('assert'), C = require('../core.js');
let n = 0, bad = 0;
const t = (name, f) => { n++; try { f(); } catch (e) { bad++; console.log('FAIL', name, '\n  ', e.message.split('\n').slice(0, 12).join('\n   ')); } };
const eq = assert.deepStrictEqual, NOW = 1_800_000_000_000;
const seeded = () => C.applyOps({ stores: [], ingredients: [], items: [], home: null }, C.seedOps(NOW));
const add = (s, name, o = {}) => C.applyOps(s, C.addItem(s, { name, now: NOW, ...o }).ops);
const freeze = o => { Object.values(o || {}).forEach(v => v && typeof v === 'object' && freeze(v)); return Object.freeze(o); };

for (const [line, name, amount, done = false] of [
  ['onions', 'onions', ''], ['2 kg onions', 'onions', '2 kg'], ['2kg onions', 'onions', '2 kg'], ['onions 2 kg', 'onions', '2 kg'],
  ['onions, 5', 'onions', '5'], ['onions 5', 'onions', '5'], ['milk x2', 'milk', '2'], ['2x milk', 'milk', '2'], ['2 x milk', 'milk', '2'], ['Eggs (12)', 'Eggs', '12'],
  ['- [ ] milk', 'milk', ''], ['- [x] milk', 'milk', '', true], ['☑ rice', 'rice', '', true], ['☐ rice', 'rice', ''], ['• bread', 'bread', ''],
  ['1. bananas', 'bananas', ''], ['1.5 kg beef', 'beef', '1.5 kg'], ['½ cup cream', 'cream', '½ cup'], ['1 1/2 cups flour', 'flour', '1 1/2 cups'],
  ['1½ cups flour', 'flour', '1½ cups'], ['2-3 limes', 'limes', '2-3'], ['a bunch of cilantro', 'a bunch of cilantro', ''], ['1 bunch of cilantro', 'cilantro', '1 bunch'],
  ['7up', '7up', ''], ['2% milk', '2% milk', ''], ['3 cans black beans', 'black beans', '3 cans'], ['Rice (10 kg)', 'Rice', '10 kg'], ['白菜 2', '白菜', '2'], ['2 白菜', '白菜', '2'],
  ['12 eggs', 'eggs', '12'], ['garlic', 'garlic', ''], ['2 garlic', 'garlic', '2'], ['1 large onion', 'large onion', '1'], ['100', '100', ''], ['-', '-', ''], ['🥚', '🥚', ''],
]) t('parse ' + line, () => eq(C.parseLine(line), { name, amount, done }));

t('keys join plurals, case, accents and punctuation', () => {
  for (const [a, b] of [['Green Onions', 'green onion'], ['Tomatoes', 'tomato'], ['Berries', 'berry'], ['Jalapeños', 'jalapeno'], ['Radishes', 'radish'], ["Frank's sauce", 'Franks sauce']]) eq(C.keyOf(a), C.keyOf(b));
});
t('keys keep words that only look plural', () => { eq(C.keyOf('Asparagus'), 'asparagus'); eq(C.keyOf('hummus'), 'hummus'); eq(C.keyOf('Swiss'), 'swiss'); });
t('keys are safe document ids and never empty for text', () => {
  for (const s of ['a/b', '..', '白菜', 'がんも', '🥚', '__x__', '한국 배', 'x'.repeat(500)]) { const k = C.keyOf(s); assert(k && !k.includes('/') && k !== '..' && !/^__.*__$/.test(k) && Buffer.byteLength(k) < 1500, s + ' ' + k); }
  assert(C.keyOf('🥚') !== C.keyOf('🍞')); assert(C.keyOf('が') !== C.keyOf('か')); eq(C.keyOf('  '), '');
});
t('section guesses', () => { for (const [a, b] of [['Red onions', 'Produce'], ['coconut milk', 'Pantry'], ['Eggplant', 'Produce'], ['eggs', 'Dairy and eggs'], ['frozen peas', 'Frozen'], ['Paper towels', 'Household'], ['zorp', 'Other'], ['black pepper', 'Pantry']]) eq(C.guessSection(a), b, a); });

t('seed creates five stores', () => eq(C.liveStores(seeded().stores).map(s => s.name), ['Walmart', 'Superstore', 'Costco', 'Local stores', 'Asian market']));
t('adding is one item per ingredient, whatever the spelling', () => {
  let s = add(seeded(), 'Onions', { stores: ['walmart'] }); s = add(s, 'onion', { amount: '3' });
  eq(s.items.length, 1); eq(s.items[0].amount, '3'); eq(s.items[0].name, 'Onions');
  eq(C.addItem(s, { name: 'ONION', now: NOW }).status, 'already');
});
t('adding the same thing at a second store makes it an either-store item', () => {
  let s = add(seeded(), 'Rice', { stores: ['costco'] }); s = add(s, 'rice', { stores: ['superstore'] });
  eq(s.items[0].stores, ['costco', 'superstore']);
  for (const id of ['costco', 'superstore', 'all']) eq(C.view(s, id, NOW).counts[id], 1);
  s = C.applyOps(s, C.setBought(s.items[0], true, NOW));
  for (const id of ['costco', 'superstore']) { eq(C.view(s, id, NOW).sections, []); eq(C.view(s, id, NOW).bought.length, 1); }
});
t('store is remembered next time, and a one-off store does not replace it', () => {
  let s = add(seeded(), 'Rice', { stores: ['costco'], amount: '10 kg' }); s = C.applyOps(s, C.setBought(s.items[0], true, NOW));
  let again = add(s, 'rice'); eq(again.items[0].stores, ['costco']); eq(again.items[0].bought, false); eq(again.items[0].amount, '');
  let once = add(s, 'rice', { stores: ['walmart'] }); eq(once.items[0].stores, ['walmart']); eq(once.ingredients[0].stores, ['costco']);
});
t('a store is learned later if the item had none', () => { let s = add(seeded(), 'Miso'); s = C.applyOps(s, [{ op: 'delete', path: 'items/miso' }]); s = add(s, 'miso', { stores: ['asian-market'] }); eq(s.ingredients[0].stores, ['asian-market']); });
t('bought items leave the list, then disappear after 18 hours', () => {
  let s = add(seeded(), 'Milk'); s = C.applyOps(s, C.setBought(s.items[0], true, NOW));
  eq(C.view(s, 'all', NOW + 1000).bought.length, 1); eq(C.view(s, 'all', NOW + C.BOUGHT_VISIBLE_MS).bought.length, 0);
  s = C.applyOps(s, C.setBought(s.items[0], false, NOW)); eq(C.view(s, 'all', NOW).counts.all, 1);
});
t('unbought items carry over for months', () => eq(C.view(add(seeded(), 'Rice', { stores: ['costco'] }), 'costco', NOW + 90 * 864e5).counts.costco, 1));

t('pasted Notes list: store headings, ticks and nothing lost', () => {
  const s = seeded(), text = 'Walmart / Superstore:\n- [ ] 2 kg onions\n- [x] milk\n\nProduce:\nlimes 4\nCostco list\nRice\nToilet paper';
  const r = C.parsePaste(text, s.stores);
  eq(r.length, text.split('\n').filter(Boolean).length);
  eq(r.map(x => x.kind), ['store', 'item', 'item', 'heading', 'item', 'store', 'item', 'item']);
  eq(r[1].stores, ['walmart', 'superstore']); eq(r[2].done, true); eq(r[4].amount, '4'); eq(r[6].stores, ['costco']);
  const m = C.addMany(s, r.filter(x => x.kind === 'item'), { now: NOW });
  eq(m.count, { added: 5, updated: 0, already: 0, empty: 0 });
  eq(C.view(C.applyOps(s, m.ops), 'costco', NOW).counts.costco, 2);
});
t('repeats inside one paste become one item', () => { const s = seeded(), m = C.addMany(s, C.parsePaste('milk\nMilk 2\nmilk', s.stores), { now: NOW }); eq(C.applyOps(s, m.ops).items.length, 1); eq(m.count, { added: 1, updated: 1, already: 1, empty: 0 }); });
t('an item that contains a store name is not a heading', () => eq(C.storeHeading('Costco chicken', seeded().stores), null));

t('the main word of a name decides its section', () => { for (const [a, b] of [['garlic bread', 'Bakery'], ['hot dog buns', 'Bakery'], ['butter lettuce', 'Produce'], ['almond milk', 'Dairy and eggs'], ['green beans', 'Produce'], ['black beans', 'Pantry'], ['canned tomatoes', 'Pantry'], ['dried shiitake', 'Pantry'], ['Tomatoes, frozen', 'Frozen'], ['bay leaves', 'Pantry'], ['chicken thighs', 'Meat and fish'], ['fish sauce', 'Pantry']]) eq(C.guessSection(a), b, a); });
const pick = (s, id, section) => { const i = s.items.find(x => x.id === id); return C.applyOps(s, C.editItem(s, id, { name: i.name, amount: '', note: '', stores: i.stores, section }, NOW).ops); };
const where = (s, name) => C.categoriser(s)(name);
t('a changed section becomes the default for that item', () => {
  let s = pick(add(seeded(), 'Firm tofu'), 'firm-tofu', 'Produce');
  s = C.applyOps(s, [{ op: 'delete', path: 'items/firm-tofu' }]); s = add(s, 'firm tofu'); eq(s.items[0].section, 'Produce');
  s = pick(s, 'firm-tofu', 'Pantry'); eq(where(s, 'Firm tofu'), 'Pantry');
});
t('a changed section teaches longer names, not shorter or unrelated ones', () => {
  let s = pick(add(seeded(), 'Tofu'), 'tofu', 'Produce'); eq(where(s, 'smoked tofu'), 'Produce'); eq(where(s, 'tofu noodles'), 'Pantry'); eq(where(s, 'milk'), 'Dairy and eggs');
  s = pick(add(seeded(), 'Oat milk'), 'oat-milk', 'Drinks'); eq(where(s, 'milk'), 'Dairy and eggs'); eq(where(s, 'rice milk'), 'Dairy and eggs');
});
t('two choices that agree teach the shared word, two that differ do not', () => {
  let s = pick(pick(add(add(seeded(), 'Oat milk'), 'Soy milk'), 'oat-milk', 'Drinks'), 'soy-milk', 'Drinks'); eq(where(s, 'rice milk'), 'Drinks'); eq(where(s, 'coconut milk'), 'Pantry');
  s = pick(s, 'soy-milk', 'Pantry'); eq(where(s, 'rice milk'), 'Dairy and eggs');
});
t('an unknown word is learned after one change, also for an item already saved as Other', () => {
  let s = add(add(seeded(), 'Zorp'), 'Spicy zorp'); eq(C.view(s, 'all', NOW).sections.map(x => x.name), ['Other']);
  s = pick(s, 'zorp', 'Frozen'); eq(C.view(s, 'all', NOW).sections.map(x => [x.name, x.items.length]), [['Frozen', 2]]);
});
t('choosing Other sticks, and saving without a change teaches nothing', () => {
  let s = pick(add(seeded(), 'Milk'), 'milk', 'Other'); eq(C.view(s, 'all', NOW).sections[0].name, 'Other'); eq(where(s, 'milk'), 'Other');
  s = add(seeded(), 'Milk'); eq(C.editItem(s, 'milk', { name: 'Milk', amount: '', note: '', stores: [], section: 'Dairy and eggs' }, NOW).ops, []);
  s = C.applyOps(s, C.editItem(s, 'milk', { name: 'Milk', amount: '2', note: '', stores: ['costco'], section: 'Dairy and eggs' }, NOW).ops); eq(s.ingredients[0].sectionPicked, false);
});
t('renaming guesses the section again unless it was changed too', () => {
  const s = add(seeded(), 'Onion'), f = { name: 'Dish soap', amount: '', note: '', stores: [], section: 'Produce' };
  let r = C.applyOps(s, C.editItem(s, 'onion', f, NOW).ops); eq(r.items[0].section, 'Household'); eq(where(r, 'dish soap'), 'Household');
  r = C.applyOps(s, C.editItem(s, 'onion', { ...f, section: 'Pantry' }, NOW).ops); eq(r.items[0].section, 'Pantry'); eq(where(r, 'dish soap'), 'Pantry');
});
t('records from before the change keep their section and get a second guess if it was Other', () => {
  const s = { ...seeded(), ingredients: [{ id: 'tofu', name: 'Tofu', section: 'Frozen', stores: [] }, { id: 'kimchi', name: 'Kimchi', section: 'Other', stores: [] }], items: [{ id: 'kimchi', name: 'Kimchi', section: 'Other', stores: [], createdAt: 1 }] };
  eq(where(s, 'tofu'), 'Frozen'); eq(where(s, 'smoked tofu'), 'Dairy and eggs'); eq(C.view(freeze(s), 'all', NOW).sections[0].name, 'Produce');
});

const form = o => ({ name: 'Rice', amount: '', note: '', stores: ['costco'], section: 'Pantry', ...o });
t('edit writes only what changed', () => {
  const s = add(seeded(), 'Rice', { stores: ['costco'] });
  eq(C.editItem(s, 'rice', form(), NOW).ops, []);
  eq(C.editItem(s, 'rice', form({ amount: '10 kg' }), NOW + 1).ops, [{ op: 'update', path: 'items/rice', data: { amount: '10 kg', updatedAt: NOW + 1 } }]);
});
t('edit remembers store and section', () => { let s = add(seeded(), 'Rice', { stores: ['costco'] }); s = C.applyOps(s, C.editItem(s, 'rice', form({ stores: ['asian-market'], section: 'Other' }), NOW).ops); eq(s.ingredients[0].stores, ['asian-market']); eq(s.ingredients[0].section, 'Other'); });
t('rename moves the item, and refuses to overwrite another', () => {
  let s = add(add(seeded(), 'Rice', { stores: ['costco'], amount: '1' }), 'Oats');
  eq(C.editItem(s, 'rice', form({ name: 'oats' }), NOW).error, 'duplicate');
  s = C.applyOps(s, C.editItem(s, 'rice', form({ name: 'Brown rice', amount: '1' }), NOW).ops);
  eq(s.items.map(i => i.id).sort(), ['brown-rice', 'oat']); eq(s.items.find(i => i.id === 'brown-rice').amount, '1'); assert(s.ingredients.some(i => i.id === 'rice'));
});
t('rename keeps other names already learned', () => { let s = add(add(seeded(), 'Rice'), 'Oats'); s = C.applyOps(s, [{ op: 'delete', path: 'items/oat' }, { op: 'update', path: 'ingredients/oat', data: { aliases: ['porridge'] } }]); s = C.applyOps(s, C.editItem(s, 'rice', form({ name: 'Oats' }), NOW).ops); eq(s.ingredients.find(i => i.id === 'oat').aliases, ['porridge']); });
t('removing a store keeps its items', () => {
  let s = add(seeded(), 'Rice', { stores: ['costco'] }); s = C.applyOps(s, C.archiveStore('costco'));
  const v = C.view(s, 'none', NOW); eq(v.counts.none, 1); eq(v.counts.all, 1); eq(v.stores.length, 4);
  s = C.applyOps(s, C.archiveStore('costco', false)); eq(C.view(s, 'costco', NOW).counts.costco, 1);
});
t('stores: add, rename, order, no duplicates', () => {
  let s = seeded(); eq(C.addStore(s, ' costco ').error, 'duplicate'); eq(C.renameStore(s, 'walmart', 'Costco').error, 'duplicate');
  s = C.applyOps(s, C.renameStore(s, 'walmart', 'Save-On').ops); s = C.applyOps(s, C.addStore(s, 'Walmart').ops);
  eq(s.stores.length, 6); eq(s.stores.find(x => x.id === 'walmart').name, 'Save-On');
  s = C.applyOps(s, C.moveStore(s, 'costco', -1)); eq(C.liveStores(s.stores).slice(0, 3).map(x => x.name), ['Save-On', 'Costco', 'Superstore']); eq(C.moveStore(s, 'walmart', -1), []);
});
t('re-adding a removed store does not add a copy', () => { let s = C.applyOps(seeded(), C.archiveStore('costco')); s = C.applyOps(s, C.addStore(s, 'Costco').ops); eq(s.stores.length, 5); eq(C.liveStores(s.stores).length, 5); });
t('suggestions skip what is on the list', () => { let s = add(add(seeded(), 'Green onions'), 'Onions'); eq(C.suggest(s, 'oni'), []); s = C.applyOps(s, C.setBought(s.items[0], true, NOW)); eq(C.suggest(s, '2 oni').map(x => x.name), ['Green onions']); });
t('export holds every record and unknown fields', () => { let s = add(seeded(), 'Rice'); s.items[0].future = 1; const e = JSON.parse(JSON.stringify(C.exportData(s, NOW))); eq([e.stores.length, e.ingredients.length, e.items.length, e.items[0].future, e.schemaVersion], [5, 1, 1, 1, 1]); });
t('inputs are never changed in place', () => { const s = freeze(add(add(seeded(), 'Rice', { stores: ['costco'] }), 'Milk')); add(s, 'rice', { amount: '2' }); C.view(s, 'all', NOW); C.moveStore(s, 'costco', 1); C.addMany(s, [{ name: 'x', stores: [] }], { now: NOW }); C.exportData(s, NOW); });
t('no undefined values, which the database refuses', () => { const s = seeded(), m = C.addMany(s, C.parsePaste('milk\nrice 2', s.stores), { now: NOW }); eq(JSON.parse(JSON.stringify(m.ops)).map(o => o.data), m.ops.map(o => o.data)); });

/* ---------- recipes ---------- */
const recipe = (f = {}) => ({ title: 'Test soup', version: '', of: null, serves: 4, tags: ['Quick', ' quick '], steps: ['Boil.', ' '], ingredients: [{ amount: '2', unit: 'cup', name: 'broth', said: '2 cups broth' }], ...f });
const opts = { now: NOW, by: 'one', isCommon: n => ['broth', 'tofu', 'pork'].includes(C.keyOf(n)) };
const withRecipe = (s, id, f, o = {}) => C.applyOps(s, C.saveRecipe(s, id, recipe(f), { ...opts, ...o }).ops);
const book = () => ({ ...seeded(), recipes: [] });
t('a recipe is saved tidily, and a name alone is enough', () => {
  const s = withRecipe(book(), 'a'); eq(s.recipes[0].tags, ['quick']); eq(s.recipes[0].steps, ['Boil.']); eq(s.recipes[0].ingredients[0].name, 'Broth'); eq(s.ingredients.length, 0);
  eq(C.saveRecipe(s, 'b', recipe({ title: ' ' }), opts).error, 'empty'); eq(withRecipe(s, 'b', { title: 'Later', ingredients: [], steps: [], tags: [], serves: null }).recipes.length, 2);
});
t('the link a recipe came from is kept, and only if it is a web address', () => {
  const s = withRecipe(book(), 'a', { source: ' https://www.instagram.com/p/DAbc12x/ ' }); eq(s.recipes[0].source, 'https://www.instagram.com/p/DAbc12x/'); eq(withRecipe(book(), 'a').recipes[0].source, null);
  for (const bad of ['javascript:alert(1)', 'https://', 'soup', null, undefined, 'https://a.b c']) eq(C.webLink(bad), null);
  const old = book(); delete withRecipe(old, 'a').recipes[0].source; const { source, ...before } = withRecipe(old, 'a').recipes[0]; eq(C.saveRecipe({ ...old, recipes: [before] }, 'a', recipe(), opts).ops, []);
});
t('saving a recipe again sends only what changed', () => { const s = withRecipe(book(), 'a'); eq(C.saveRecipe(s, 'a', recipe(), opts).ops, []); eq(C.saveRecipe(s, 'a', recipe({ serves: 2 }), { ...opts, now: NOW + 5 }).ops, [{ op: 'update', path: 'recipes/a', data: { serves: 2, updatedAt: NOW + 5 } }]); });
t('a new ingredient name is added to the list of known ones, once', () => { let s = withRecipe(book(), 'a', { ingredients: [{ name: 'zorp leaves' }, { name: 'Zorp leaves' }] }); eq(s.ingredients.map(i => [i.name, i.aliases]), [['Zorp leaves', []]]); eq(C.saveRecipe(s, 'b', recipe({ ingredients: [{ name: 'Zorp leaves' }] }), opts).ops.length, 1); });
t('a corrected name is remembered for next time', () => {
  let s = withRecipe(book(), 'a', { ingredients: [{ name: 'Tofu', guess: 'Bean blocks', heard: 'bean-block', said: '1 pack bean blocks', sure: false }] });
  eq(s.ingredients.map(i => [i.id, i.aliases]), [['tofu', ['bean-block']]]);
  const t = withRecipe(s, 'c', { ingredients: [{ name: 'Pork', guess: 'Tofu', heard: 'bean-block', sure: true }] }); eq(t.ingredients.map(i => [i.id, i.aliases]), [['tofu', []], ['pork', ['bean-block']]]);
  const u = withRecipe(s, 'c', { ingredients: [{ name: 'Bean blocks', guess: 'Tofu', heard: 'bean-block', sure: true }] }); eq(u.ingredients.map(i => [i.id, i.aliases]), [['tofu', []], ['bean-block', []]]);
  s = withRecipe(s, 'b', { ingredients: [{ name: 'Tofu', guess: 'Soy slab', heard: 'soy-slab', sure: false }] }); eq(s.ingredients[0].aliases, ['bean-block', 'soy-slab']);
});
t('swapping one known ingredient for another is not taken as a correction', () => { const s = withRecipe(book(), 'a', { ingredients: [{ name: 'Tofu', guess: 'Pork', heard: 'pork', sure: true }] }); eq(s.ingredients, []); });
t('a variation keeps the title in step with its original', () => {
  let s = withRecipe(withRecipe(book(), 'a'), 'b', { of: 'a', version: 'With tofu', ingredients: [{ name: 'Tofu' }] }, { now: NOW + 1 }); s = withRecipe(s, 'a', { title: 'New soup' }); eq(s.recipes.map(r => r.title), ['New soup', 'New soup']);
  eq(C.findRecipes(s, '').map(x => [x.recipe.id, x.versions]), [['a', 2]]); eq(C.findRecipes(s, 'tofu')[0].match.id, 'b'); eq(C.findRecipes(s, 'quick soup').length, 1); eq(C.findRecipes(s, 'beef'), []);
});
t('removing an original keeps its variations', () => {
  let s = book(); [['a', null], ['b', 'a'], ['c', 'a']].forEach(([id, of], i) => { s = withRecipe(s, id, { of, version: id }, { now: NOW + i }); });
  s = C.applyOps(s, C.removeRecipe(s, 'a')); eq(s.recipes.map(r => [r.id, r.of]), [['b', null], ['c', 'b']]); eq(C.removeRecipe(s, 'c').length, 1);
});
t('the export holds recipes, and works before they are switched on', () => { eq(C.exportData(withRecipe(book(), 'a'), NOW).recipes.length, 1); eq(C.exportData({ ...seeded(), recipes: 'denied' }, NOW).recipes, []); eq(C.exportData({ ...seeded(), meals: [{ id: 'm' }] }, NOW).meals.length, 1); add({ ...seeded(), recipes: 'denied' }, 'Milk'); });
t('recipes hold no undefined values and inputs are not changed', () => { const s = freeze(book()), r = C.saveRecipe(s, 'a', recipe({ ingredients: [{ name: 'Zorp' }] }), opts); eq(JSON.parse(JSON.stringify(r.ops)).map(o => o.data), r.ops.map(o => o.data)); });

console.log(`${n - bad} of ${n} passed`); process.exit(bad ? 1 : 0);
