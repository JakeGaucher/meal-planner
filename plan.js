// The week: which meals are on which day, and what they need. No screen or database code.
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(require('./core.js'), require('./reader.js')); else root.Plan = make(root.Core, root.Reader); })(typeof self !== 'undefined' ? self : this, function (Core, Reader) {
  /* ---------- days, as "2026-12-29" ---------- */
  const toDate = day => new Date(day + 'T00:00:00Z'), toDay = d => d.toISOString().slice(0, 10);
  const addDays = (day, n) => { const d = toDate(day); d.setUTCDate(d.getUTCDate() + n); return toDay(d); };
  /** The Monday that starts the week. */
  const weekOf = day => addDays(day, -((toDate(day).getUTCDay() + 6) % 7));
  const daysOf = week => [0, 1, 2, 3, 4, 5, 6].map(n => addDays(week, n));
  /** Today on this phone, not in UTC. */
  const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  /* ---------- meals ---------- */
  const listOf = x => Array.isArray(x) ? x : [];
  const recipeOf = (state, m) => m.recipeId ? listOf(state.recipes).find(r => r.id === m.recipeId) : undefined;
  /** A meal keeps the title it was planned with, so it still reads well after its recipe is removed. */
  const label = (state, m) => { const r = recipeOf(state, m); return r ? r.title : m.title; };
  const mealsIn = (state, week) => listOf(state.meals).filter(m => m.week === week).sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
  /** at = {week, day}, where day is null for any day that week. */
  function addMeal(id, at, { recipe, title = '', now, by = '' }) {
    return [{ op: 'set', path: 'meals/' + id, data: { week: at.week, day: at.day || null, recipeId: recipe ? recipe.id : null, title: recipe ? recipe.title : Core.clean(title), serves: recipe && recipe.serves || null, loose: [], addedBy: by, createdAt: now, updatedAt: now } }];
  }
  function editMeal(m, f, now) {
    const data = {}; for (const k in f) if (JSON.stringify(f[k]) !== JSON.stringify(m[k])) data[k] = f[k];
    return Object.keys(data).length ? [{ op: 'update', path: 'meals/' + m.id, data: { ...data, updatedAt: now } }] : [];
  }

  /* ---------- amounts ---------- */
  // Weights add to weights and volumes to volumes. Cups and grams stay side by side.
  const FAMILY = { g: ['weight', 'metric', 1], kg: ['weight', 'metric', 1000], oz: ['weight', 'us', 28.35], lb: ['weight', 'us', 453.6],
    ml: ['volume', 'metric', 1], L: ['volume', 'metric', 1000], tsp: ['volume', 'us', 5], tbsp: ['volume', 'us', 15], cup: ['volume', 'us', 240], 'fl oz': ['volume', 'us', 30], pint: ['volume', 'us', 480], quart: ['volume', 'us', 960] };
  const LADDER = { weight: { metric: [['kg', 1000], ['g', 0]], us: [['lb', 453.6], ['oz', 0]] }, volume: { metric: [['L', 1000], ['ml', 0]], us: [['cup', 60], ['tbsp', 15], ['tsp', 0]] } };
  // Kitchen measures and pieces round up to a fraction you can use. Weights and litres round to one decimal.
  const neat = (n, unit) => {
    if (['kg', 'lb', 'oz', 'L'].includes(unit)) { const half = Math.round(n * 4) / 4; return Math.abs(half - n) < 0.03 ? half : Math.round(n * 10) / 10; }
    const w = Math.floor(n + 0.02); return w + [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1].find(v => v >= n - w - 0.02);
  };
  /** {"g": 500, "clove": 4} as text to shop by. "each" stands for no unit, because the database refuses an empty name. */
  function amountText(sums) {
    const groups = new Map(), out = [], say = (n, unit) => out.push(Reader.amountText({ amount: Reader.writeNumber(unit === 'g' || unit === 'ml' ? Math.round(n) : neat(n, unit)), unit: unit === 'each' ? '' : unit }));
    for (const unit in sums) { const f = FAMILY[unit]; if (!f) { say(sums[unit], unit); continue; } groups.set(f[0], [...(groups.get(f[0]) || []), unit]); }
    for (const [family, units] of groups) {
      if (units.length === 1 && !['g', 'ml'].includes(units[0])) { say(sums[units[0]], units[0]); continue; }
      const base = units.reduce((t, u) => t + sums[u] * FAMILY[u][2], 0), system = units.some(u => FAMILY[u][1] === 'metric') ? 'metric' : 'us';
      const [unit] = LADDER[family][system].find(([, least]) => base >= least - 0.01); say(base / FAMILY[unit][2], unit);
    }
    return out.join(' + ');
  }
  const addSums = list => list.reduce((t, s) => { for (const u in s) t[u] = Math.round(((t[u] || 0) + s[u]) * 1000) / 1000; return t; }, {});

  /* ---------- week to list ---------- */
  const FREE = new Set(['water', 'ice', 'ice-cube', 'ice-water', 'tap-water', 'hot-water']);
  /** Everything a week's meals use, plus the staples that are low or out. staples: choices made on the screen but not saved yet, key -> status or null.
      Each: {key, name, sums, amount, from, stores, staple: null|'have'|'low'|'out', meal: whether a meal uses it}. */
  function needs(state, week, staples = {}) {
    const table = Reader.nameTable(state.ingredients), known = new Map(state.ingredients.map(g => [g.id, g])), out = new Map();
    const entry = (key, name) => {
      if (!out.has(key)) { const g = known.get(key); out.set(key, { key, name: g ? g.name : Core.capital(name), sums: {}, from: [], meal: false, stores: g && g.stores || [], staple: key in staples ? staples[key] : g && g.staple || null }); }
      return out.get(key);
    };
    for (const m of mealsIn(state, week)) {
      const r = recipeOf(state, m), times = r && r.serves && m.serves ? m.serves / r.serves : 1, title = label(state, m);
      for (const i of r ? r.ingredients : listOf(m.loose).map(l => Reader.readIngredient(l, table))) {
        const key = Core.keyOf(i.name); if (!key || FREE.has(key)) continue;
        const e = entry(key, i.name), n = Reader.readNumber(i.amount); e.meal = true; if (!e.from.includes(title)) e.from.push(title);
        if (n > 0) e.sums = addSums([e.sums, { [i.unit || 'each']: n * times }]);
      }
    }
    for (const g of state.ingredients) if (g.staple || staples[g.id]) entry(g.id, g.name);
    for (const key in staples) if (staples[key] && !out.has(key)) entry(key, key.replace(/-/g, ' '));
    // A staple is bought as a bottle or a bag, so a recipe's teaspoons don't matter.
    return [...out.values()].map(e => ({ ...e, amount: e.staple ? '' : amountText(e.sums) })).sort((a, b) => a.name.localeCompare(b.name));
  }
  const toBuy = e => e.staple !== 'have';
  /** Changes when the week's meals need something different, so the app can say the list is out of date. */
  function signature(state, week) {
    const text = JSON.stringify(needs(state, week).filter(e => e.meal).map(e => [e.key, Object.entries(e.sums).sort()])); let h = 5381;
    for (let i = 0; i < text.length; i++) h = (h * 33 ^ text.charCodeAt(i)) >>> 0; return h.toString(36);
  }
  const listInfo = (state, week) => (state.home && state.home.lists && state.home.lists[week]) || null;
  /** Bought already for this week, and nothing more is needed. */
  const gotIt = (state, week, e) => { const i = state.items.find(x => x.id === e.key), p = i && i.bought && i.plan && i.plan[week]; return !!p && JSON.stringify(addSums([p.sums])) === JSON.stringify(e.sums); };

  /** Ops that put a week on the lists. Your own items, edits and ticks stay: only what an earlier build added is changed or taken away.
      choice = {skip: [keys], stores: {key: [ids]}, staples: {key: status}, names: {key: name}}. */
  function buildList(state, week, choice, { now, by = '', today }) {
    const { skip = [], stores = {}, staples = {}, names = {} } = choice, ops = [], count = { added: 0, changed: 0, removed: 0 }, all = needs(state, week, staples);
    const known = new Map(state.ingredients.map(g => [g.id, g])), items = new Map(state.items.map(i => [i.id, i])), categorise = Core.categoriser(state), live = new Set(Core.liveStores(state.stores).map(s => s.id));
    const thisWeek = weekOf(today), wanted = all.filter(e => toBuy(e) && !skip.includes(e.key)), keep = new Set(wanted.map(e => e.key));
    const names_ = e => names[e.key] || e.name;
    for (const e of all) {
      const g = known.get(e.key), memory = {};
      if (e.key in stores && JSON.stringify(stores[e.key]) !== JSON.stringify(g && g.stores || [])) memory.stores = stores[e.key];
      if (e.key in staples && (g && g.staple || null) !== staples[e.key]) memory.staple = staples[e.key];
      if (!g && (keep.has(e.key) || Object.keys(memory).length)) ops.push({ op: 'set', path: 'ingredients/' + e.key, data: { name: names_(e), aliases: [], stores: [], section: categorise(names_(e)), sectionPicked: false, createdAt: now, ...memory } });
      else if (g && Object.keys(memory).length) ops.push({ op: 'set', merge: true, path: 'ingredients/' + e.key, data: memory });
    }
    for (const e of wanted) {
      const i = items.get(e.key), open = i && !i.bought, mine = { sums: e.staple ? {} : e.sums, from: e.from };
      const usual = (stores[e.key] || (open && i.stores && i.stores.length ? i.stores : e.stores)).filter(s => live.has(s)), plan = { [week]: mine };
      if (open) for (const w in i.plan || {}) if (w !== week && w >= thisWeek) plan[w] = i.plan[w];
      const auto = amountText(addSums(Object.values(plan).map(p => p.sums)));
      if (!open) { ops.push({ op: 'set', path: 'items/' + e.key, data: { name: names_(e), ingredientId: e.key, amount: auto, auto, plan, planned: true, staple: e.staple, note: '', section: categorise(names_(e)), stores: usual, bought: false, boughtAt: null, addedBy: by, createdAt: now, updatedAt: now } }); count.added++; continue; }
      const edited = i.auto === undefined ? !!i.amount : i.amount !== i.auto, next = { plan, auto, staple: e.staple, stores: usual, ...(edited ? {} : { amount: auto }) }, data = {};
      for (const k in next) if (JSON.stringify(next[k]) !== JSON.stringify(i[k] === undefined && k === 'staple' ? null : i[k])) data[k] = next[k];
      if (Object.keys(data).length) { ops.push({ op: 'update', path: 'items/' + e.key, data: { ...data, updatedAt: now } }); count.changed++; }
    }
    for (const i of state.items) {
      if (i.bought || !i.plan || !i.plan[week] || keep.has(i.id)) continue;
      const plan = { ...i.plan }; delete plan[week]; const left = Object.keys(plan).length, edited = i.amount !== i.auto || !!i.note;
      if (!left && i.planned && !edited) { ops.push({ op: 'delete', path: 'items/' + i.id }); count.removed++; continue; }
      const auto = amountText(addSums(Object.values(plan).map(p => p.sums)));
      ops.push({ op: 'update', path: 'items/' + i.id, data: { plan, auto, ...(i.amount === i.auto ? { amount: auto } : {}), updatedAt: now } });
    }
    const lists = {}; for (const w in state.home && state.home.lists || {}) if (w >= addDays(thisWeek, -7)) lists[w] = state.home.lists[w];
    lists[week] = { sig: signature(state, week), skip: skip.filter(k => { const e = all.find(x => x.key === k); return e && toBuy(e) && !gotIt(state, week, e); }), at: now };
    ops.push({ op: 'set', merge: true, path: 'home', data: { lists } });
    return { ops, count, total: wanted.length };
  }
  /** Ops that put back whatever the given ops are about to change. Work it out before applying them. */
  function undoOf(state, ops, week) {
    return ops.map(({ path }) => {
      if (path === 'home') return { op: 'set', merge: true, path, data: { lists: { ...(state.home && state.home.lists), [week]: listInfo(state, week) || { sig: '', skip: [], at: 0 } } } };
      const [col, id] = path.split('/'), was = state[col].find(x => x.id === id); if (!was) return { op: 'delete', path };
      const { id: _, ...data } = was; return { op: 'set', path, data };
    });
  }
  /** Which meals an item is for. */
  const mealsFor = item => [...new Set(Object.values(item.plan || {}).flatMap(p => p.from || []))];

  return { addDays, weekOf, daysOf, localDay, recipeOf, label, mealsIn, addMeal, editMeal, amountText, needs, toBuy, signature, listInfo, gotIt, buildList, undoOf, mealsFor };
});
