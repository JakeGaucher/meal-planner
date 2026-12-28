/* Pure list logic: no DOM, no Firebase. Every change is returned as a list of
   database operations, so the same code runs in the browser and in Node tests.
   An op is {op:'set'|'update'|'delete', path:'items/onion', data, merge}. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SCHEMA_VERSION = 1;
  const BOUGHT_VISIBLE_MS = 18 * 60 * 60 * 1000;
  const SECTIONS = ['Produce', 'Meat and fish', 'Dairy and eggs', 'Bakery', 'Pantry', 'Frozen', 'Drinks', 'Household', 'Other'];
  const DEFAULT_STORES = ['Walmart', 'Superstore', 'Costco', 'Local stores', 'Asian market'];

  // First guess for a new ingredient's section. The user's own choice is remembered instead.
  const SECTION_WORDS = {
    Frozen: 'frozen,ice cream,popsicle',
    Household: 'paper towel,toilet paper,tissue,detergent,soap,shampoo,conditioner,toothpaste,garbage bag,bin bag,foil,parchment,plastic wrap,sponge,cleaner,bleach,battery,cat food,dog food,litter,diaper,wipe',
    Pantry: 'coconut milk,peanut butter,almond butter,tomato paste,tomato sauce,canned,black pepper,garlic powder,onion powder,chicken stock,beef stock,vegetable stock,broth,rice,pasta,noodle,flour,sugar,salt,oil,vinegar,sauce,spice,cumin,paprika,bean,lentil,chickpea,oat,cereal,honey,syrup,jam,nut,almond,cashew,walnut,peanut,seed,yeast,baking,chocolate,chip,cracker,ketchup,mustard,mayo,mayonnaise,stock,curry,miso,ancho,quinoa,couscous,snack',
    Drinks: 'coffee,tea,juice,beer,wine,soda,pop,sparkling water,kombucha',
    'Meat and fish': 'chicken,beef,pork,turkey,lamb,bacon,sausage,ham,mince,steak,salmon,tuna,shrimp,prawn,fish,cod,crab',
    'Dairy and eggs': 'milk,cheese,butter,yogurt,yoghurt,cream,egg,cheddar,mozzarella,parmesan,feta,tofu',
    Bakery: 'bread,bun,bagel,tortilla,pita,naan,baguette,croissant,muffin,roll',
    Produce: 'onion,garlic,ginger,potato,carrot,celery,tomato,lettuce,spinach,kale,cabbage,bok choy,broccoli,cauliflower,cucumber,zucchini,squash,pepper,chili,mushroom,avocado,lemon,lime,orange,apple,banana,grape,berry,strawberry,blueberry,raspberry,mango,pear,peach,melon,pineapple,herb,cilantro,parsley,basil,mint,thyme,rosemary,dill,scallion,leek,corn,pea,asparagus,eggplant,beet,radish,salad,fruit,sprout,daikon'
  };

  const FRACTIONS = '½¼¾⅓⅔⅛';
  const NUM = `(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:[.,]\\d+)?\\s*[${FRACTIONS}]?|[${FRACTIONS}])`;
  const AMOUNT = `${NUM}(?:\\s*(?:-|–|to)\\s*${NUM})?`;
  const UNIT = '(?:kg|kgs|g|grams?|mg|ml|l|litres?|liters?|lbs?|pounds?|oz|ounces?|tsp|tbsp|cups?|cans?|tins?|bags?|box(?:es)?|bunch(?:es)?|packs?|packets?|pkgs?|packages?|jars?|bottles?|dozen|heads?|loaf|loaves|cartons?|cases?|cloves?|blocks?|slices?|sticks?|rolls?|tubs?|flats?|trays?|pieces?|pcs?)';
  const LEADING = new RegExp(`^(${AMOUNT})(?:\\s*x\\s+|\\s*(${UNIT})\\b\\.?\\s*(?:of\\s+)?|\\s+)(\\S.*)$`, 'iu');
  const TRAILING_UNIT = new RegExp(`^(.*?\\S)[\\s,(:-]+(${AMOUNT}\\s*${UNIT})\\s*\\)?$`, 'iu');
  const TRAILING_X = /^(.*?\S)[\s,(]+(?:x\s*(\d+)|(\d+)\s*x)\s*\)?$/iu;
  const TRAILING_NUM = /^(.*?\S)(?:\s*[,(:]\s*|\s+)(\d{1,3})\s*\)?$/u;
  const NUMBERED = /^\d+[.)]\s+/;

  const clean = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const capital = s => s ? s[0].toLocaleUpperCase() + s.slice(1) : s;
  const uniq = list => [...new Set(list)];

  function singular(w) {
    if (w.length < 4 || /(ss|us|is)$/.test(w) || !/s$/.test(w)) return w;
    if (/ies$/.test(w) && w.length > 4) return w.slice(0, -3) + 'y';
    if (/(oes|shes|ches|xes|sses)$/.test(w)) return w.slice(0, -2);
    return w.slice(0, -1);
  }

  /** Same key for "Green Onions", "green onion" and " green-onion ". Safe as a document id. */
  function keyOf(name) {
    const words = clean(name).normalize('NFKD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1').normalize('NFC').toLowerCase()
      .replace(/['’]/g, '').replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim().split(' ').filter(Boolean);
    if (words.length) { words.push(singular(words.pop())); return words.join('-').slice(0, 200); }
    const raw = clean(name);
    return raw ? 'x-' + [...raw].slice(0, 20).map(c => c.codePointAt(0).toString(16)).join('-') : '';
  }

  /** "- [ ] 2 kg onions" -> {name:'onions', amount:'2 kg', done:false}. The name is never empty if the line had text. */
  function parseLine(line) {
    let s = clean(line), done = false;
    s = s.replace(/^[-*•◦‣·–—]+\s*(?=\S)/u, '');
    const box = s.match(/^(?:\[( |x|X|✓)?\]|([☐☑☒✓✔✅]))\s*/u);
    if (box && s.length > box[0].length) { done = /[xX✓☑☒✔✅]/u.test(box[0]); s = s.slice(box[0].length); }
    if (NUMBERED.test(s) && s.replace(NUMBERED, '')) s = s.replace(NUMBERED, '');
    let m, name = s, amount = '';
    if ((m = s.match(LEADING)) && /\p{L}/u.test(m[3])) { amount = clean(m[1] + (m[2] ? ' ' + m[2] : '')); name = m[3]; }
    else if ((m = s.match(TRAILING_UNIT))) { name = m[1]; amount = clean(m[2]); }
    else if ((m = s.match(TRAILING_X))) { name = m[1]; amount = m[2] || m[3]; }
    else if ((m = s.match(TRAILING_NUM)) && /\p{L}/u.test(m[1])) { name = m[1]; amount = m[2]; }
    name = clean(name).replace(/[,;:(]+$/, '').trim() || s;
    return { name, amount, done };
  }

  function guessSection(name) {
    const text = ' ' + keyOf(name).split('-').map(singular).join(' ') + ' ';
    for (const s of Object.keys(SECTION_WORDS))
      if (SECTION_WORDS[s].split(',').some(w => text.includes(' ' + w + ' '))) return s;
    return 'Other';
  }

  const liveStores = stores => stores.filter(s => !s.archived).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

  /** Store ids if the line is only store names ("Costco:", "Walmart / Superstore list"), else null. */
  function storeHeading(line, stores) {
    const base = clean(line).replace(/^[#*\-•\s]+/, '').replace(/[:*\s]+$/, '').replace(/\s+(list|order|run|items)$/i, '');
    if (!base) return null;
    const byKey = new Map(liveStores(stores).map(s => [keyOf(s.name), s.id]));
    if (byKey.has(keyOf(base))) return [byKey.get(keyOf(base))];
    const ids = base.split(/\s*[\/&,+]\s*|\s+(?:or|and)\s+/i).filter(Boolean).map(p => byKey.get(keyOf(p)));
    return ids.length && ids.every(Boolean) ? uniq(ids) : null;
  }

  /** Every non-empty line comes back exactly once, as an item or a heading, so nothing vanishes silently. */
  function parsePaste(text, stores, storeId) {
    let current = storeId ? [storeId] : [];
    return String(text || '').split(/\r\n|\r|\n|\u2028/).map(clean).filter(Boolean).map(raw => {
      const heading = storeHeading(raw, stores);
      if (heading) { current = heading; return { kind: 'store', raw, stores: heading }; }
      if (/[^\d]:$/.test(raw)) return { kind: 'heading', raw };
      return Object.assign({ kind: 'item', raw, stores: current }, parseLine(raw));
    });
  }

  const byId = (list, id) => list.find(x => x.id === id);

  /** Ops to put one thing on the list. state = {stores, ingredients, items}. */
  function addItem(state, { name, amount = '', stores = [], now, by = '' }) {
    name = clean(name); amount = clean(amount);
    const id = keyOf(name);
    if (!id) return { ops: [], status: 'empty' };
    const known = byId(state.ingredients, id), open = byId(state.items, id), ops = [];
    const alive = new Set(liveStores(state.stores).map(s => s.id));
    stores = stores.filter(s => alive.has(s));
    const usual = ((known && known.stores) || []).filter(s => alive.has(s));
    if (open && !open.bought) {
      const data = {}, all = uniq([...(open.stores || []), ...stores]);
      if (all.length !== (open.stores || []).length) data.stores = all;
      if (amount && amount !== open.amount) data.amount = amount;
      if (Object.keys(data).length) ops.push({ op: 'update', path: 'items/' + id, data: Object.assign(data, { updatedAt: now }) });
      return { ops, id, name: open.name, status: ops.length ? 'updated' : 'already' };
    }
    const label = known ? known.name : capital(name);
    const section = (known && known.section) || guessSection(name);
    if (!known) ops.push({ op: 'set', path: 'ingredients/' + id, data: { name: label, aliases: [], stores, section, createdAt: now } });
    else if (!usual.length && stores.length) ops.push({ op: 'set', merge: true, path: 'ingredients/' + id, data: { stores } });
    ops.push({ op: 'set', path: 'items/' + id, data: {
      name: label, ingredientId: id, amount, note: '', section, stores: stores.length ? stores : usual,
      bought: false, boughtAt: null, addedBy: by, createdAt: now, updatedAt: now } });
    return { ops, id, name: label, status: 'added' };
  }

  /** Apply ops to plain state. Used by tests, by the demo, and to add many lines in one go. */
  function applyOps(state, ops) {
    const next = Object.assign({}, state, { stores: state.stores.slice(), ingredients: state.ingredients.slice(), items: state.items.slice() });
    for (const { op, path, data, merge } of ops) {
      const [col, id] = path.split('/');
      if (col === 'home') { next.home = Object.assign({}, merge ? next.home : {}, data); continue; }
      const list = next[col], i = list.findIndex(x => x.id === id);
      if (op === 'delete') { if (i >= 0) list.splice(i, 1); continue; }
      if (op === 'update' && i < 0) continue;
      const doc = Object.assign({}, op === 'update' || merge ? list[i] : {}, data, { id });
      if (i < 0) list.push(doc); else list[i] = doc;
    }
    return next;
  }

  function addMany(state, lines, { now, by }) {
    const ops = [], count = { added: 0, updated: 0, already: 0, empty: 0 };
    lines.forEach((l, n) => {
      const r = addItem(state, { name: l.name, amount: l.amount, stores: l.stores, now: now + n, by });
      ops.push(...r.ops); state = applyOps(state, r.ops); count[r.status]++;
    });
    return { ops, count };
  }

  const setBought = (item, bought, now) => [{ op: 'update', path: 'items/' + item.id, data: { bought, boughtAt: bought ? now : null, updatedAt: now } }];

  /** Edit one item. Store and section choices are remembered for next time. */
  function editItem(state, id, f, now) {
    const item = byId(state.items, id), name = clean(f.name), key = keyOf(name);
    if (!item) return { ops: [], error: 'gone' };
    if (!key) return { ops: [], error: 'empty' };
    const fields = { name: capital(name), amount: clean(f.amount), note: clean(f.note), stores: f.stores, section: f.section };
    const memory = { name: fields.name, stores: f.stores, section: f.section };
    if (key === id) {
      const data = {};
      for (const k in fields) if (JSON.stringify(fields[k]) !== JSON.stringify(item[k])) data[k] = fields[k];
      if (!Object.keys(data).length) return { ops: [] };
      const ops = [{ op: 'update', path: 'items/' + id, data: Object.assign(data, { updatedAt: now }) }];
      if ('stores' in data || 'section' in data || 'name' in data) ops.push({ op: 'set', merge: true, path: 'ingredients/' + id, data: memory });
      return { ops };
    }
    const target = byId(state.items, key);
    if (target && !target.bought) return { ops: [], error: 'duplicate' };
    const copy = Object.assign({}, item, fields, { ingredientId: key, updatedAt: now });
    delete copy.id;
    return { ops: [
      { op: 'delete', path: 'items/' + id },
      { op: 'set', path: 'items/' + key, data: copy },
      { op: 'set', merge: true, path: 'ingredients/' + key, data: byId(state.ingredients, key) ? memory : Object.assign({ aliases: [], createdAt: now }, memory) }] };
  }

  /** What one screen shows. storeId: a store id, 'all', or 'none' for items with no store. */
  function view(state, storeId, now) {
    const live = new Map(liveStores(state.stores).map(s => [s.id, s]));
    const storesOf = i => (i.stores || []).filter(s => live.has(s));
    const here = i => storeId === 'all' || (storeId === 'none' ? !storesOf(i).length : storesOf(i).includes(storeId));
    const open = state.items.filter(i => !i.bought), shown = open.filter(here);
    const counts = { all: open.length, none: open.filter(i => !storesOf(i).length).length };
    for (const id of live.keys()) counts[id] = open.filter(i => storesOf(i).includes(id)).length;
    const sectionOf = i => SECTIONS.includes(i.section) ? i.section : 'Other';
    const sections = SECTIONS.map(name => ({ name, items: shown.filter(i => sectionOf(i) === name)
      .sort((a, b) => a.createdAt - b.createdAt || a.name.localeCompare(b.name)) })).filter(s => s.items.length);
    const bought = state.items.filter(i => i.bought && here(i) && now - (i.boughtAt || 0) < BOUGHT_VISIBLE_MS).sort((a, b) => b.boughtAt - a.boughtAt);
    return { sections, bought, counts, stores: [...live.values()],
      otherStores: i => storesOf(i).filter(s => s !== storeId).map(s => live.get(s).name) };
  }

  /** Remembered ingredients matching what is being typed, leaving out what is already on the list. */
  function suggest(state, text, limit = 4) {
    const q = keyOf(parseLine(text).name);
    if (q.length < 2) return [];
    const open = new Set(state.items.filter(i => !i.bought).map(i => i.id));
    return state.ingredients.filter(g => !open.has(g.id) && g.id !== q && (g.id.startsWith(q) || g.id.includes('-' + q)))
      .sort((a, b) => a.id.indexOf(q) - b.id.indexOf(q) || a.name.localeCompare(b.name)).slice(0, limit);
  }

  function seedOps(now) {
    return [{ op: 'set', merge: true, path: 'home', data: { schemaVersion: SCHEMA_VERSION, createdAt: now } },
      ...DEFAULT_STORES.map((name, order) => ({ op: 'set', merge: true, path: 'stores/' + keyOf(name), data: { name, order, archived: false } }))];
  }

  function addStore(state, name) {
    name = clean(name); const id = keyOf(name);
    if (!id) return { ops: [], error: 'empty' };
    const same = liveStores(state.stores).find(s => keyOf(s.name) === id);
    if (same) return { ops: [], error: 'duplicate' };
    const order = Math.max(-1, ...state.stores.map(s => s.order)) + 1;
    // A renamed store keeps its first id, so that id may already belong to a store with another name.
    const taken = byId(state.stores, id), free = !taken || taken.archived;
    let docId = id; for (let n = 2; !free && byId(state.stores, docId); n++) docId = id + '-' + n;
    return { ops: [{ op: 'set', path: 'stores/' + docId, data: { name, order, archived: false } }] };
  }

  function renameStore(state, id, name) {
    name = clean(name);
    if (!keyOf(name)) return { ops: [], error: 'empty' };
    if (liveStores(state.stores).some(s => s.id !== id && keyOf(s.name) === keyOf(name))) return { ops: [], error: 'duplicate' };
    return { ops: [{ op: 'update', path: 'stores/' + id, data: { name } }] };
  }

  function moveStore(state, id, step) {
    const list = liveStores(state.stores), i = list.findIndex(s => s.id === id), j = i + step;
    if (i < 0 || j < 0 || j >= list.length) return [];
    [list[i], list[j]] = [list[j], list[i]];
    return list.map((s, order) => ({ s, order })).filter(x => x.s.order !== x.order)
      .map(x => ({ op: 'update', path: 'stores/' + x.s.id, data: { order: x.order } }));
  }

  /** Archived, not deleted, so nothing on the lists is lost and undo is simple. */
  const archiveStore = (id, archived = true) => [{ op: 'update', path: 'stores/' + id, data: { archived } }];

  function exportData(state, now) {
    const sort = l => l.slice().sort((a, b) => a.id < b.id ? -1 : 1);
    return { app: 'meal-planner', schemaVersion: SCHEMA_VERSION, exportedAt: new Date(now).toISOString(),
      home: state.home || {}, stores: sort(state.stores), ingredients: sort(state.ingredients), items: sort(state.items) };
  }

  return { SCHEMA_VERSION, SECTIONS, BOUGHT_VISIBLE_MS, keyOf, parseLine, parsePaste, storeHeading, guessSection, addItem, addMany, applyOps,
    setBought, editItem, view, suggest, seedOps, addStore, renameStore, moveStore, archiveStore, liveStores, exportData };
});
