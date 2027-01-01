// Builds one self-contained page with sample data and no Firebase, for trying the screens. Usage: node tests/make-demo.js OUT.html
const fs = require('fs'), path = require('path'), read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const data = `const Data = (() => {
  let state = { home: null, stores: [], ingredients: [], items: [], recipes: [], meals: [] }, tell = () => {};
  const emit = () => tell({ state, pending: false, fromCache: false });
  const now = Date.now(), put = ops => { state = window.Core.applyOps(state, ops); };
  put(window.Core.seedOps(now));
  put(window.Core.addMany(state, window.Core.parsePaste('Walmart / Superstore\\n2 kg onions\\nMilk 2\\n12 eggs\\nBananas\\nPaper towels\\nCostco\\nRice 10 kg\\nFrozen peas\\nAsian market\\nBok choy\\nDried shiitake\\nLocal stores\\nSourdough bread', state.stores), { now, by: 'demo' }).ops);
  const save = (id, text, f = {}) => { const r = window.Reader.readRecipe(text, state.ingredients); put(window.Core.saveRecipe(state, id, { version: '', of: null, tags: [], ...r, ...f }, { now: now + state.recipes.length, by: 'demo', isCommon: window.Reader.inStarter }).ops); };
  const soup = 'Weeknight noodle soup\\nServes 4\\nIngredients\\n6 cups chicken broth\\n1 lb ground pork\\n2 tbsp soy sauce\\n1 pack rice noodles\\nLarge handful fresh cilantro leaves\\nInstructions\\n1. Brown the pork.\\n2. Add the broth and soy sauce, then simmer for ten minutes.\\n3. Add the noodles and top with cilantro.';
  save('soup', soup, { tags: ['quick'] }); save('soup-tofu', soup.replace('1 lb ground pork', '1 block firm tofu').replace('the pork', 'the tofu'), { of: 'soup', version: 'With tofu', tags: ['quick'] });
  save('eggs', 'Tomato eggs\\nIngredients\\n4 eggs\\n3 tomatoes, cut into wedges\\n1/2 tsp salt\\nInstructions\\n1. Scramble the eggs and set them aside.\\n2. Cook the tomatoes until soft, then stir the eggs back in.');
  const today = window.Plan.localDay(), week = window.Plan.weekOf(today), plan = (id, day, f) => put(window.Plan.addMeal(id, { week, day }, { now: now + state.meals.length, by: 'demo', ...f }));
  plan('m1', today, { recipe: state.recipes[0] }); plan('m2', null, { recipe: state.recipes[2] }); plan('m3', window.Plan.addDays(week, 6), { title: 'Leftovers' });
  return { configured: true, onUser: cb => cb({ id: 'demo', email: 'the demo, with nothing saved' }), signIn: async () => {}, resetPassword: async () => {}, signOut: async () => true,
    watch: cb => { tell = cb; setTimeout(emit); return () => {}; }, write: async ops => { put(ops); emit(); } };
})();`;
const safe = s => s.replace(/<\/script/gi, '<\\/script');
let html = read('index.html')
  .replace('<title>Meal Planner</title>', '<title>Meal planner demo v0.4.0</title>\n<meta name="claude:search" content="A try-it demo of a shared grocery list and recipe book app with sample items. It opens to a list of stores; tap a store to see its items, tap an item to highlight it as bought, and swipe right to go back. A light, ruled-paper style. Also a shopping list or grocery checklist.">')
  .replace(/<link rel="(manifest|apple-touch-icon|icon)".*\n/g, '').replace(/<meta name="(robots|referrer|apple[^"]*|mobile[^"]*)".*\n/g, '').replace(',viewport-fit=cover', '')
  .replace(/<link rel="preload".*\n/, '').replace('<link rel="stylesheet" href="app.css">', () => `<style>${read('app.css').replace(/url\((fonts\/[^)]+)\)/g, (_, f) => `url(data:font/woff2;base64,${fs.readFileSync(path.join(__dirname, '..', f)).toString('base64')})`)}\n:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}#export,#signout{display:none}.demo{position:fixed;top:0;left:0;right:0;height:34px;line-height:34px;font-size:15px;text-align:center;color:var(--dim);background:light-dark(#efede2,#2b2b27)}#app{top:34px;height:calc(100% - 34px)}</style>`)
  .replace('<body>', '<body>\n<p class="demo">Demo with sample items. Nothing is saved.</p>')
  .replace('<script src="core.js"></script>', () => `<script>${safe(read('core.js'))}</script>`)
  .replace('<script src="vendor/parse-ingredient.js"></script>', () => `<script>${safe(read('vendor/parse-ingredient.js'))}</script>`).replace('<script src="reader.js"></script>', () => `<script>${safe(read('reader.js'))}</script>`).replace('<script src="plan.js"></script>', () => `<script>${safe(read('plan.js'))}</script>`).replace('<script src="import.js"></script>', () => `<script>${safe(read('import.js'))}</script>`)
  .replace('<script type="module" src="app.js"></script>', () => `<script type="module">${safe(data + '{' + read('recipes.js').replace(/^export function setupRecipes/m, 'window.setupRecipes = function') + '}{' + read('week.js').replace(/^export function setupWeek/m, 'window.setupWeek = function') + '}{' + read('importer.js').replace(/^export function setupImport/m, 'window.setupImport = function') + '}' + read('app.js').replace(/^import .*\n/gm, '').replace('setupRecipes(', 'window.setupRecipes(').replace('setupWeek(', 'window.setupWeek(').replace('setupImport(', 'window.setupImport('))}</script>`)
if (/(src|href)="(?!https?:|#)[^"]+"/.test(html)) throw new Error('demo still points at a local file');
fs.writeFileSync(process.argv[2], html);
