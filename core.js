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

  // Built-in first guesses. What the user has chosen before counts for more: see categoriser.
  const SECTION_WORDS = {
    Frozen: 'ice cream,popsicle,puff pastry,edamame,gelato,sorbet',
    Household: 'paper towel,toilet paper,tissue,napkin,detergent,soap,shampoo,conditioner,toothpaste,toothbrush,floss,deodorant,razor,sunscreen,lotion,garbage bag,trash bag,bin bag,freezer bag,ziploc,foil,parchment,parchment paper,plastic wrap,sponge,cleaner,bleach,battery,light bulb,candle,cat food,dog food,litter,diaper,wipe',
    Pantry: 'coconut milk,condensed milk,coconut cream,peanut butter,almond butter,nut butter,tomato paste,tomato sauce,black pepper,white pepper,peppercorn,garlic powder,onion powder,chili powder,chili flake,chili crisp,chili oil,baking powder,baking soda,cream of tartar,bay leaf,bay leave,stock,broth,bouillon,soup,rice,pasta,spaghetti,penne,macaroni,lasagna,noodle,ramen,udon,soba,vermicelli,flour,cornstarch,starch,sugar,salt,oil,vinegar,sauce,salsa,dressing,spice,seasoning,cumin,paprika,cinnamon,nutmeg,turmeric,oregano,cayenne,vanilla,extract,bean,lentil,chickpea,oat,oatmeal,cereal,granola,honey,syrup,jam,jelly,nut,almond,cashew,walnut,pecan,pistachio,peanut,chestnut,seed,raisin,yeast,chocolate,cocoa,chip,cracker,cookie,popcorn,pretzel,ketchup,mustard,mayo,mayonnaise,relish,pickle,olive,caper,curry,miso,gochujang,gochugaru,sriracha,sambal,harissa,tahini,mirin,dashi,kombu,nori,wakame,seaweed,furikake,panko,breadcrumb,quinoa,couscous,barley,bulgur,polenta,cornmeal,powder,snack,jerky',
    Drinks: 'coffee,tea,juice,beer,ale,wine,sake,soju,cider,vodka,gin,rum,whisky,whiskey,tequila,soda,pop,cola,lemonade,water,kombucha',
    'Meat and fish': 'chicken,beef,pork,turkey,lamb,duck,veal,bacon,sausage,chorizo,salami,prosciutto,pepperoni,ham,mince,steak,rib,brisket,burger,hot dog,meatball,salmon,tuna,halibut,tilapia,trout,shrimp,prawn,scallop,mussel,clam,fish,cod,crab,lobster,squid',
    'Dairy and eggs': 'milk,cheese,butter,ghee,margarine,yogurt,yoghurt,kefir,cream,egg,cheddar,mozzarella,parmesan,feta,ricotta,brie,gouda,halloumi,paneer,tofu',
    Bakery: 'bread,bun,bagel,tortilla,pita,naan,baguette,sourdough,croissant,muffin,roll,cake,donut,wrap',
    Produce: 'green bean,bean sprout,sweet potato,bell pepper,onion,shallot,garlic,ginger,lemongrass,potato,yam,carrot,celery,tomato,lettuce,arugula,spinach,kale,chard,cabbage,bok choy,gai lan,choy,broccoli,cauliflower,cucumber,zucchini,squash,pumpkin,pepper,chili,jalapeno,mushroom,shiitake,enoki,avocado,lemon,lime,orange,grapefruit,apple,banana,grape,berry,strawberry,blueberry,raspberry,blackberry,cranberry,cherry,mango,papaya,pear,peach,plum,nectarine,apricot,kiwi,melon,watermelon,cantaloupe,pineapple,pomegranate,herb,cilantro,coriander,parsley,basil,mint,thyme,rosemary,sage,dill,chive,scallion,leek,corn,pea,asparagus,artichoke,eggplant,okra,beet,turnip,parsnip,fennel,radish,salad,fruit,vegetable,sprout,daikon,kimchi'
  };
  // These settle it wherever they appear: "frozen peas", "tomatoes, canned", "dried shiitake".
  const SECTION_MARKS = { frozen: 'Frozen', canned: 'Pantry', dried: 'Pantry' };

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

  const wordsOf = name => keyOf(name).split('-').map(singular);
  const PHRASES = Object.entries(SECTION_WORDS).flatMap(([section, words]) => words.split(',').map(w => ({ words: w.split(' ').map(singular), section })));
  /** 0 = not in the name. The main word of a name is usually last ("garlic bread"), so a match there beats any other, then longer beats shorter. */
  function matchScore(words, phrase) {
    const n = phrase.length, last = words.length - n;
    for (let i = last; i >= 0; i--) if (phrase.every((w, k) => words[i + k] === w)) return (i === last ? 100 : 0) + n;
    return 0;
  }
  function guessSection(name, learned = []) {
    const words = wordsOf(name);
    let best = 0, section = 'Other';
    // Learned phrases come first, so they win a tie with a built-in one.
    for (const p of [...learned, ...PHRASES]) { const score = matchScore(words, p.words); if (score > best) { best = score; section = p.section; } }
    const mark = words.find(w => Object.hasOwn(SECTION_MARKS, w));
    return mark && !learned.some(p => p.words.includes(mark) && matchScore(words, p.words) === best) ? SECTION_MARKS[mark] : section;
  }

  // Records from before v0.1.3 don't say whether the user picked the section, so they keep it but teach nothing.
  const keepsSection = g => SECTIONS.includes(g.section) && (g.sectionPicked === true || (g.sectionPicked === undefined && g.section !== 'Other'));

  /** Returns name -> section: the user's own choice for that item, else a guess that learns from their choices for similar items. */
  function categoriser(state) {
    const known = new Map(state.ingredients.map(g => [g.id, g])), learned = [], ends = new Map();
    for (const g of state.ingredients) {
      if (g.sectionPicked !== true || !SECTIONS.includes(g.section)) continue;
      const words = wordsOf(g.name), end = words[words.length - 1];
      learned.push({ words, section: g.section });
      if (words.length > 1) ends.set(end, [...(ends.get(end) || []), g.section]);
    }
    // Two choices that agree teach the shared last word: "oat milk" and "soy milk" say where "rice milk" goes.
    for (const [end, picks] of ends) if (picks.length > 1 && new Set(picks).size === 1 && !learned.some(p => p.words.length === 1 && p.words[0] === end)) learned.push({ words: [end], section: picks[0] });
    return name => { const g = known.get(keyOf(name)); return g && keepsSection(g) ? g.section : guessSection(name, learned); };
  }
  /** The section an item shows under. An item saved as Other is guessed again, in case the app has learned since. */
  function sectionOf(state, item, categorise = categoriser(state)) {
    return SECTIONS.includes(item.section) && item.section !== 'Other' ? item.section : categorise(item.name);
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
    const section = categoriser(state)(label);
    if (!known) ops.push({ op: 'set', path: 'ingredients/' + id, data: { name: label, aliases: [], stores, section, sectionPicked: false, createdAt: now } });
    else if (!usual.length && stores.length) ops.push({ op: 'set', merge: true, path: 'ingredients/' + id, data: { stores } });
    ops.push({ op: 'set', path: 'items/' + id, data: {
      name: label, ingredientId: id, amount, note: '', section, stores: stores.length ? stores : usual,
      bought: false, boughtAt: null, addedBy: by, createdAt: now, updatedAt: now } });
    return { ops, id, name: label, status: 'added' };
  }

  /** Apply ops to plain state. Used by tests, by the demo, and to add many lines in one go. */
  function applyOps(state, ops) {
    const next = Object.assign({}, state, { stores: state.stores.slice(), ingredients: state.ingredients.slice(), items: state.items.slice(), recipes: Array.isArray(state.recipes) ? state.recipes.slice() : state.recipes, meals: Array.isArray(state.meals) ? state.meals.slice() : state.meals });
    for (const { op, path, data, merge } of ops) {
      const [col, id] = path.split('/');
      if (col === 'home') { next.home = Object.assign({}, merge ? next.home : {}, data); continue; }
      const list = next[col]; if (!Array.isArray(list)) continue;
      const i = list.findIndex(x => x.id === id);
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

  /** Buying a staple that was low or out means you have it again. */
  const setBought = (item, bought, now) => [{ op: 'update', path: 'items/' + item.id, data: { bought, boughtAt: bought ? now : null, updatedAt: now } },
    ...(item.staple ? [{ op: 'set', merge: true, path: 'ingredients/' + item.id, data: { staple: bought ? 'have' : item.staple } }] : [])];

  /** Edit one item. Store and section choices are remembered for next time, and a changed section teaches later guesses. */
  function editItem(state, id, f, now) {
    const item = byId(state.items, id), name = clean(f.name), key = keyOf(name);
    if (!item) return { ops: [], error: 'gone' };
    if (!key) return { ops: [], error: 'empty' };
    const fields = { name: capital(name), amount: clean(f.amount), note: clean(f.note), stores: f.stores, section: f.section };
    const picked = f.section !== sectionOf(state, item);
    if (!picked) fields.section = key === id ? item.section : categoriser(state)(name); // a renamed item is guessed again
    const memory = Object.assign({ name: fields.name, stores: f.stores }, picked ? { section: f.section, sectionPicked: true } : {});
    if (key === id) {
      const data = {};
      for (const k in fields) if (JSON.stringify(fields[k]) !== JSON.stringify(item[k])) data[k] = fields[k];
      if (picked) data.section = f.section;
      if (!Object.keys(data).length) return { ops: [] };
      const ops = [{ op: 'update', path: 'items/' + id, data: Object.assign(data, { updatedAt: now }) }];
      if ('stores' in data || 'section' in data || 'name' in data) ops.push({ op: 'set', merge: true, path: 'ingredients/' + id, data: memory });
      return { ops };
    }
    const target = byId(state.items, key);
    if (target && !target.bought) return { ops: [], error: 'duplicate' };
    const copy = Object.assign({}, item, fields, { ingredientId: key, updatedAt: now });
    for (const k of ['id', 'plan', 'auto', 'planned', 'staple']) delete copy[k]; // renamed, so it no longer stands for what the week needed
    return { ops: [
      { op: 'delete', path: 'items/' + id },
      { op: 'set', path: 'items/' + key, data: copy },
      { op: 'set', merge: true, path: 'ingredients/' + key, data: byId(state.ingredients, key) ? memory : Object.assign({ aliases: [], section: fields.section, sectionPicked: false, createdAt: now }, memory) }] };
  }

  /** What one screen shows. storeId: a store id, 'all', or 'none' for items with no store. */
  function view(state, storeId, now) {
    const live = new Map(liveStores(state.stores).map(s => [s.id, s]));
    const storesOf = i => (i.stores || []).filter(s => live.has(s));
    const here = i => storeId === 'all' || (storeId === 'none' ? !storesOf(i).length : storesOf(i).includes(storeId));
    const open = state.items.filter(i => !i.bought), shown = open.filter(here);
    const counts = { all: open.length, none: open.filter(i => !storesOf(i).length).length };
    for (const id of live.keys()) counts[id] = open.filter(i => storesOf(i).includes(id)).length;
    const categorise = categoriser(state), places = new Map(shown.map(i => [i, sectionOf(state, i, categorise)]));
    const sections = SECTIONS.map(name => ({ name, items: shown.filter(i => places.get(i) === name)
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

  /* ---------- recipes ---------- */
  /** A recipe and its variations, original first. */
  const family = (state, r) => state.recipes.filter(x => (x.of || x.id) === (r.of || r.id)).sort((a, b) => !!a.of - !!b.of || a.createdAt - b.createdAt);

  /** One entry per family, by title. match is the version that fits the search, so a search for "tofu" opens the tofu one. */
  function findRecipes(state, query) {
    const words = clean(query).toLowerCase().split(' ').filter(Boolean);
    const fits = r => { const text = [r.title, r.version, ...(r.tags || []), ...(r.ingredients || []).map(i => i.name + ' ' + (i.said || ''))].join(' ').toLowerCase(); return words.every(w => text.includes(w)); };
    return state.recipes.filter(r => !r.of || !byId(state.recipes, r.of)).map(r => { const all = family(state, r); return { recipe: r, versions: all.length, match: all.find(fits) }; })
      .filter(x => x.match).sort((a, b) => a.recipe.title.localeCompare(b.recipe.title));
  }

  /** A web address that is safe to open, or null. */
  function webLink(text) { const t = clean(text); return /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(t) ? t : null; }

  /** Ops to add or change a recipe, and to remember its ingredient names. f = {title, version, of, source, serves, tags, ingredients, steps}.
      isCommon(name) says whether the app knows a name already, so only new ones are stored. */
  function saveRecipe(state, id, f, { now, by = '', isCommon = () => false }) {
    const title = clean(f.title); if (!title) return { ops: [], error: 'empty' };
    const old = byId(state.recipes, id), rows = f.ingredients.filter(i => clean(i.name));
    const data = { title, version: clean(f.version), of: f.of || null, source: webLink(f.source), serves: f.serves > 0 ? Math.min(999, Math.round(f.serves)) : null,
      tags: uniq(f.tags.map(t => clean(t).toLowerCase()).filter(Boolean)), steps: f.steps.map(clean).filter(Boolean),
      ingredients: rows.map(i => ({ amount: clean(i.amount), unit: i.unit || '', name: capital(clean(i.name)), said: clean(i.said), group: i.group || '' })) };
    const ops = [];
    if (!old) ops.push({ op: 'set', path: 'recipes/' + id, data: Object.assign(data, { addedBy: by, createdAt: now, updatedAt: now }) });
    else {
      // Only what changed is sent, so one phone's new tag doesn't undo the other's new step.
      const diff = {}; for (const k in data) if (JSON.stringify(data[k]) !== JSON.stringify(old[k] === undefined ? null : old[k])) diff[k] = data[k];
      if (Object.keys(diff).length) ops.push({ op: 'update', path: 'recipes/' + id, data: Object.assign(diff, { updatedAt: now }) });
      if (diff.title) for (const r of family(state, old)) if (r.id !== id) ops.push({ op: 'update', path: 'recipes/' + r.id, data: { title } });
    }
    const learn = new Map(), aliasesOf = key => learn.get(key) || (byId(state.ingredients, key) || {}).aliases || [];
    for (const i of rows) {
      const key = keyOf(i.name); if (!key) continue;
      const had = aliasesOf(key), changed = i.heard && i.guess !== undefined && keyOf(i.guess) !== key;
      // A corrected name: remember the wording, unless that wording is itself something else we know. Then it was a swap.
      const fix = changed && i.heard !== key && !isCommon(i.heard) && !(i.sure && i.heard === keyOf(i.guess));
      if (fix && !had.includes(i.heard)) learn.set(key, [...had, i.heard]);
      else if (!byId(state.ingredients, key) && !learn.has(key) && !isCommon(i.name)) learn.set(key, had);
      // One wording means one thing, so the latest correction wins.
      if (fix || (changed && i.heard === key)) for (const g of state.ingredients) if (g.id !== key && aliasesOf(g.id).includes(i.heard)) learn.set(g.id, aliasesOf(g.id).filter(a => a !== i.heard));
    }
    const categorise = categoriser(state);
    for (const [key, aliases] of learn) {
      if (byId(state.ingredients, key)) { ops.push({ op: 'set', merge: true, path: 'ingredients/' + key, data: { aliases } }); continue; }
      const name = capital(clean(rows.find(i => keyOf(i.name) === key).name));
      ops.push({ op: 'set', path: 'ingredients/' + key, data: { name, aliases, stores: [], section: categorise(name), sectionPicked: false, createdAt: now } });
    }
    return { ops, id };
  }

  /** Removing an original keeps its variations: the oldest one takes its place. */
  function removeRecipe(state, id) {
    const r = byId(state.recipes, id); if (!r) return [];
    const rest = r.of ? [] : family(state, r).filter(x => x.id !== id), [first, ...others] = rest;
    return [{ op: 'delete', path: 'recipes/' + id }, ...(first ? [{ op: 'update', path: 'recipes/' + first.id, data: { of: null } }] : []), ...others.map(x => ({ op: 'update', path: 'recipes/' + x.id, data: { of: first.id } }))];
  }

  function exportData(state, now) {
    const sort = l => l.slice().sort((a, b) => a.id < b.id ? -1 : 1);
    return { app: 'meal-planner', schemaVersion: SCHEMA_VERSION, exportedAt: new Date(now).toISOString(),
      home: state.home || {}, stores: sort(state.stores), ingredients: sort(state.ingredients), items: sort(state.items), recipes: sort(Array.isArray(state.recipes) ? state.recipes : []), meals: sort(Array.isArray(state.meals) ? state.meals : []) };
  }

  return { SCHEMA_VERSION, SECTIONS, BOUGHT_VISIBLE_MS, clean, capital, keyOf, parseLine, parsePaste, storeHeading, guessSection, categoriser, sectionOf, addItem, addMany, applyOps,
    setBought, editItem, view, suggest, seedOps, addStore, renameStore, moveStore, archiveStore, liveStores, family, findRecipes, webLink, saveRecipe, removeRecipe, exportData };
});
