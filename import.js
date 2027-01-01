/* Loads a file of finished recipes, made outside the app. No DOM, no Firebase.
   The file never overwrites a recipe: one you already have is skipped, and one that is only a name is filled in.
   {app:'meal-planner', kind:'recipes', recipes:[{title, serves, tags, source, steps, notes, ingredients:[{amount, unit, name, said, group, check}]}]}
   check says why a line needs a look. notes are shown while importing and not saved. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./reader.js'));
  else root.Importer = factory(root.Core, root.Reader);
})(typeof self !== 'undefined' ? self : this, function (Core, Reader) {
  'use strict';
  const text = v => typeof v === 'string' ? Core.clean(v) : typeof v === 'number' && Number.isFinite(v) ? String(v) : '';
  const list = v => Array.isArray(v) ? v : [];
  // The id comes from the title, so loading the same file on both phones can't make two copies.
  const idOf = title => 'file-' + Core.keyOf(title);

  /** Returns {recipes} or {error}. Anything odd stops the import here, before a recipe is saved half right. */
  function readFile(raw) {
    let f; try { f = JSON.parse(String(raw).replace(/^\uFEFF/, '')); } catch { return { error: 'That isn’t a recipe file.' }; }
    if (!f || f.app !== 'meal-planner') return { error: 'That isn’t a recipe file.' };
    if (f.kind !== 'recipes') return { error: 'That’s a backup, not a recipe file. The app can’t load backups yet.' };
    if (!list(f.recipes).length) return { error: 'There are no recipes in that file.' };
    const recipes = [];
    for (const [n, r] of f.recipes.entries()) {
      const title = text(r && r.title), where = `Recipe ${n + 1}${title ? ` (${title})` : ''}`;
      if (!title) return { error: `${where} has no name.` };
      const rows = [];
      for (const i of list(r.ingredients)) {
        const name = text(i && i.name), unit = text(i && i.unit);
        if (!name) return { error: `${where} has an ingredient with no name.` };
        if (unit && !Reader.ALL_UNITS.includes(unit)) return { error: `${where} has a unit the app doesn’t know: ${unit}.` };
        rows.push({ amount: text(i.amount), unit, name, said: text(i.said), group: text(i.group), check: i.check === true ? 'Check this one' : text(i.check) });
      }
      recipes.push({ title, serves: Number(r.serves) > 0 ? Number(r.serves) : null, source: text(r.source), tags: list(r.tags).map(text).filter(Boolean), steps: list(r.steps).map(text).filter(Boolean), notes: list(r.notes).map(text).filter(Boolean), ingredients: rows });
    }
    return { recipes };
  }

  /** What would happen to each recipe: 'new', 'fill' (you have only its name), 'have' or 'twice' (same name earlier in the file). */
  function check(state, recipes) {
    const seen = new Set();
    return recipes.map(recipe => {
      const key = Core.keyOf(recipe.title), twice = seen.has(key); seen.add(key);
      const same = state.recipes.filter(r => Core.keyOf(r.title) === key), before = state.recipes.find(r => r.id === idOf(recipe.title)), old = same[0] || before;
      const bare = same.length === 1 && !old.ingredients.length && !old.steps.length;
      return { recipe, id: old ? old.id : idOf(recipe.title), status: twice ? 'twice' : !old ? 'new' : bare ? 'fill' : 'have' };
    });
  }

  /** Ingredient names the app doesn't know yet, once each, with the closest name it does know. Lines marked to check are left out. */
  function newNames(state, recipes) {
    const table = Reader.nameTable(state.ingredients), found = new Map();
    for (const r of recipes) for (const i of r.ingredients) {
      const key = Core.keyOf(i.name); if (i.check || table.has(key)) continue;
      const entry = found.get(key) || { key, name: i.name, recipes: [] };
      if (!entry.recipes.includes(r.title)) entry.recipes.push(r.title); found.set(key, entry);
    }
    const names = [...table, ...[...found.values()].map(x => [x.key, x.name])];
    for (const x of found.values()) {
      let best = ''; x.like = '';
      // "Smoked streaky bacon" ends in "bacon".
      for (const [key, name] of names) if (x.key.endsWith('-' + key) && key.length > best.length) { best = key; x.like = name; }
    }
    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /** picked: ids to save. names: {key: corrected name}. rows: {'id/row': {amount, unit, name}} for lines that were checked. */
  function build(state, recipes, { picked, names = {}, rows = {} }, { now, by }) {
    const start = state, ops = []; let count = 0;
    for (const { recipe, id, status } of check(state, recipes)) {
      if (!['new', 'fill'].includes(status) || !picked.includes(id)) continue;
      const table = Reader.nameTable(state.ingredients), tidy = name => table.get(Core.keyOf(name)) || name;
      const old = state.recipes.find(r => r.id === id) || { tags: [] };
      const ingredients = recipe.ingredients.map((i, n) => {
        const fixed = rows[id + '/' + n]; if (fixed) return { ...i, ...fixed, name: tidy(fixed.name) };
        const key = Core.keyOf(i.name), better = !i.check && Core.clean(names[key]);
        // heard and guess teach the app the wording, as a correction in the editor does.
        return better && Core.keyOf(better) !== key ? { ...i, name: tidy(better), heard: key, guess: i.name, sure: false } : { ...i, name: tidy(better || i.name) };
      });
      const r = Core.saveRecipe(state, id, { version: '', of: null, ...recipe, serves: recipe.serves || old.serves, source: recipe.source || old.source, tags: [...old.tags, ...recipe.tags], ingredients }, { now: now + count, by, isCommon: Reader.inStarter });
      ops.push(...r.ops); state = Core.applyOps(state, r.ops); count++;
    }
    return { ops, count, undo: undo(start, ops) };
  }

  /** Ops that put back every document the given ops touch. */
  function undo(state, ops) {
    return [...new Set(ops.map(o => o.path))].map(path => {
      const [col, id] = path.split('/'), was = state[col].find(x => x.id === id); if (!was) return { op: 'delete', path };
      const { id: _, ...data } = was; return { op: 'set', path, data };
    });
  }

  return { readFile, check, newNames, build };
});
