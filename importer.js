// The "Load recipes" screen, opened from Settings. app.js passes in what it shares.
const Core = window.Core, Reader = window.Reader, Importer = window.Importer;
const WHY = { have: 'You already have this one', twice: 'Twice in this file, so only the first is used', fill: 'Fills in the one you have by name only' };

export function setupImport({ $, el, plural, commit, toast, error, getState, getUser, openTab }) {
  let recipes = [], off = new Set(), names = {}, rows = {};
  const usable = () => Importer.check(getState(), recipes).filter(x => x.status === 'new' || x.status === 'fill');
  const picked = () => usable().filter(x => !off.has(x.id));

  $('open-import').onclick = () => { error('import-error'); $('import-file').value = ''; $('import-file').click(); };
  $('import-file').onchange = async () => {
    const file = $('import-file').files[0]; if (!file) return;
    const r = Importer.readFile(await file.text().catch(() => '')); if (r.error) return error('import-error', r.error);
    recipes = r.recipes; off = new Set(); names = {}; rows = {};
    $('settings').close(); draw(); $('import').showModal(); $('import').scrollTop = 0; $('import-title').focus();
  };

  function draw() {
    const all = Importer.check(getState(), recipes), flagged = all.filter(x => WHY[x.status] !== WHY.have && x.status !== 'twice').reduce((n, x) => n + x.recipe.ingredients.filter(i => i.check).length, 0);
    $('import-about').textContent = `${plural(all.length, 'recipe')} in this file.${flagged ? ` ${plural(flagged, 'line')} to check.` : ''}`;
    $('import-list').replaceChildren(...all.map(({ recipe: r, id, status }) => {
      const can = status === 'new' || status === 'fill', about = [WHY[status], can && plural(r.ingredients.length, 'ingredient'), can && plural(r.steps.length, 'step')].filter(Boolean).join(' · ');
      return el('div', { className: 'import-recipe' },
        el('label', { className: 'row' }, el('input', { type: 'checkbox', checked: can, disabled: !can, onchange: e => { e.target.checked ? off.delete(id) : off.add(id); drawNames(); } }), el('span', {}, r.title, el('small', {}, about))),
        ...(can ? [...r.notes.map(n => el('p', { className: 'hint' }, n)), ...r.ingredients.map((i, n) => i.check ? line(i, id + '/' + n) : null)] : []));
    }));
    drawNames();
  }
  function line(i, at) {
    const row = el('div', { className: 'ing check' }), now = { amount: i.amount, unit: i.unit, name: i.name };
    const set = k => e => { now[k] = e.target.value; rows[at] = { ...now, name: Core.clean(now.name) || i.name }; row.classList.remove('check'); };
    row.append(el('input', { className: 'r-amount', value: i.amount, 'aria-label': 'Amount', placeholder: 'Amt', autocomplete: 'off', oninput: set('amount') }),
      el('select', { 'aria-label': 'Unit', onchange: set('unit') }, el('option', { value: '' }, 'no unit'), ...Object.entries(Reader.UNITS).map(([label, l]) => el('optgroup', { label }, ...l.map(u => el('option', { value: u, selected: u === i.unit }, u))))),
      el('input', { className: 'r-name', value: i.name, 'aria-label': 'Ingredient', autocomplete: 'off', oninput: set('name') }),
      el('small', {}, `${i.check}${i.said ? `. Original: ${i.said}` : ''}`));
    row.querySelector('.r-name').setAttribute('list', 'r-names'); return row;
  }
  function drawNames() {
    const chosen = picked(), list = Importer.newNames(getState(), chosen.map(x => x.recipe));
    $('import-names-box').hidden = !list.length; $('import-names-title').textContent = plural(list.length, 'new ingredient name');
    $('import-names').replaceChildren(...list.map(x => {
      const input = el('input', { value: names[x.key] ?? x.name, 'aria-label': `Name for ${x.name}`, autocomplete: 'off', oninput: e => { names[x.key] = e.target.value; } }); input.setAttribute('list', 'r-names');
      return el('div', { className: 'import-name' }, input, x.like ? el('button', { type: 'button', onclick: () => { names[x.key] = input.value = x.like; } }, `Use ${x.like}`) : null, el('small', {}, x.recipes.join(', ')));
    }));
    $('import-go').disabled = !chosen.length; $('import-go').textContent = chosen.length ? `Save ${chosen.length}` : 'Nothing to save';
  }
  $('import-cancel').onclick = () => $('import').close();
  $('import-form').onsubmit = e => {
    e.preventDefault();
    const r = Importer.build(getState(), recipes, { picked: picked().map(x => x.id), names, rows }, { now: Date.now(), by: getUser().id });
    $('import').close(); commit(r.ops); openTab('recipes'); toast(`${plural(r.count, 'recipe')} saved.`, r.undo);
  };
  return { render: () => { $('import-box').hidden = !Array.isArray(getState().recipes); } };
}
