// The Recipes tab: list, recipe page and editor. app.js passes in what it shares.
const Core = window.Core, Reader = window.Reader;
const DRAFT = 'recipe-draft';

export function setupRecipes({ $, el, icon, plural, commit, toast, error, getState, getUser, slide, swipeAway, plan }) {
  let open = null, ed = null, gone = 0; // open: the recipe on screen. ed: what the editor holds.
  const recipeOf = id => (getState().recipes || []).find(r => r.id === id);
  const table = () => Reader.nameTable(getState().ingredients);
  const newId = () => 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  /* ---------- list ---------- */
  function render() {
    const { recipes } = getState(), ready = Array.isArray(recipes);
    $('recipes-setup').hidden = recipes !== 'denied'; $('recipes-main').hidden = !ready; $('recipes-foot').hidden = !ready;
    if (!ready) return;
    const query = $('find').value.trim(), found = Core.findRecipes(getState(), query);
    $('recipe-list').replaceChildren(...(found.length ? found.map(({ recipe: r, versions, match }) => el('button', { type: 'button', className: 'recipe-row', 'data-key': 'r' + r.id, onclick: () => show(match.id) },
      el('b', {}, r.title), el('em', {}, versions > 1 ? `${versions} versions` : ''), el('small', {}, r.ingredients.map(i => i.name).join(', ') || 'Just a name so far')))
      : [el('p', { className: 'empty' }, query ? 'No recipe matches that.' : 'No recipes yet. Add one by pasting it, or by typing just a name.')]));
    if (!open) return;
    if (recipeOf(open)) return renderPage();
    // One save arrives as several updates, so a new recipe can be missing for a moment. Close only if it stays missing.
    clearTimeout(gone); gone = setTimeout(() => { if (open && !recipeOf(open)) close(); }, 500);
  }
  $('find').oninput = render;
  $('find').onkeydown = e => { if (e.key === 'Enter') $('find').blur(); };

  /* ---------- one recipe ---------- */
  // The wording is shown only when the tidy name leaves something out.
  const wording = i => {
    if (!i.said) return '';
    const again = Reader.readIngredient(i.said), rest = i.said.replace(/^[\d\s½¼¾⅓⅔⅛\/.–-]+/, '');
    return Core.keyOf(rest) === Core.keyOf(`${i.unit} ${i.name}`) || Core.keyOf(rest) === Core.keyOf(i.name) || (again.heard === Core.keyOf(i.name) && !/[(,]/.test(i.said)) ? '' : i.said;
  };
  function renderPage() {
    const r = recipeOf(open), all = Core.family(getState(), r), kids = []; let group = '';
    $('recipe-title').textContent = r.title;
    if (all.length > 1) kids.push(el('div', { className: 'chips' }, ...all.map(v => el('button', { type: 'button', 'aria-pressed': String(v.id === r.id), onclick: () => { open = v.id; remember(); renderPage(); } }, v.version || 'Original'))));
    const about = [r.serves && `Serves ${r.serves}`, ...r.tags].filter(Boolean).join(' · '); if (about) kids.push(el('p', { className: 'about' }, about));
    if (r.ingredients.length) kids.push(el('h2', {}, 'Ingredients'));
    for (const i of r.ingredients) {
      if (i.group !== group) { group = i.group; if (group) kids.push(el('h3', {}, group)); }
      kids.push(el('div', { className: 'line' }, el('em', {}, Reader.amountText(i)), el('span', {}, i.name, wording(i) ? el('small', {}, wording(i)) : null)));
    }
    if (r.steps.length) kids.push(el('h2', {}, 'Steps'), el('ol', {}, ...r.steps.map(s => el('li', {}, el('span', {}, s)))));
    if (!r.ingredients.length && !r.steps.length) kids.push(el('p', { className: 'empty' }, 'Just a name so far. Tap Edit to add more.'));
    const link = Core.webLink(r.source); if (link) kids.push(el('a', { className: 'source', href: link, target: '_blank', rel: 'noopener noreferrer' }, Reader.instagramLink(link) ? 'Open the Instagram post' : 'Open where it’s from'));
    $('recipe-body').replaceChildren(...kids);
  }
  function remember() { try { open ? localStorage.setItem('recipe', JSON.stringify({ id: open, at: Date.now() })) : localStorage.removeItem('recipe'); } catch {} }
  function show(id, animate = true) {
    open = id; renderPage(); $('recipe-scroll').scrollTop = 0; $('recipe').inert = false; $('home').inert = true; slide('recipe', 0, animate); remember();
    if (animate) $('recipe-back').focus({ preventScroll: true });
  }
  function close() { open = null; $('recipe').inert = true; $('home').inert = false; slide('recipe', 1, true); remember(); }
  $('recipe-back').onclick = close; swipeAway('recipe', close);
  $('recipe-edit').onclick = () => edit(fromRecipe(recipeOf(open)));
  $('recipe-plan').onclick = () => plan(recipeOf(open));
  $('recipe-vary').onclick = () => { const r = recipeOf(open); edit({ ...fromRecipe(r, true), id: null, of: r.of || r.id, version: '' }); };

  /* ---------- editor ---------- */
  const blankRow = () => ({ amount: '', unit: '', name: '', said: '', group: '', sure: true });
  const fromReader = i => ({ ...i, guess: i.name, group: i.group || '' });
  // In a saved recipe a new name is usually a swap. It is a correction only if the old name was one the app had not known.
  const swapped = i => i.saved && !i.heard && Core.keyOf(i.name) !== Core.keyOf(i.guess);
  function fromRecipe(r, varying) {
    return { id: r.id, of: r.of || null, title: r.title, version: r.version || '', source: r.source || '', serves: r.serves || '', tags: r.tags.join(', '), steps: r.steps.join('\n'), left: [],
      rows: r.ingredients.map(i => { const again = i.said ? Reader.readIngredient(i.said) : {}; const unknown = !varying && again.heard === Core.keyOf(i.name) && !Reader.inStarter(i.name); return { ...i, sure: true, saved: true, guess: i.name, heard: unknown ? again.heard : '' }; }) };
  }
  const blank = title => ({ id: null, of: null, isNew: true, title, version: '', source: '', serves: '', tags: '', steps: '', left: [], rows: [], pasted: '' });

  function edit(what) {
    ed = what; const varying = !!ed.of;
    $('recipe-form-title').textContent = ed.isNew ? 'New recipe' : varying && !ed.id ? 'Save a variation' : 'Edit recipe';
    $('r-paste-box').hidden = !ed.isNew; $('r-text').value = ed.pasted || ''; $('r-title-box').hidden = varying; $('r-version-box').hidden = !varying;
    $('r-title').value = ed.title; $('r-version').value = ed.version; $('r-steps').value = ed.steps; $('r-serves').value = ed.serves; $('r-tags').value = ed.tags; $('r-source').value = ed.source || '';
    $('r-remove').hidden = !ed.id; error('r-error'); $('r-read').textContent = '';
    drawRows(); drawLeft(); drawPost(ed.isNew && !ed.rows.length && Reader.instagramLink(ed.source)); $('recipe-form').showModal(); $('recipe-form').scrollTop = 0; $('recipe-form-title').focus();
  }
  function collect() { Object.assign(ed, { title: $('r-title').value, version: $('r-version').value, steps: $('r-steps').value, serves: $('r-serves').value, tags: $('r-tags').value, source: $('r-source').value, pasted: $('r-text').value }); return ed; }
  // iOS can close the app while you copy a recipe from another one, so a new recipe is kept on this phone until saved.
  function keep() { if (!ed || !$('recipe-form').open) return; collect(); try { localStorage.setItem(DRAFT, JSON.stringify(ed)); } catch {} }
  const forget = () => { try { localStorage.removeItem(DRAFT); } catch {} };
  $('recipe-form').addEventListener('input', keep); $('recipe-form').addEventListener('change', keep);
  const isEmpty = () => { collect(); return ed.isNew && !ed.title.trim() && !ed.rows.length && !ed.steps.trim() && !ed.pasted.trim() && !ed.source.trim(); };

  function drawRows(focus) {
    let group = '';
    $('r-rows').replaceChildren(...ed.rows.flatMap((i, n) => { const head = i.group !== group && i.group ? [el('h3', {}, i.group)] : []; group = i.group; return [...head, rowOf(i, n)]; }));
    if (focus != null) { const inputs = $('r-rows').querySelectorAll('.r-name'); if (inputs[focus]) inputs[focus].focus(); }
  }
  function rowOf(i, n) {
    const row = el('div', { className: 'ing' + (i.sure ? '' : ' check') }), settle = () => { if (!i.sure) { i.sure = true; i.checked = true; row.classList.remove('check'); } note.textContent = said(); };
    const said = () => swapped(i) ? '' : i.sure ? (wording(i) ? `Original: ${i.said}` : '') : `Check this one. Original: ${i.said}`;
    const note = el('small', {}, said());
    const unit = el('select', { 'aria-label': 'Unit', onchange: e => { i.unit = e.target.value; settle(); } }, el('option', { value: '' }, 'no unit'),
      ...Object.entries(Reader.UNITS).map(([label, list]) => el('optgroup', { label }, ...list.map(u => el('option', { value: u, selected: u === i.unit }, u)))));
    const name = el('input', { className: 'r-name', value: i.name, 'aria-label': 'Ingredient', placeholder: 'Ingredient', autocomplete: 'off', enterKeyHint: 'next', oninput: e => { i.name = e.target.value; settle(); },
      onchange: () => { if (!i.said && /^[\d½¼¾⅓⅔⅛]/.test(i.name.trim()) && !i.amount) { Object.assign(i, fromReader(Reader.readIngredient(i.name, table())), { group: i.group }); drawRows(); } },
      onkeydown: e => { if (e.key !== 'Enter') return; e.preventDefault(); name.blur(); ed.rows.splice(n + 1, 0, { ...blankRow(), group: i.group }); drawRows(n + 1); keep(); },
      onpaste: e => { const text = e.clipboardData.getData('text/plain'); if (text.trim().split(/[\r\n\u2028]+/).length < 2) return; e.preventDefault();
        ed.rows.splice(n, i.name ? 0 : 1, ...Reader.readRecipe('Ingredients\n' + text, getState().ingredients).ingredients.map(fromReader)); drawRows(); keep(); } });
    name.setAttribute('list', 'r-names');
    row.append(el('input', { className: 'r-amount', value: i.amount, 'aria-label': 'Amount', placeholder: 'Amt', autocomplete: 'off', oninput: e => { i.amount = e.target.value; settle(); } }), unit, name,
      el('button', { type: 'button', className: 'icon', 'aria-label': `Remove ${i.name || 'this row'}`, onclick: () => { ed.rows.splice(ed.rows.indexOf(i), 1); drawRows(); keep(); } }, icon('M5.5 5.5l9 9M14.5 5.5l-9 9')), note);
    return row;
  }
  $('r-add').onclick = () => { const end = ed.rows[ed.rows.length - 1]; ed.rows.push({ ...blankRow(), group: end ? end.group : '' }); drawRows(ed.rows.length - 1); };

  function drawLeft() {
    $('r-left').hidden = !ed.left.length; $('r-left-title').textContent = `Left out: ${plural(ed.left.length, 'line')}`;
    const move = (n, to) => { const [line] = ed.left.splice(n, 1); if (to === 'row') { ed.rows.push(fromReader(Reader.readIngredient(line, table()))); drawRows(); } else $('r-steps').value = [$('r-steps').value.trim(), line].filter(Boolean).join('\n'); drawLeft(); keep(); };
    $('r-left-lines').replaceChildren(...ed.left.map((line, n) => el('div', { className: 'left' }, el('span', {}, line), el('button', { type: 'button', onclick: () => move(n, 'row') }, 'Ingredient'), el('button', { type: 'button', onclick: () => move(n, 'step') }, 'Step'))));
  }
  /* Instagram doesn't let another website read a post, so the post is shown in Instagram's own frame and the person copies the description out of it. */
  let shown = '';
  function drawPost(post) {
    $('r-insta').hidden = !post; if (!post) { shown = ''; return $('r-insta-post').replaceChildren(); }
    if (shown === post.url) return; shown = post.url;
    $('r-insta-how').textContent = post.id ? 'Scroll down in the post to its description. Hold your finger on the text, select it all and tap Copy. Then tap the button below.' : 'This kind of link doesn’t say which post it is, so the post can’t be shown here. Copy the description another way, then tap the button below.';
    $('r-insta-post').replaceChildren(...(post.id ? [el('iframe', { src: `${post.url}embed/captioned/`, title: 'The Instagram post', referrerPolicy: 'strict-origin-when-cross-origin' })] : []));
  }
  $('r-insta-paste').onclick = async () => {
    let text = ''; try { text = await navigator.clipboard.readText(); } catch {}
    const post = Reader.instagramLink(text);
    if (!text.trim() || (post && !post.rest)) { $('r-text').focus(); $('r-read').textContent = text.trim() ? 'That’s the link again. Copy the description first.' : 'Nothing came through. Hold your finger in the box above and tap Paste.'; return; }
    $('r-text').value = text; readPaste();
  };

  $('recipe-form').addEventListener('close', () => drawPost(null)); // stops a playing video

  function readPaste() {
    let text = $('r-text').value.trim(); error('r-error'); if (!text) return;
    const post = Reader.instagramLink(text);
    if (post) { $('r-source').value = post.url; text = $('r-text').value = post.rest; }
    const insta = post || Reader.instagramLink($('r-source').value);
    const same = post && (getState().recipes || []).find(r => (Reader.instagramLink(r.source) || {}).url === post.url), had = same ? `You already saved this post as ${same.title}. ` : '';
    if (!text) { drawPost(post); $('r-read').textContent = had; $('r-insta').scrollIntoView({ block: 'start' }); return keep(); }
    if (/^https?:\/\/\S+$/i.test(text)) { $('r-source').value = text; $('r-text').value = ''; $('r-read').textContent = 'The link is kept with the recipe, but the app can’t read other websites. Copy the recipe’s text from the page and paste that too.'; return keep(); }
    const r = (insta ? Reader.readCaption : Reader.readRecipe)(text, getState().ingredients);
    ed.rows = r.ingredients.map(fromReader); ed.left = r.left;
    // A name you typed stays. One taken from an earlier paste gives way to the new one.
    const named = $('r-title').value.trim(); if (r.title && (!named || named === ed.readTitle)) { $('r-title').value = r.title; ed.readTitle = r.title; }
    if (r.serves) $('r-serves').value = r.serves; $('r-steps').value = r.steps.join('\n');
    const check = ed.rows.filter(i => !i.sure).length; if (ed.rows.length || r.steps.length) drawPost(null);
    $('r-read').textContent = !ed.rows.length && !r.steps.length ? had + 'No recipe found in that text. Many posts keep it in the comments or on the poster’s website. If you can copy it there, paste it here.' : `${had}Found ${plural(ed.rows.length, 'ingredient')} and ${plural(r.steps.length, 'step')}.${check ? ` ${check} marked to check.` : ''}`;
    drawRows(); drawLeft(); keep();
  }
  $('r-text').addEventListener('paste', () => setTimeout(readPaste)); $('r-go').onclick = readPaste;
  $('r-names').replaceChildren(...Reader.STARTER_NAMES.map(value => el('option', { value })));

  $('recipe-form-form').onsubmit = e => {
    e.preventDefault(); collect();
    if (ed.of && !ed.version.trim()) { $('r-version').focus(); return error('r-error', 'Say what’s different, so you can tell the versions apart.'); }
    const id = ed.id || newId(), isNew = !ed.id;
    const r = Core.saveRecipe(getState(), id, { ...ed, serves: parseInt(ed.serves, 10) || null, tags: ed.tags.split(','), steps: ed.steps.split('\n'), ingredients: ed.rows.map(i => ({ ...i, said: swapped(i) ? '' : i.said, sure: !(i.checked || i.saved) })) },
      { now: Date.now(), by: getUser().id, isCommon: Reader.inStarter });
    if (r.error) { $('r-title').focus(); return error('r-error', 'Give it a name.'); }
    if (ed.id && !recipeOf(ed.id)) { return error('r-error', 'This recipe was removed on another phone. Cancel, then add it again if you still want it.'); }
    ed = null; forget(); $('recipe-form').close(); commit(r.ops); if (isNew) { $('find').value = ''; show(id); render(); } toast(isNew ? 'Recipe saved.' : 'Changes saved.');
  };
  function cancel() {
    const empty = isEmpty(), was = JSON.stringify(ed), changed = !empty && localStorage.getItem(DRAFT); forget(); ed = null; $('recipe-form').close();
    if (changed) toast('Changes discarded.', () => edit(JSON.parse(was)));
  }
  $('r-cancel').onclick = cancel; $('recipe-form').addEventListener('cancel', e => { e.preventDefault(); cancel(); });
  $('r-remove').onclick = () => {
    const r = recipeOf(ed.id); forget(); ed = null; $('recipe-form').close(); if (!r) return;
    const before = Core.family(getState(), r), ops = Core.removeRecipe(getState(), r.id); close(); commit(ops);
    const back = before.map(({ id, ...data }) => ({ op: id === r.id ? 'set' : 'update', path: 'recipes/' + id, data: id === r.id ? data : { of: data.of || null } }));
    toast(`${r.version || r.title} removed.`, back);
  };
  $('new-recipe').onclick = () => edit(blank($('find').value.trim()));

  /** Called once the data is on screen: reopens the recipe or the unsaved draft from before iOS closed the app. */
  function restore() {
    if (!Array.isArray(getState().recipes)) return;
    try { const was = JSON.parse(localStorage.getItem('recipe')); if (was && Date.now() - was.at < 72e5 && recipeOf(was.id)) show(was.id, false); } catch {}
    try { const draft = JSON.parse(localStorage.getItem(DRAFT)); if (draft) edit(draft); } catch { forget(); }
  }
  return { render, restore, show };
}
