import * as Data from './data.js';
import { setupRecipes } from './recipes.js';
import { setupWeek } from './week.js';
import { setupImport } from './importer.js';
const Core = window.Core, Plan = window.Plan, VERSION = '0.4.0';
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const k in props) k in e ? (e[k] = props[k]) : e.setAttribute(k, props[k]);
  e.append(...kids.filter(k => k != null && k !== '')); return e;
};
const icon = d => { const s = document.createElement('span'); s.innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="${d}"/></svg>`; return s.firstChild; };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

let state = null, user = null, stop = null, seeded = false, editing = null, editStores = [], undo = null, toastTimer, off = {}, status = '';
let shop = null, asking = null, hold = 0, holdTimer; // shop: the open store's id, 'none' for items without a store, or null on the first screen

function show(id) { for (const s of ['loading', 'message', 'signin', 'app']) $(s).hidden = s !== id; }
function message(title, text, action, run) {
  $('message-title').textContent = title; $('message-text').textContent = text;
  $('message-action').hidden = !action; $('message-action').textContent = action || ''; $('message-action').onclick = run; show('message');
}
/** back: ops to undo with, or a function to call. */
function toast(text, back) {
  $('toast-text').textContent = text; undo = back || null; $('toast-undo').hidden = !undo; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, undo ? 7000 : 3500);
}
function error(id, text) { $(id).textContent = text || ''; $(id).hidden = !text; }

/** Shows the change at once. Firestore also reports it back through watch(), online or not. */
function commit(ops) {
  if (!ops.length) return;
  state = Core.applyOps(state, ops); render();
  new Promise(ok => ok(Data.write(ops))).catch(e => {
    if (e.code === 'not-found') toast('That item was already removed on another phone.');
    else toast('That change was not saved. Please try again.');
    console.warn('write failed', e.code);
  });
}

/* ---------- lists ---------- */
const NO_STORE = 'No store yet';
const itemOf = id => state.items.find(i => i.id === id);
const itemsIn = (id, now) => Core.view(state, id, now).sections.flatMap(s => s.items);

function render() {
  if (!state) return;
  const now = Date.now();
  // Just after a tick, wait so the highlighter can finish before the item moves down.
  if (now < hold) { clearTimeout(holdTimer); holdTimer = setTimeout(render, hold - now + 10); return; }
  const v = Core.view(state, shop || 'all', now), focus = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.key : null;
  // Off the groceries, only being offline is worth a line that moves the page.
  $('sync').textContent = tab === 'groceries' ? status || (v.counts.all ? `${v.counts.all} to get` : 'Nothing to get') : status === 'Offline' ? status : ''; $('sync').hidden = !$('sync').textContent;
  $('stores').replaceChildren(...[...v.stores, ...(v.counts.none ? [{ id: 'none', name: NO_STORE }] : [])].map(s => {
    const names = itemsIn(s.id, now).map(i => i.name).join(', ');
    return el('button', { type: 'button', className: 'store-row', 'data-store': s.id, 'data-key': 's' + s.id }, el('b', {}, s.name), el('em', {}, String(v.counts[s.id] || '')), el('small', {}, names || 'Nothing to get'));
  }));
  if (shop && shop !== 'none' && !v.stores.some(s => s.id === shop)) closeShop();
  if (shop) renderShop(v);
  recipes.render(); week.render();
  if (focus) { const f = [...document.querySelectorAll('#app [data-key]')].find(b => b.dataset.key === focus); if (f) f.focus({ preventScroll: true }); }
  if ($('settings').open) renderSettings();
}
function renderShop(v) {
  const store = v.stores.find(s => s.id === shop), left = v.counts[shop] || 0;
  $('shop-name').textContent = store ? store.name : NO_STORE; $('shop-left').textContent = status || (left ? `${left} to get` : 'All done');
  const row = i => {
    const extra = [i.note, v.otherStores(i).length ? 'or ' + v.otherStores(i).join(', ') : '', i.staple === 'out' ? 'you ran out' : i.staple === 'low' ? 'running low' : '', Plan.mealsFor(i).join(', ')].filter(Boolean).join(' · ');
    return el('div', { className: 'row' + (i.bought ? ' on' : '') },
      el('button', { type: 'button', className: 'tick', role: 'checkbox', 'aria-checked': String(!!i.bought), 'data-tick': i.id, 'data-key': 't' + i.id },
        el('span', {}, i.name, i.amount ? el('i', {}, i.amount) : null), extra ? el('small', {}, extra) : null),
      el('button', { type: 'button', className: 'icon more', 'aria-label': `Edit ${i.name}`, 'data-edit': i.id, 'data-key': 'e' + i.id }, '⋯'));
  };
  const rows = [...v.sections.flatMap(s => [el('h2', {}, s.name), ...s.items.map(row)]), ...(v.bought.length ? [el('h2', {}, 'Checked off'), ...v.bought.map(row)] : [])];
  $('list').replaceChildren(...(rows.length ? rows : [el('p', { className: 'empty' }, 'Nothing to get here.')]));
}
$('list').onclick = e => {
  const t = e.target.closest('[data-tick]'), d = e.target.closest('[data-edit]');
  if (d) return openEdit(d.dataset.edit);
  const i = t && itemOf(t.dataset.tick); if (!i) return;
  const bought = !i.bought; t.parentNode.classList.toggle('on', bought); t.setAttribute('aria-checked', bought);
  hold = Date.now() + 600; commit(Core.setBought(i, bought, Date.now()));
};

/* ---------- moving between the stores and one store ---------- */
function slide(page, x, animate) {
  for (const id of ['home', page]) $(id).classList.toggle('anim', animate);
  $(page).style.visibility = x < 1 ? 'visible' : 'hidden';
  $(page).style.transform = `translateX(${x * 100}%)`; $('home').style.transform = `translateX(${(x - 1) * 25}%)`;
}
const place = (x, animate) => slide('shop', x, animate);
let tab = 'groceries';
function openTab(name) {
  tab = name; hideSuggest(); clearAsk();
  for (const b of $('tabs').children) b.dataset.tab === name ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  for (const id of ['week', 'recipes', 'groceries']) $(id).hidden = id !== name;
  try { localStorage.setItem('tab', name); } catch {}
  render();
}
$('tabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) openTab(b.dataset.tab); };
function remember() { try { shop ? localStorage.setItem('shop', JSON.stringify({ shop, at: Date.now() })) : localStorage.removeItem('shop'); } catch {} }
function openShop(id, animate = true) {
  shop = id; hold = 0; clearAsk(); hideSuggest(); $('shop-scroll').scrollTop = 0; render(); if (!shop) return;
  $('shop').inert = false; $('home').inert = true; place(0, animate); remember();
  if (animate) $('back').focus({ preventScroll: true });
}
function closeShop() {
  const was = shop; shop = null; hold = 0; hideSuggest(); if (document.activeElement) document.activeElement.blur();
  $('shop').inert = true; $('home').inert = false; place(1, true); remember(); render();
  const b = [...$('stores').children].find(x => x.dataset.store === was); if (b) b.focus({ preventScroll: true });
}
$('stores').onclick = e => { const b = e.target.closest('[data-store]'); if (b) openShop(b.dataset.store); };
$('back').onclick = closeShop;

// Swipe right anywhere on a page to go back. The page follows the finger, then finishes or springs back.
function swipeAway(id, close) {
  const page = $(id), place = (x, animate) => slide(id, x, animate); let d = null, moved = false, wheel = 0, wheelTimer;
  page.addEventListener('pointerdown', e => { if (!e.isPrimary) return; moved = false; d = e.target.closest('input') ? null : { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId, on: false, p: 0 }; });
  page.addEventListener('pointermove', e => {
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.on) {
      if ((Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) || dx < -10) { d = null; return; }
      if (dx < 10) return;
      Object.assign(d, { on: true, x: e.clientX, t: e.timeStamp }); moved = true; page.setPointerCapture(e.pointerId); return;
    }
    d.p = Math.max(0, dx / page.clientWidth); place(Math.min(d.p, 0.999), false);
  });
  const end = e => {
    if (!d || e.pointerId !== d.id) return;
    const { on, p, t } = d; d = null; if (!on) return;
    const quick = p > 0.08 && p * page.clientWidth / Math.max(1, e.timeStamp - t) > 0.45;
    if (e.type === 'pointerup' && (p > 0.35 || quick)) close(); else place(0, true);
  };
  page.addEventListener('pointerup', end); page.addEventListener('pointercancel', end);
  page.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true); // a swipe never ticks
  page.addEventListener('wheel', e => {
    if (page.inert || Math.abs(e.deltaX) < Math.abs(e.deltaY)) return;
    e.preventDefault(); wheel += e.deltaX; clearTimeout(wheelTimer); wheelTimer = setTimeout(() => { wheel = 0; }, 200);
    if (wheel < -90) { wheel = 0; close(); }
  }, { passive: false });
  page.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
}
swipeAway('shop', closeShop);
const recipes = setupRecipes({ $, el, icon, plural, commit, toast, error, getState: () => state, getUser: () => user, slide, swipeAway, plan: r => week.planRecipe(r) });
const week = setupWeek({ $, el, icon, plural, commit, toast, getState: () => state, getUser: () => user, openRecipe: id => recipes.show(id), openTab, noStore: NO_STORE });
const importer = setupImport({ $, el, plural, commit, toast, error, getState: () => state, getUser: () => user, openTab });
for (const id of ['recipes-retry', 'week-retry']) $(id).onclick = () => location.reload();

// Keep the add box above the iPhone keyboard, which covers the page without resizing it.
if (window.visualViewport) {
  const fit = () => { const v = visualViewport, up = innerHeight - v.height > 120; document.body.classList.toggle('typing', up); $('app').style.height = up ? v.height + 'px' : ''; $('app').style.top = up ? v.offsetTop + 'px' : ''; };
  visualViewport.addEventListener('resize', fit); visualViewport.addEventListener('scroll', fit);
}

/* ---------- add ---------- */
const currentStores = () => shop && shop !== 'none' ? [shop] : [];
const storeNames = ids => Core.liveStores(state.stores).filter(s => ids.includes(s.id)).map(s => s.name);
function add(text, input) {
  const line = Core.parseLine(text), r = Core.addItem(state, { name: line.name, amount: line.amount, stores: currentStores(), now: Date.now(), by: user.id });
  if (r.status === 'empty') return;
  hold = 0; clearAsk(); commit(r.ops); input.value = ''; hideSuggest();
  const item = itemOf(r.id), names = storeNames(item.stores);
  if (r.status === 'already') toast(`${r.name} is already on the list.`);
  else if (r.status === 'updated') toast(`${r.name} was already on the list, so it was updated.`);
  else if (!shop && names.length) toast(`${r.name} added to ${names.join(' or ')}.`);
  if (!shop && !names.length) ask(item);
  if (shop) { const b = [...$('list').querySelectorAll('[data-tick]')].find(x => x.dataset.tick === r.id); if (b) b.scrollIntoView({ block: 'nearest' }); }
}
// A new item added from the first screen has no store yet, so offer the stores as one-tap choices.
function ask(item) {
  asking = item.id; $('ask').hidden = false;
  $('ask').replaceChildren(el('p', {}, `Where do you buy ${item.name}?`), el('div', { className: 'chips' }, ...Core.liveStores(state.stores).map(s => el('button', { type: 'button', onclick: () => {
    const i = itemOf(asking); clearAsk(); if (!i) return;
    const r = Core.editItem(state, i.id, { name: i.name, amount: i.amount, note: i.note, stores: [s.id], section: i.section }, Date.now());
    commit(r.ops); toast(`${i.name} added to ${s.name}.`);
  } }, s.name))));
}
function clearAsk() { asking = null; $('ask').hidden = true; }
function hideSuggest() { $('suggest').hidden = true; $('suggest').replaceChildren(); }
function renderSuggest(input) {
  const line = Core.parseLine(input.value), found = Core.suggest(state, input.value);
  if (input.value) clearAsk();
  $('suggest').replaceChildren(...found.map(g => el('button', { type: 'button', onpointerdown: e => e.preventDefault(), onclick: () => add((line.amount ? line.amount + ' ' : '') + g.name, input) }, g.name)));
  $('suggest').hidden = !found.length;
}
for (const where of ['home', 'shop']) {
  const input = $(`add-${where}-text`);
  $('add-' + where).onsubmit = e => { e.preventDefault(); add(input.value, input); };
  input.oninput = () => renderSuggest(input);
  input.onpaste = e => { const t = e.clipboardData.getData('text/plain'); if (t.trim().split(/[\r\n\u2028]+/).length > 1) { e.preventDefault(); openPaste(t); } };
}

/* ---------- paste a list ---------- */
function openPaste(text) { $('paste-text').value = text; off = {}; renderPaste(); $('paste').showModal(); }
const pasteLines = () => Core.parsePaste($('paste-text').value, state.stores, currentStores()[0]);
const included = (l, n) => l.kind === 'item' && (n in off ? !off[n] : !l.done);
function renderPaste() {
  const lines = pasteLines(), nameOf = id => state.stores.find(s => s.id === id).name;
  $('paste-preview').replaceChildren(...lines.map((l, n) => l.kind === 'store' ? el('h3', {}, l.stores.map(nameOf).join(' or '))
    : l.kind === 'heading' ? el('p', { className: 'skip' }, `${l.raw} (heading, not added)`)
    : el('label', { className: 'row' }, el('input', { type: 'checkbox', id: 'paste-' + n, checked: included(l, n), onchange: e => { off[n] = !e.target.checked; count(); } }),
        el('span', {}, l.name, l.amount ? ` · ${l.amount}` : ''), l.done ? el('small', {}, 'ticked in Notes') : null)));
  count();
}
function count() { const n = pasteLines().filter(included).length; $('paste-go').disabled = !n; $('paste-go').textContent = n ? `Add ${plural(n, 'item')}` : 'Add items'; }
$('open-paste').onclick = () => openPaste('');
$('paste-text').oninput = () => { off = {}; renderPaste(); };
$('paste-cancel').onclick = () => $('paste').close();
$('paste-form').onsubmit = e => {
  e.preventDefault();
  const r = Core.addMany(state, pasteLines().filter(included), { now: Date.now(), by: user.id });
  commit(r.ops); $('paste').close();
  const c = r.count; toast([`${plural(c.added, 'item')} added`, c.updated + c.already ? `${c.updated + c.already} already on the list` : ''].filter(Boolean).join(', ') + '.');
};

/* ---------- edit ---------- */
$('edit-section').append(...Core.SECTIONS.map(s => el('option', { value: s }, s)));
function openEdit(id) {
  const i = itemOf(id); if (!i) return;
  editing = id; editStores = (i.stores || []).slice(); error('edit-error');
  $('edit-name').value = i.name; $('edit-amount').value = i.amount || ''; $('edit-note').value = i.note || '';
  $('edit-section').value = Core.sectionOf(state, i);
  drawEditStores(); $('edit').showModal(); $('edit-title').tabIndex = -1; $('edit-title').focus();
}
function drawEditStores() {
  $('edit-stores').replaceChildren(...Core.liveStores(state.stores).map(s => el('button', { type: 'button', 'aria-pressed': String(editStores.includes(s.id)),
    onclick: () => { editStores = editStores.includes(s.id) ? editStores.filter(x => x !== s.id) : [...editStores, s.id]; drawEditStores(); } }, s.name)));
}
$('edit-form').onsubmit = e => {
  e.preventDefault();
  const r = Core.editItem(state, editing, { name: $('edit-name').value, amount: $('edit-amount').value, note: $('edit-note').value, stores: editStores, section: $('edit-section').value }, Date.now());
  if (r.error === 'gone') { $('edit').close(); return toast('That item was already removed on another phone.'); }
  if (r.error) return error('edit-error', r.error === 'duplicate' ? 'That item is already on the list.' : 'Enter a name.');
  hold = 0; commit(r.ops); $('edit').close();
};
$('edit-cancel').onclick = () => $('edit').close();
$('edit-remove').onclick = () => {
  const i = itemOf(editing); $('edit').close(); if (!i) return;
  const { id, ...data } = i; commit([{ op: 'delete', path: 'items/' + id }]);
  toast(`${i.name} removed.`, [{ op: 'set', path: 'items/' + id, data }]);
};
$('toast-undo').onclick = () => { const back = undo; $('toast').hidden = true; undo = null; if (typeof back === 'function') back(); else if (back) commit(back); };

/* ---------- settings ---------- */
function renderSettings() {
  const stores = Core.liveStores(state.stores); importer.render();
  if (!$('store-list').contains(document.activeElement) || document.activeElement.tagName !== 'INPUT')
    $('store-list').replaceChildren(...stores.map((s, n) => el('div', { className: 'store' },
      el('input', { value: s.name, 'aria-label': 'Store name', id: 'store-' + s.id, onchange: e => {
        const r = Core.renameStore(state, s.id, e.target.value); error('store-error', r.error === 'duplicate' ? 'You already have a store with that name.' : '');
        if (r.error) e.target.value = s.name; else commit(r.ops); } }),
      el('button', { type: 'button', disabled: !n, 'aria-label': `Move ${s.name} up`, onclick: () => commit(Core.moveStore(state, s.id, -1)) }, 'Up'),
      el('button', { type: 'button', disabled: n === stores.length - 1, 'aria-label': `Move ${s.name} down`, onclick: () => commit(Core.moveStore(state, s.id, 1)) }, 'Down'),
      el('button', { type: 'button', className: 'danger', 'aria-label': `Remove ${s.name}`, onclick: () => { commit(Core.archiveStore(s.id)); $('settings').close(); toast(`${s.name} removed. Its items are kept.`, Core.archiveStore(s.id, false)); } }, 'Remove'))));
  const last = state.home && state.home.lastExportAt, days = last ? Math.floor((Date.now() - last) / 864e5) : null;
  $('backup-age').textContent = last ? `Last export: ${days < 1 ? 'today' : plural(days, 'day') + ' ago'}. Keep the file somewhere safe.` : 'Never exported. Firebase keeps your lists, but this file is your only backup.';
  $('who').textContent = user.email || ''; $('version').textContent = `Version ${VERSION}, data version ${Core.SCHEMA_VERSION}`;
}
$('open-settings').onclick = () => { error('store-error'); error('signout-error'); error('import-error'); renderSettings(); $('settings').showModal(); };
$('settings-close').onclick = () => $('settings').close();
$('store-add').onsubmit = e => {
  e.preventDefault(); const r = Core.addStore(state, $('store-name').value);
  error('store-error', r.error === 'duplicate' ? 'You already have a store with that name.' : r.error ? 'Enter a store name.' : '');
  if (!r.error) { $('store-name').value = ''; $('store-name').blur(); commit(r.ops); }
};
$('export').onclick = async () => {
  const now = Date.now(), file = new File([JSON.stringify(Core.exportData(state, now), null, 2)], 'meal-planner-backup.json', { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file] });
    else { const a = el('a', { href: URL.createObjectURL(file), download: file.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
  } catch (e) { if (e.name !== 'AbortError') toast('The export did not work. Please try again.'); return; }
  commit([{ op: 'set', merge: true, path: 'home', data: { lastExportAt: now } }]);
};
$('signout').onclick = async () => {
  error('signout-error'); $('signout').disabled = true;
  const done = await Data.signOut().catch(() => false); $('signout').disabled = false;
  if (done) location.reload(); else error('signout-error', 'Some changes have not been sent yet. Connect to the internet, then sign out.');
};
for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', e => { if (e.target === d && d.id === 'settings') d.close(); });

/* ---------- sign in ---------- */
const SIGNIN_ERRORS = { 'auth/network-request-failed': 'No connection. Try again when you are online.', 'auth/too-many-requests': 'Too many tries. Wait a few minutes, then try again.', 'auth/user-disabled': 'This account is turned off.' };
$('signin-form').onsubmit = async e => {
  e.preventDefault(); error('signin-error'); $('signin-go').disabled = true;
  try { await Data.signIn($('email').value.trim(), $('password').value); $('password').value = ''; }
  catch (x) { error('signin-error', SIGNIN_ERRORS[x.code] || 'That email and password do not match an account.'); }
  $('signin-go').disabled = false;
};
$('forgot').onclick = async () => {
  const email = $('email').value.trim(); if (!email) return error('signin-error', 'Enter your email first.');
  try { await Data.resetPassword(email); error('signin-error'); toast('If that account exists, a reset email is on its way.'); }
  catch (x) { error('signin-error', SIGNIN_ERRORS[x.code] || 'Could not send the email. Check the address.'); }
};

/* ---------- start ---------- */
function onData({ state: next, pending, fromCache }) {
  state = next;
  if (!state.home && !fromCache && !seeded) { seeded = true; return commit(Core.seedOps(Date.now())); }
  if (!state.home && fromCache && !state.stores.length) return; // first run on this phone: wait for the server
  if ($('app').hidden) {
    show('app'); for (const id of ['shop', 'recipe']) { slide(id, 1, false); $(id).inert = true; }
    let was = ''; try { was = localStorage.getItem('tab'); } catch {} openTab(['week', 'recipes'].includes(was) ? was : 'groceries');
    // iOS may close the app mid-shop, so go back to the store that was open within the last two hours.
    try { const was = JSON.parse(localStorage.getItem('shop')); if (was && Date.now() - was.at < 72e5 && (was.shop === 'none' || Core.liveStores(state.stores).some(x => x.id === was.shop))) openShop(was.shop, false); } catch {}
  }
  if (!restored && Array.isArray(state.recipes)) { restored = true; if (tab === 'recipes') recipes.restore(); }
  status = !navigator.onLine ? 'Offline' : pending ? 'Saving…' : fromCache ? 'Connecting…' : '';
  render();
}
function onError(e) {
  if (stop) { stop(); stop = null; }
  if (e.code === 'permission-denied') message('No access', `${user.email} is not on the list of people who can open this kitchen.`, 'Sign out', async () => { await Data.signOut(); location.reload(); });
  else message('Something went wrong', 'Your lists could not be opened.', 'Try again', () => location.reload());
  console.warn('watch failed', e.code);
}
let last = null, restored = false; const onChange = d => { last = d; onData(d); };
for (const ev of ['online', 'offline']) addEventListener(ev, () => last && state && onData({ ...last, state }));
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

if (!Data.configured) message('Not set up yet', 'Add your Firebase settings to config.js. The steps are in SETUP.md.');
else Data.onUser(u => {
  if (stop) { stop(); stop = null; }
  user = u; if (!u) { state = null; return show('signin'); }
  show('loading'); stop = Data.watch(onChange, onError);
});

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator && window.isSecureContext) {
  const hadWorker = !!navigator.serviceWorker.controller; let reloading = false;
  const offer = w => { $('update').hidden = false; $('reload').onclick = () => { reloading = true; w.postMessage({ type: 'SKIP_WAITING' }); }; };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloading) location.reload(); });
  navigator.serviceWorker.register('sw.js').then(reg => {
    if (reg.waiting && hadWorker) offer(reg.waiting);
    reg.addEventListener('updatefound', () => { const w = reg.installing; w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); }); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(e => console.warn('service worker', e));
}
