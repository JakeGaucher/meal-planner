// The Week tab: days, meals, and turning the week into grocery lists. app.js passes in what it shares.
const Core = window.Core, Reader = window.Reader, Plan = window.Plan;
const NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function setupWeek({ $, el, icon, plural, commit, toast, getState, getUser, openRecipe, openTab, noStore }) {
  const today = () => Plan.localDay(), PLUS = 'M10 3.5v13M3.5 10h13', LEFT = 'M12.5 4l-6 6 6 6', RIGHT = 'M7.5 4l6 6-6 6';
  let week = Plan.weekOf(today()), seen = today(), shut = null;
  const newId = () => 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const mealOf = id => getState().meals.find(m => m.id === id), recipesNow = () => Array.isArray(getState().recipes) ? getState().recipes : [];
  const short = day => new Date(day + 'T12:00:00').toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });
  const span = w => { const n = Plan.weekOf(today()); return `${w === n ? 'This week, ' : w === Plan.addDays(n, 7) ? 'Next week, ' : w === Plan.addDays(n, -7) ? 'Last week, ' : ''}${short(w)} to ${short(Plan.addDays(w, 6))}`; };
  const onDay = at => at.day ? 'on ' + FULL[Plan.daysOf(at.week).indexOf(at.day)] : 'for any day';
  const arrows = (w, go) => el('div', { className: 'span' }, el('button', { type: 'button', className: 'icon', 'aria-label': 'Week before', 'data-key': 'w-', onclick: () => go(Plan.addDays(w, -7)) }, icon(LEFT)), el('span', {}, span(w)), el('button', { type: 'button', className: 'icon', 'aria-label': 'Week after', 'data-key': 'w+', onclick: () => go(Plan.addDays(w, 7)) }, icon(RIGHT)));

  /* ---------- the week ---------- */
  function render() {
    const { meals } = getState(), ready = Array.isArray(meals), now = today();
    $('week-setup').hidden = meals !== 'denied'; $('week-main').hidden = !ready; $('week-foot').hidden = !ready; if (!ready) return;
    if (now !== seen) { if (week === Plan.weekOf(seen)) week = Plan.weekOf(now); seen = now; } // left open past midnight
    const mine = Plan.mealsIn(getState(), week);
    const row = (day, head, cls) => el('div', { className: 'day ' + cls, ...(day ? { 'data-day': day } : {}) }, el('div', {}, ...head), el('div', {}, ...mine.filter(m => (m.day || null) === day).map(mealButton)),
      el('button', { type: 'button', className: 'icon', 'aria-label': 'Add a meal ' + onDay({ week, day }), 'data-key': 'd' + (day || 'any'), onclick: () => addSheet({ week, day }) }, icon(PLUS)));
    $('week-days').replaceChildren(arrows(week, w => { week = w; render(); }),
      ...Plan.daysOf(week).map((day, n) => row(day, [el('span', {}, NAMES[n]), el('small', {}, String(+day.slice(8)))], day === now ? 'now' : day < now ? 'past' : '')),
      row(null, [el('span', {}, 'Any'), el('small', {}, 'day')], 'any'));
    const info = Plan.listInfo(getState(), week), made = !!(info && info.sig), same = made && info.sig === Plan.signature(getState(), week), b = $('make-list');
    b.className = same || !mine.length ? '' : 'primary'; b.disabled = !mine.length && !made;
    b.textContent = !mine.length && !made ? 'Add a meal to make the list' : same ? 'The grocery list is up to date' : made ? 'Update the grocery list' : 'Make the grocery list';
  }
  $('make-list').onclick = () => listSheet();
  function mealButton(m) {
    const s = getState(), r = Plan.recipeOf(s, m), table = Reader.nameTable(s.ingredients);
    const extra = r ? [r.version, m.serves && `serves ${m.serves}`].filter(Boolean).join(' · ') : (m.loose || []).map(l => Reader.readIngredient(l, table).name).join(', ');
    return el('button', { type: 'button', className: 'meal', 'data-key': 'm' + m.id, onclick: () => mealSheet(m.id) }, Plan.label(s, m), extra ? el('small', {}, extra) : null);
  }

  /* ---------- one sheet, used for every step ---------- */
  /** done: the main button, or null. onLeave runs however the sheet is closed, unless it is replaced by another. */
  function sheet(title, done, kids, { leave = 'Cancel', onLeave = null } = {}) {
    shut = onLeave;
    $('sheet').replaceChildren(el('div', { className: 'title' }, el('h2', { id: 'sheet-title', tabIndex: -1 }, title), leave ? el('button', { type: 'button', className: 'plain', id: 'sheet-cancel', onclick: () => $('sheet').close() }, leave) : null, done), ...kids);
    if (!$('sheet').open) $('sheet').showModal(); $('sheet').scrollTop = 0; $('sheet-title').focus();
  }
  $('sheet').addEventListener('close', () => { const f = shut; shut = null; if (f) f(); $('sheet').replaceChildren(); render(); });
  $('sheet').addEventListener('click', e => { if (e.target === $('sheet')) $('sheet').close(); });
  const doneButton = (text, onclick) => el('button', { type: 'button', className: 'primary', onclick }, text);
  /** Lets you pick a day. at is changed in place. */
  function dayPicker(at, pick) {
    const box = el('div', { className: 'days' });
    const draw = () => box.replaceChildren(arrows(at.week, w => { at.day = at.day && Plan.addDays(w, Plan.daysOf(at.week).indexOf(at.day)); at.week = w; draw(); }),
      el('div', { className: 'chips' }, ...[...Plan.daysOf(at.week), null].map(day => el('button', { type: 'button', 'aria-pressed': String(day === at.day), onclick: () => { at.day = day; pick ? pick() : draw(); } }, day ? NAMES[Plan.daysOf(at.week).indexOf(day)] : 'Any day'))));
    draw(); return box;
  }

  function addSheet(at) {
    const input = el('input', { id: 'meal-find', placeholder: 'A recipe, or anything like “leftovers”', autocomplete: 'off', enterKeyHint: 'done', oninput: draw }), box = el('div');
    const free = () => { const title = Core.clean(input.value); if (!title) return; const id = newId(); commit(Plan.addMeal(id, at, { title, now: Date.now(), by: getUser().id })); mealSheet(id); };
    input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); free(); } };
    function draw() {
      const q = Core.clean(input.value), words = q.toLowerCase().split(' ').filter(Boolean);
      const hits = recipesNow().filter(r => { const text = [r.title, r.version, ...r.tags, ...r.ingredients.map(i => i.name)].join(' ').toLowerCase(); return words.every(w => text.includes(w)); }).sort((a, b) => a.title.localeCompare(b.title) || !!a.of - !!b.of || a.createdAt - b.createdAt);
      box.replaceChildren(...(q ? [el('button', { type: 'button', className: 'pick', onclick: free }, `Plan “${q}”`, el('small', {}, 'No recipe needed'))] : []),
        ...hits.map(r => el('button', { type: 'button', className: 'pick', onclick: () => { add(at, r); $('sheet').close(); } }, r.title, r.version ? el('small', {}, r.version) : null)),
        ...(!hits.length && !q ? [el('p', { className: 'empty' }, 'No recipes yet. Type any meal to plan it.')] : []));
    }
    draw(); sheet('Add a meal ' + onDay(at), null, [el('label', { className: 'sr', htmlFor: 'meal-find' }, 'Meal'), el('div', { className: 'search' }, input), box]); input.focus();
  }
  function add(at, recipe) {
    const id = newId(); commit(Plan.addMeal(id, at, { recipe, now: Date.now(), by: getUser().id }));
    toast(`${recipe.title} planned ${onDay(at)}.`, [{ op: 'delete', path: 'meals/' + id }]);
  }
  function planRecipe(r) {
    const at = { week: week < Plan.weekOf(today()) ? Plan.weekOf(today()) : week, day: undefined };
    sheet('Plan it', null, [el('p', { className: 'hint' }, r.version ? `${r.title}, ${r.version}` : r.title), dayPicker(at, () => { add(at, r); $('sheet').close(); })]);
  }

  function mealSheet(id) {
    const m = mealOf(id); if (!m) return;
    const s = getState(), r = Plan.recipeOf(s, m), at = { week: m.week, day: m.day || null }, kids = []; let serves = m.serves, loose = null;
    const save = () => { const was = mealOf(id); if (!was) return; const f = { week: at.week, day: at.day, serves }; if (loose) f.loose = loose.value.split('\n').map(Core.clean).filter(Boolean); commit(Plan.editMeal(was, f, Date.now())); };
    if (r) {
      kids.push(el('button', { type: 'button', className: 'plain', onclick: () => { $('sheet').close(); openRecipe(r.id); } }, 'Open the recipe'));
      if (r.version) kids.unshift(el('p', { className: 'hint' }, r.version));
      if (r.serves) {
        const n = el('b', {}, String(serves)), by = x => () => { serves = Math.max(1, Math.min(99, serves + x)); n.textContent = serves; };
        kids.push(el('label', {}, 'Servings, for this meal only'), el('div', { className: 'step' }, el('button', { type: 'button', 'aria-label': 'Fewer servings', onclick: by(-1) }, '−'), n, el('button', { type: 'button', 'aria-label': 'More servings', onclick: by(1) }, '+')));
      }
    } else kids.push(el('label', { htmlFor: 'meal-loose' }, 'What do you need to buy for it? One per line, or leave it blank.'), loose = el('textarea', { id: 'meal-loose', rows: 4, value: (m.loose || []).join('\n') }));
    kids.push(el('label', {}, 'Day'), dayPicker(at), el('div', { className: 'actions' }, el('button', { type: 'button', className: 'danger', onclick: () => {
      const was = mealOf(id); shut = null; $('sheet').close(); if (!was) return; const { id: _, ...data } = was;
      commit([{ op: 'delete', path: 'meals/' + id }]); toast(`${Plan.label(getState(), m)} taken off the week.`, [{ op: 'set', path: 'meals/' + id, data }]);
    } }, 'Take off the week')));
    sheet(Plan.label(s, m), doneButton('Done', () => $('sheet').close()), kids, { leave: '', onLeave: save });
  }

  /* ---------- week to list ---------- */
  // Choices are kept here until the list is made, so Cancel leaves everything as it was.
  function listSheet() {
    const w = week, s0 = getState(), info = Plan.listInfo(s0, w), staples = {}, stores = {}, names = {}, home = {}, skip = new Set(), offered = new Set(), box = el('div');
    const go = doneButton('', make), all = () => Plan.needs(getState(), w, staples).map(e => names[e.key] ? { ...e, name: names[e.key] } : e);
    const live = Core.liveStores(s0.stores), alive = new Set(live.map(x => x.id)), storesFor = e => (stores[e.key] || (openItem(e.key) || {}).stores || e.stores).filter(x => alive.has(x));
    function openItem(key) { const i = getState().items.find(x => x.id === key); return i && !i.bought ? i : null; }
    const id = ids => [...ids].sort().join('+'), nameOf = v => v ? live.filter(x => v.split('+').includes(x.id)).map(x => x.name).join(' or ') : noStore;
    // One list per store, plus pairs already in use, such as Walmart or Superstore.
    const pairs = [...new Set([...(alive.has('walmart') && alive.has('superstore') ? ['superstore+walmart'] : []), ...[...s0.ingredients, ...s0.items].map(x => id((x.stores || []).filter(y => alive.has(y)))).filter(v => v.includes('+'))])];
    const places = [...pairs, ...live.map(x => x.id), ''];
    // Offered once: a line starts ticked unless it was left off last time or is already bought.
    const offer = list => { for (const e of list) if (!offered.has(e.key)) { offered.add(e.key); if ((info && info.skip.includes(e.key)) || Plan.gotIt(s0, w, e)) skip.add(e.key); } };
    const count = () => { const n = all().filter(e => Plan.toBuy(e) && !skip.has(e.key)).length; go.textContent = n ? `Add ${plural(n, 'item')}` : 'Save'; };
    function draw() {
      const list = all(); offer(list); const buy = list.filter(Plan.toBuy), kept = list.filter(e => e.staple); for (const e of buy) if (!(e.key in home)) home[e.key] = id(storesFor(e));
      const add = el('input', { placeholder: 'Add a staple', 'aria-label': 'Add a staple', autocomplete: 'off', enterKeyHint: 'done' }); add.setAttribute('list', 'r-names');
      const addStaple = () => { const name = Core.capital(Core.clean(add.value)), key = Core.keyOf(name); if (!key) return; names[key] = (getState().ingredients.find(g => g.id === key) || {}).name || name; staples[key] = 'low'; draw(); };
      const row = e => el('div', { className: 'need' }, el('label', {}, el('input', { type: 'checkbox', checked: !skip.has(e.key), onchange: x => { x.target.checked ? skip.delete(e.key) : skip.add(e.key); count(); } }),
        el('span', {}, e.name, e.amount ? el('i', {}, e.amount) : null, el('small', {}, [Plan.gotIt(s0, w, e) ? 'already bought' : '', e.staple === 'out' ? 'you ran out' : e.staple === 'low' ? 'running low' : '', e.from.join(', ')].filter(Boolean).join(' · ')))), storeMenu(e));
      box.replaceChildren(el('h3', {}, 'Staples: what’s left at home?'), el('p', { className: 'hint' }, kept.length ? 'Only Low and Out go on the list.' : 'Things you usually have, like oil or salt. Add them here, or pick “Always at home” below. Only Low and Out go on the list.'),
        ...kept.map(e => el('div', { className: 'staple' }, el('span', {}, e.name), ...['have', 'low', 'out'].map(v => el('button', { type: 'button', 'aria-pressed': String(v === e.staple), 'aria-label': `${e.name}: ${v}`, onclick: () => { staples[e.key] = v; skip.delete(e.key); draw(); } }, Core.capital(v))),
          el('button', { type: 'button', className: 'icon', 'aria-label': `${e.name} is not a staple`, onclick: () => { staples[e.key] = null; draw(); } }, icon('M5.5 5.5l9 9M14.5 5.5l-9 9')))),
        el('form', { className: 'staple-add', onsubmit: e => { e.preventDefault(); addStaple(); } }, add, el('button', {}, 'Add')),
        ...places.flatMap(v => { const here = buy.filter(e => home[e.key] === v); return here.length ? [el('h3', {}, nameOf(v)), ...here.map(row)] : []; }),
        ...(buy.length ? [el('p', { className: 'hint', style: 'margin-top:12px' }, 'A store you change is remembered for next time.')] : [el('p', { className: 'empty' }, 'Nothing to buy for this week.')]));
      count();
    }
    // The row stays where it is until the list is made, so nothing jumps while you work down it.
    function storeMenu(e) {
      const now = id(storesFor(e));
      return el('select', { className: now === home[e.key] ? '' : 'moved', 'aria-label': `Store for ${e.name}`, onchange: x => {
        const v = x.target.value; if (v === 'home') { staples[e.key] = 'have'; names[e.key] = e.name; delete stores[e.key]; return draw(); }
        stores[e.key] = v ? v.split('+') : []; x.target.className = v === home[e.key] ? '' : 'moved';
      } }, ...places.filter(v => v || !now).map(v => el('option', { value: v, selected: v === now }, nameOf(v))), el('option', { value: 'home' }, 'Always at home'));
    }
    function make() {
      const s = getState(), { ops, total } = Plan.buildList(s, w, { skip: [...skip], stores, staples, names }, { now: Date.now(), by: getUser().id, today: today() }), back = Plan.undoOf(s, ops, w);
      commit(ops); $('sheet').close(); openTab('groceries'); toast(total ? `${plural(total, 'item')} on your lists.` : 'Your lists are up to date.', () => { commit(back); openTab('week'); });
    }
    draw(); sheet(span(w).split(',')[0].replace(/ to .*/, ''), go, [box]);
  }

  return { render, planRecipe };
}
