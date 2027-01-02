/* Turns pasted recipe text into a recipe: title, servings, ingredient rows and steps. No DOM, no Firebase.
   Amounts and units come from the parse-ingredient library. Names are matched against the household's own
   ingredients and the starter list below. A name it isn't sure about is marked, never guessed silently. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./vendor/parse-ingredient.js'));
  else root.Reader = factory(root.Core, root.ParseIngredient);
})(typeof self !== 'undefined' ? self : this, function (Core, Lib) {
  'use strict';

  /* ---------- units ---------- */
  const UNITS = {
    Weight: ['g', 'kg', 'oz', 'lb'], Volume: ['tsp', 'tbsp', 'cup', 'ml', 'L', 'fl oz', 'pint', 'quart'], Loose: ['pinch', 'dash', 'handful', 'splash', 'drizzle'],
    Pieces: ['clove', 'bunch', 'sprig', 'stalk', 'head', 'ear', 'slice', 'piece', 'stick', 'knob', 'can', 'jar', 'bottle', 'bag', 'box', 'block', 'pack', 'dozen', 'batch']
  };
  const FROM_LIBRARY = { gram: 'g', kilogram: 'kg', ounce: 'oz', pound: 'lb', teaspoon: 'tsp', tablespoon: 'tbsp', milliliter: 'ml', liter: 'L', 'fluid ounce': 'fl oz', package: 'pack', container: 'pack', carton: 'box', drop: 'dash' };
  const ALL_UNITS = Object.values(UNITS).flat(), NEVER_PLURAL = new Set([...UNITS.Weight, 'tsp', 'tbsp', 'ml', 'L', 'fl oz', 'dozen']);
  const pluralUnit = u => /(ch|sh|x)$/.test(u) ? u + 'es' : u + 's';
  const EXTRA = Object.fromEntries(['handful', 'splash', 'drizzle', 'stalk', 'slice', 'knob', 'jar', 'bottle', 'block', 'batch'].map(u => [u, { short: u, plural: pluralUnit(u), alternates: u === 'handful' ? ['handsful'] : u === 'can' ? ['tin', 'tins'] : u === 'splash' ? ['glug', 'glugs'] : u === 'stalk' ? ['rib', 'ribs'] : u === 'batch' ? ['recipe', 'recipes'] : [] }]));
  const OPTIONS = { normalizeUOM: true, additionalUOMs: EXTRA, ignoreUOMs: ['large', 'medium', 'small', 'lg', 'md', 'sm', 'C', 'F'], leadingQuantityPrefixes: ['scant', 'generous', 'heaping', 'heaped', 'about', 'approximately', 'approx.', 'approx', 'around', 'roughly'].flatMap(w => [w, Core.capital(w)]) };
  /** Every way to write a unit, longest first, for finding one in the middle of a line. */
  const UNIT_WORDS = [...new Set([...Object.entries(Lib.unitsOfMeasure).filter(([id]) => FROM_LIBRARY[id] || ALL_UNITS.includes(id)).flatMap(([id, u]) => [id, u.plural, u.short, ...u.alternates]), ...Object.entries(EXTRA).flatMap(([id, u]) => [id, u.plural, ...u.alternates])])].filter(w => w.length > 1).sort((a, b) => b.length - a.length).map(w => w.replace(/[.]/g, '\\.')).join('|');

  const FRACTIONS = [[1 / 8, '1/8'], [1 / 4, '1/4'], [1 / 3, '1/3'], [3 / 8, '3/8'], [1 / 2, '1/2'], [5 / 8, '5/8'], [2 / 3, '2/3'], [3 / 4, '3/4'], [7 / 8, '7/8']];
  /** 1.5 -> "1 1/2", because that is how people read and type amounts. */
  function writeNumber(n) {
    const whole = Math.floor(n + 0.005), rest = n - whole;
    if (rest < 0.005) return String(whole);
    const f = FRACTIONS.find(([v]) => Math.abs(v - rest) < 0.006);
    return f ? (whole ? whole + ' ' : '') + f[1] : String(Math.round(n * 100) / 100);
  }
  /** "2", "1 1/2", "½" and "2 to 3" -> number, using the higher end of a range. null if it isn't a number. */
  function readNumber(text) {
    const r = Lib.parseIngredient(String(text || '').trim() + ' x', { round: false })[0];
    return r && r.quantity != null ? (r.quantity2 == null ? r.quantity : r.quantity2) : null;
  }
  const amountText = i => [i.amount, i.unit && !NEVER_PLURAL.has(i.unit) && readNumber(i.amount) > 1 ? pluralUnit(i.unit) : i.unit].filter(Boolean).join(' ');

  /* ---------- names ---------- */
  // Starter list. "=" gives other names for the same thing to buy.
  const STARTER = `Onions=yellow onion|brown onion|white onion|cooking onion;Red onions;Green onions=scallion|spring onion;Shallots;Garlic;Ginger=ginger root|gingerroot;Galangal;Lemongrass;Leeks;Chives
Potatoes;Sweet potatoes;Carrots;Celery;Fennel;Beets=beetroot;Turnips;Parsnips;Radishes;Daikon;Tomatoes;Cherry tomatoes=grape tomato;Roma tomatoes=plum tomato|roma plum tomato;Cucumbers;Zucchini=courgette;Eggplant=aubergine;Squash;Butternut squash;Pumpkin;Bell peppers;Red peppers=red bell pepper|red pepper;Green peppers=green bell pepper;Jalapenos=jalapeno pepper;Serrano peppers=serrano|serrano chile;Bird's eye chiles=thai chile|thai chili|bird's eye chili|bird chile;Chiles=chili|chilli|chile pepper|chili pepper;Mushrooms=button mushroom|cremini mushroom|cremini;Shiitake=shiitake mushroom;Oyster mushrooms;Enoki
Lettuce;Romaine=romaine lettuce;Spinach=baby spinach;Kale;Arugula=rocket;Swiss chard=chard;Cabbage=green cabbage|white cabbage;Red cabbage;Napa cabbage=chinese cabbage;Bok choy=bok choi|pak choi|pak choy|shanghai bok choy;Gai lan=chinese broccoli;Broccoli;Cauliflower;Brussels sprouts;Asparagus;Green beans;Bean sprouts;Peas;Snow peas;Snap peas;Corn;Avocados;Okra;Artichokes
Lemons;Limes;Lemon juice;Lime juice;Orange juice;Oranges;Apples;Bananas;Pears;Peaches;Plums;Mangoes;Papaya;Green papaya;Pineapple;Strawberries;Blueberries;Raspberries;Cranberries;Cherries;Grapes;Raisins;Dates;Kiwis;Melon;Watermelon;Pomegranate
Cilantro=coriander leaf|fresh coriander|cilantro leaf;Parsley;Flat-leaf parsley=italian parsley;Basil;Thai basil;Mint;Dill;Thyme;Rosemary;Sage;Tarragon;Oregano;Bay leaves;Makrut lime leaves=kaffir lime leaf|lime leaf;Curry leaves
Chicken=whole chicken;Chicken thighs;Chicken breasts;Chicken wings;Ground chicken;Beef;Ground beef=minced beef|hamburger;Steak;Sirloin;Flank steak;Short ribs;Stewing beef;Pork;Ground pork=minced pork;Pork loin;Pork shoulder;Pork butt;Pork belly;Pork chops;Pork tenderloin;Pork rinds;Bacon;Pancetta;Ham;Sausages;Chorizo;Prosciutto;Lamb;Ground lamb;Lamb shoulder;Turkey;Ground turkey;Duck
Salmon;Smoked salmon;Tuna;Cod;Halibut;White fish;Shrimp=prawn;Dried shrimp;Scallops;Mussels;Clams;Crab;Squid;Anchovies
Milk=whole milk;Buttermilk;Heavy cream=whipping cream|heavy whipping cream|double cream;Cream;Sour cream;Yogurt=plain yogurt;Greek yogurt;Butter=unsalted butter|salted butter;Ghee;Cream cheese;Cheddar=cheddar cheese;Mozzarella=mozzarella cheese;Parmesan=parmesan cheese|parmigiano reggiano|parmigiano-reggiano;Feta=feta cheese;Ricotta;Goat cheese;Paneer;Cheese;Eggs=egg;Egg whites;Egg yolks;Tofu;Firm tofu=extra firm tofu;Silken tofu=soft tofu
Bread;Sourdough bread;Baguette;Buns;Pita bread=pita;Naan;Tortillas;Corn tortillas;Flour tortillas;Panko=panko breadcrumb|panko-style breadcrumb|panko bread crumb;Breadcrumbs=bread crumb
Rice=white rice|long-grain rice|cooked rice;Jasmine rice;Basmati rice;Brown rice;Sushi rice=short-grain rice;Sticky rice=glutinous rice;Arborio rice;Pasta;Spaghetti;Penne;Macaroni;Lasagna noodles;Egg noodles;Rice noodles=wide rice noodle;Dried rice noodles=wide dried rice noodle;Ramen noodles=ramen;Udon noodles=udon;Soba noodles=soba;Glass noodles=vermicelli;Couscous;Quinoa;Polenta;Oats=rolled oat
Flour=all-purpose flour|all purpose flour|ap flour|plain flour;Bread flour;Whole wheat flour;Rice flour;Cornstarch=corn starch|cornflour;Potato starch;Baking powder;Baking soda;Yeast=instant yeast|active dry yeast;Cornmeal;Sugar=granulated sugar|white sugar;Brown sugar;Coconut sugar;Palm sugar;Icing sugar=powdered sugar|confectioners sugar;Honey;Maple syrup;Molasses;Vanilla extract=vanilla;Cocoa powder;Chocolate;Chocolate chips;Gelatin
Salt=sea salt|table salt|fine salt;Kosher salt;Flaky salt=maldon;Black pepper=ground black pepper|pepper|cracked black pepper;White pepper=ground white pepper;Peppercorns;Sichuan peppercorns=szechuan peppercorn;MSG;Cinnamon;Cinnamon sticks;Nutmeg;Cloves;Cardamom;Star anise;Allspice;Cumin;Cumin seeds;Coriander seeds;Ground coriander;Ground ginger;Turmeric;Paprika;Smoked paprika;Cayenne=cayenne pepper;Chili powder;Chili flakes=red pepper flake|red chili flake|chile flake|crushed red pepper|crushed red pepper flake;Garlic powder;Onion powder;Curry powder;Garam masala;Five-spice powder=five spice|chinese five spice;Dried oregano;Dried thyme;Dried basil;Saffron;Fennel seeds;Mustard seeds;Sumac;Za'atar
Olive oil=extra virgin olive oil|extra-virgin olive oil;Vegetable oil=neutral oil|cooking oil;Canola oil;Peanut oil;Sesame oil=toasted sesame oil;Coconut oil;Avocado oil;Chili oil;Chili crisp;Vinegar=white vinegar;Rice vinegar=rice wine vinegar;Cider vinegar=apple cider vinegar;Red wine vinegar;White wine vinegar;Balsamic vinegar;Black vinegar=chinkiang vinegar
Soy sauce=light soy sauce;Dark soy sauce;Tamari;Fish sauce=thai fish sauce;Oyster sauce;Hoisin sauce=hoisin;Sriracha;Hot sauce;Worcestershire sauce;Gochujang;Gochugaru;Miso=white miso;Doubanjiang;Fermented soybean paste=soybean paste;Black bean sauce;Fermented black beans=dried fermented black bean|douchi;Sweet chili sauce;Tomato paste;Tomato sauce;Ketchup;Mustard;Dijon mustard=dijon;Mayonnaise=mayo;Tahini;Peanut butter;Curry paste;Red curry paste;Green curry paste;Mirin;Sake;Shaoxing wine=chinese cooking wine;Dry sherry=sherry;White wine;Red wine;Beer;Kombu;Nori;Tamarind paste=tamarind;Shrimp paste;Capers;Olives;Pickles;Kimchi
Chicken stock=chicken broth;Beef stock=beef broth;Vegetable stock=vegetable broth;Pork stock=pork broth;Coconut milk;Canned tomatoes=whole tomato|whole peeled tomato|canned whole tomato;Diced tomatoes;Crushed tomatoes;Black beans;Kidney beans;White beans=cannellini bean;Chickpeas=garbanzo bean;Lentils;Red lentils;Beef jerky;Water
Peanuts;Almonds;Cashews;Walnuts;Pecans;Pistachios;Pine nuts;Sesame seeds;Sunflower seeds;Pumpkin seeds;Coconut=shredded coconut;Frozen peas;Frozen corn;Puff pastry`;
  const SPICES = 'Cinnamon;Nutmeg;Cloves;Cardamom;Allspice;Cumin;Turmeric;Paprika;Cayenne;Sumac;Star anise'.split(';');
  const starter = new Map();
  for (const entry of STARTER.split(/[;\n]/)) { const [name, others] = entry.split('='); for (const n of [name, ...(others ? others.split('|') : [])]) starter.set(Core.keyOf(n), name); }
  for (const s of SPICES) starter.set(Core.keyOf('ground ' + s), s);

  const known = (table, text) => table.get(Core.keyOf(text));
  /** Household names win over the starter list. aliases hold the wordings the user has corrected before. */
  function nameTable(ingredients = []) {
    const t = new Map(starter);
    for (const g of ingredients) t.set(g.id, g.name);
    for (const g of ingredients) for (const a of g.aliases || []) t.set(a, g.name);
    return t;
  }

  // Words about size, freshness or cutting. They describe the thing without changing what to buy.
  const LOOSE = new Set('a an the of some few about fresh freshly large medium small big generous scant good quality best ripe raw plump lean mild boneless skinless bone-in skin-on homemade store-bought low-sodium sodium-free unsalted organic free-range finely roughly thinly thickly coarsely lightly loosely tightly packed chopped minced sliced diced grated shredded crushed peeled seeded stemmed trimmed torn cubed halved quartered melted softened beaten boiled cooked cut divided cold warm hot optional extra plus tender leaf leaves stem stems and or wide style tender zest juice grinding grindings chunk chunks wedge wedges kernel kernels piece pieces round rounds'.split(' '));
  const isLoose = word => LOOSE.has(word.toLowerCase().replace(/[^a-z-]/g, ''));
  const COUNTED = /^(.+?)\s+(cloves?|stalks?|sprigs?|heads?|slices?|sticks?|ribs?)$/i;

  /** Finds what to buy in a wording. sure is false when the name isn't one we know. heard is the key a correction is remembered under. */
  function findName(text, table) {
    const plain = text.replace(/\([^)]*\)?/g, ' ').replace(/\b(?:small|medium|large)\s+(?:or|to)\s+(?=(?:small|medium|large)\b)/gi, '').replace(/\s+/g, ' ').trim();
    const parts = plain.split(/\s*,\s*|\s+or\s+/i).map(p => p.trim()).filter(p => p && !p.split(' ').every(isLoose)), first = parts[0] || plain;
    const tries = [plain];
    // "peanut or canola oil" and "chicken, beef, or pork broth": the first choice takes the shared last word.
    if (/\sor\s/i.test(plain)) for (const p of parts.slice(1)) tries.push(trim(first) + ' ' + p.split(' ').pop());
    // "ground lamb from the shoulder", "butter at room temperature"
    const main = first.split(/\s+(?:from|for|at|with|such as|in)\s+/i)[0];
    tries.push(first, trim(first), trim(main));
    for (const t of tries) { const hit = known(table, t); if (hit) return { name: known(table, hit) || hit, sure: true, heard: Core.keyOf(plain) }; }
    const name = Core.capital(trim(first) || plain); return { name, sure: false, heard: Core.keyOf(name) };
  }
  /** Takes describing words off both ends, never out of the middle. */
  function trim(text) {
    const w = text.split(' ');
    while (w.length > 1 && isLoose(w[0])) w.shift();
    while (w.length > 1 && isLoose(w[w.length - 1])) w.pop();
    return w.join(' ');
  }

  /* ---------- one ingredient ---------- */
  const PAGE = /\s*(?:\((?:see )?(?:page|pages|p\.)\s*\d[^)]*\)|(?:→|->)\s*(?:pages?\s*)?\d+(?:\s*[-–]\s*\d+)?\.?)/gi;
  function readIngredient(line, table = nameTable()) {
    const said = line.replace(/^[-*•▢□☐◻✓]+\s*/u, '').replace(/\s+/g, ' ').trim();
    let s = said.replace(PAGE, ''), sure = true;
    if (/^\/\s?\d/.test(s)) { s = '1' + s; sure = false; }                       // a photo often loses the 1 of 1/2
    if (/^\/\s?[a-z]/i.test(s)) { s = s.replace(/^\/\s?/, ''); sure = false; }   // or a whole fraction
    // Other misreadings: "Iteaspoon" or "l tablespoon" for 1, and a stray slash after a fraction.
    s = s.replace(new RegExp(`^[Il|!]\\s?(?=(?:${UNIT_WORDS})\\b)`), () => { sure = false; return '1 '; }).replace(/^([½¼¾⅓⅔⅛]|\d\/\d)\/+\s?(?=[a-z])/i, (_, f) => { sure = false; return f + ' '; });
    s = s.replace(/^(\d+)\s*(?:\([^)]*\)|\d+(?:\.\d+)?[- ]?(?:oz|ounce|g|ml)\.?)\s+(cans?|tins?|jars?|packages?|packs?|bags?|boxe?s?|bottles?)\b/i, '$1 $2').replace(/^(\d+ )tins?\b/i, '$1can');
    s = s.replace(/^(?:an?\s+)?(?:(?:large|small|big|good|generous|heaping)\s+)?(?=(?:handful|pinch|splash|drizzle|dash|bunch|knob)\b)/i, '1 ');
    if (new RegExp(`^(?:an?\\s+)(?=(?:${UNIT_WORDS})\\b)`, 'i').test(s)) s = s.replace(/^an?\s+/i, '1 ');
    if (!sure && new RegExp(`^(?:${UNIT_WORDS})\\b`, 'i').test(s)) s = '1 ' + s;
    const r = Lib.parseIngredient(s, OPTIONS)[0] || { description: s };
    let unit = r.unitOfMeasureID || '', rest = r.quantity == null ? s : r.description;
    unit = FROM_LIBRARY[unit] || unit; if (unit && !ALL_UNITS.includes(unit)) { rest = `${r.unitOfMeasure} ${rest}`; unit = ''; }
    let amount = r.quantity == null ? '' : writeNumber(r.quantity) + (r.quantity2 == null ? '' : ' to ' + writeNumber(r.quantity2));
    if (!sure && /^\/\s?[a-z]/i.test(said)) amount = '';
    rest = rest.replace(/\s+to taste\b.*$/i, '').replace(/^\([^)]*\)\s*/, '').trim() || rest;
    if (!unit) { const c = COUNTED.exec(trim(rest.replace(/\([^)]*\)/g, '').split(',')[0].trim())); if (c && known(table, trim(c[1])) && !known(table, c[0])) { unit = c[2].toLowerCase().replace(/s$/, '').replace('rib', 'stalk'); rest = rest.replace(c[2], '').replace(/\s+,/, ','); } }
    const n = findName(rest, table), item = { amount, unit, name: n.name, said, sure: sure && n.sure, heard: n.heard };
    return item;
  }

  /* ---------- a whole recipe ---------- */
  const START = /^(?:ingredients?|what you(?:'|’)?(?:ll)? need|you(?:'|’)ll need)\b.{0,14}$/i, STEPS = /^(?:directions?|method|instructions?|steps|preparation|procedure|how to make(?: it)?)\s*:?$/i;
  const ASIDE = /^(?:notes?|tips?|nutrition(?:al)?(?: facts| information)?|why it works|(?:special )?equipment|storage|make[- ]ahead(?: and storage)?|more .*recipes)\s*:?$/i;
  const JUNK = /^(?:\d+|cook mode.*|prevent your screen.*|us customary.*|metric|[\s\dx½]+x|(?:jump to|print|save|pin|rate|share)\b.{0,24}|recipe continues|yield:?|(?:active|total|prep|cook|cooking|preparation|rest(?:ing)?|chill(?:ing)?)(?: time)?\s*:?\s*(?:\d.*)?|[\d.]+\s*(?:minutes|mins?|hours?|hrs?)|serve with\b.*)$/i;
  const SERVES = /\b(?:serves|servings?|yields?|feeds)\b\s*:?\s*(?:about\s*)?(\d+)(?:\s*(?:-|–|to)\s*(\d+))?|^(\d+)\s+servings?\b/i;
  const QUANTITY = new RegExp(`^(?:(?:scant|generous|heaping|about|a|an|large|small|big|good)\\s+)*(?:[\\d½¼¾⅓⅔⅛⅜⅝⅞]|\\/\\s?\\d|(?:handful|pinch|splash|drizzle|dash|knob|bunch|juice|zest|grinding)\\b)`, 'i');
  const NUMBERED = /^(?:step\s*)?\d+\s*[.):]\s+(?=\S)/i;
  const caps = s => /[A-Z]{3}/.test(s) && s === s.toUpperCase();
  const isGroup = s => s.length < 60 && !QUANTITY.test(s) && (/^for (?:the |your )?[^.]*:$/i.test(s) || /[^.]:$/.test(s) || caps(s));
  const open = s => (s.match(/\(/g) || []).length > (s.match(/\)/g) || []).length;

  /** Puts ingredients back on one line where a photo or a narrow column broke them. */
  function repair(lines, table) {
    const out = [];
    for (const b of lines) {
      const a = out[out.length - 1];
      if (a !== undefined && joins(a, b, table)) out[out.length - 1] = a + ' ' + b; else out.push(b);
    }
    return out.flatMap(splitLine);
  }
  function joins(a, b, table) {
    if (isGroup(a) || isGroup(b)) return false;
    if (/^(?:→|\()/.test(b) || /^or\s/.test(b) || open(a)) return true;
    if (/(?:^|\s)(?:or|and|of|a|an|the|into|to|with|for|in|by)$|[,–-]$/i.test(a)) return !new RegExp(`^[\\d½¼¾⅓⅔]+(?:\\s\\d\\/\\d)?\\s*(?:${UNIT_WORDS})\\b`, 'i').test(b);
    if (!QUANTITY.test(a) || QUANTITY.test(b)) return false;
    const first = readIngredient(a, table);
    if (!first.name || new RegExp(`^\\(|^(?:${UNIT_WORDS})$`, 'i').test(first.name)) return true;       // an amount with nothing after it
    if (first.sure || known(table, a.replace(/^[\d\s½¼¾⅓⅔\/]+/, ''))) return /^[a-z]/.test(b) && !findName(b.replace(/\s+to taste.*/i, ''), table).sure && !/\bto taste\b/i.test(b);
    if (/^[a-z]/.test(b)) return readIngredient(a + ' ' + b, table).sure || !findName(b.replace(/\s+to taste.*/i, ''), table).sure;
    return (/\s[A-Z][a-z]+$/.test(a) && /^[A-Z]/.test(b));
  }
  /** Splits a line that holds two ingredients, which happens when columns or line ends are lost. */
  function splitLine(line) {
    const plain = line.replace(/\([^)]*\)/g, m => '_'.repeat(m.length));
    const cuts = [];
    const lost = new RegExp(`\\s(?=\\/\\s?(?:${UNIT_WORDS})\\s)`, 'i').exec(plain); if (lost) cuts.push(lost.index);
    const taste = /\bto taste(?=\s+[a-z])/i.exec(plain); if (taste) cuts.push(taste.index + 8);
    const second = new RegExp(`([a-z,)_]+)\\s+(?=(?:\\d+\\s+)?[\\d½¼¾⅓⅔][\\d\\/½¼¾⅓⅔]*\\s*(?:${UNIT_WORDS})\\s+[a-z])`, 'gi');
    for (let m; (m = second.exec(plain));) if (m.index > 0 && !/^(?:or|to|about|into|in|of|by|plus|and|with|from|scant|generous|heaping|approximately|around|roughly|substitute|x|each|per|extra)$|[,_]$/i.test(m[1])) cuts.push(m.index + m[1].length);
    const at = [0, ...[...new Set(cuts)].sort((x, y) => x - y), line.length];
    return at.slice(1).map((end, i) => line.slice(at[i], end).trim()).filter(Boolean);
  }

  /** text -> {title, serves, ingredients, steps, left}. Every line of the text ends up in exactly one of them. */
  function readRecipe(text, ingredients = []) {
    const table = nameTable(ingredients), out = { title: '', serves: null, ingredients: [], steps: [], left: [] };
    const lines = String(text || '').split(/\r\n|[\r\n\u2028]/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const at = re => lines.findIndex(l => re.test(l));
    const start = at(START), steps = lines.findIndex((l, i) => i > start && STEPS.test(l));
    const looks = l => QUANTITY.test(l) && !NUMBERED.test(l) && !JUNK.test(l) && !SERVES.test(l);
    let part = '', group = '', block = [];
    const firstNumbered = lines.findIndex(l => NUMBERED.test(l) && l.length > 25);
    const flush = () => {
      for (const l of repair(block, table)) { if (isGroup(l)) { group = l.replace(/:$/, ''); out.left.push(l); } else out.ingredients.push({ ...readIngredient(l, table), group: caps(group) ? Core.capital(group.toLowerCase()) : group }); }
      block = [];
    };
    lines.forEach((l, i) => {
      if (START.test(l)) { flush(); part = 'in'; group = ''; return out.left.push(l); }
      if (STEPS.test(l)) { flush(); part = 'steps'; return out.left.push(l); }
      if (ASIDE.test(l)) { flush(); part = 'aside'; return out.left.push(l); }
      const s = SERVES.exec(l); if (s && l.length < 60) { if (part !== 'steps') { flush(); if (part === 'aside') part = ''; } out.serves = out.serves || +(s[2] || s[1] || s[3]); return out.left.push(l); }
      if (JUNK.test(l) && !(block.length && open(block[block.length - 1]))) return out.left.push(l);
      if (part === 'steps' || (steps < 0 && part !== 'in' && NUMBERED.test(l) && l.length > 25)) {
        if (steps < 0) { flush(); part = 'steps'; }
        const prev = out.steps[out.steps.length - 1];
        if (prev && /^[a-z]/.test(l) && !/[.!?:]$/.test(prev)) out.steps[out.steps.length - 1] = prev + ' ' + l; else out.steps.push(l.replace(NUMBERED, ''));
        return;
      }
      if (part === 'in') {
        if (steps < 0 && !looks(l) && (l.length > 110 || (NUMBERED.test(l) && l.length > 25))) { flush(); part = 'steps'; out.steps.push(l.replace(NUMBERED, '')); return; }
        return block.push(l);
      }
      if (part === 'aside') return out.left.push(l);
      // No heading yet: an ingredient is a line that starts with an amount, or a short line that follows one.
      const prose = l.length > 70 && !looks(l), going = block.length > 0;
      if (looks(l) || (going && !prose && !(caps(l) && !lines.slice(i + 1, i + 3).some(n => n.length < 60 && !caps(n) && !JUNK.test(n) && !SERVES.test(n) && !START.test(n))))) return block.push(l);
      if (going && prose && firstNumbered < 0 && steps < 0) { flush(); part = 'steps'; out.steps.push(l); return; }
      flush();
      if (!out.title && !prose && !START.test(l)) out.title = l; else out.left.push(l);
    });
    flush();
    // Two-column pages put the title after the ingredients, usually as the longest line in capitals.
    if (out.title && caps(out.title) && out.ingredients.length) { const better = lines.filter(l => caps(l) && !/:$/.test(l) && out.left.includes(l) && l.length < 60 && !START.test(l) && !STEPS.test(l) && !ASIDE.test(l) && !SERVES.test(l) && !JUNK.test(l)).sort((a, b) => b.length - a.length)[0]; if (better && lines.findIndex(l => QUANTITY.test(l)) === 0 && better.length > out.title.length) { out.left.push(out.title); out.title = better; } }
    if (caps(out.title)) out.title = Core.capital(out.title.toLowerCase());
    return out;
  }

  /* ---------- an Instagram description ---------- */
  const START_LINE = /^(ingredients?|what you(?:'|’)?ll need|you(?:'|’)ll need|what you need)\b(?:\s+list\b)?/i, STEPS_LINE = /^(directions?|method|instructions?|steps|preparation|procedure|how to make(?: it)?|how to)(?=\s*(?:[:\-–—(]|$))/i;
  // Buttons and counts that come along when a whole post is copied, and lines that ask for a follow.
  const AROUND = /^(?:view (?:all )?[\d,.]+[km]? comments?|view (?:more on instagram|profile|post)|add a comment.*|liked by .*|[\d,.]+[km]? (?:likes?|views?|comments?|followers?|posts?)|follow(?:ing)?|(?:…|\.\.\.)?\s?more|original audio|instagram|share|send|save|reply|\d+ ?(?:[smhdw]|min|days?|weeks?|hours?)(?: ago)?)$/i;
  const ASKS = /^(?:follow (?:me|us|@|for|my|along)|(?:don(?:'|’)?t forget to )?save (?:this|it|for later)\b.{0,40}$|(?:tag|send (?:this )?to) (?:a|your|someone)\b|comment\s+["“'‘A-Z]|share (?:this|with)|(?:new|full)? ?recipe (?:is )?(?:in|on|linked|at|link)\b.{0,50}$|new recipe\b.{0,10}$|music cred|(?:full recipe |recipe )?link in (?:my )?bio|dm me|(?:full )?recipe (?:below|👇)?$|credit|📸|by @)/iu;
  const MACROS = /^(?:macros?|calories|kcal|protein|carbs?|fats?|fib(?:re|er)|nutrition|per serving|\d+\s*(?:k?cal(?:ories)?|g (?:of )?(?:protein|carbs?|fats?)))\b.*$/i;
  const DOING = /^(?:add|arrange|bake|beat|blend|boil|bring|brown|chop|coat|combine|cook|cover|cut|drain|drizzle|fold|fry|garnish|grill|heat|in an? |knead|layer|let|marinate|melt|mix|place|pour|preheat|put|remove|roast|sauté|saute|sear|season|serve|set|shape|simmer|slice|spread|sprinkle|start|stir|toast|top|toss|transfer|whisk|first|once|while|then|meanwhile|finally|to make|using|with)\b/i;
  const PICTURE = /(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u{1F3FB}-\u{1F3FF}\u200D\uFE0F\u20E3])+/gu;

  /** The first Instagram post link in a text -> {url, id, rest}. id is null for a "share" link, which doesn't say which post it is. */
  function instagramLink(text) {
    const m = /(?:https?:\/\/)?(?:www\.|m\.)?(?:instagram\.com|instagr\.am)\/(?:(share\/)(?:(?:p|reel|reels|tv)\/)?|(?:[\w.]+\/)?(p|reel|reels|tv)\/)([\w-]{5,})[^\s]*/i.exec(String(text || ''));
    if (!m) return null;
    const rest = (text.slice(0, m.index) + text.slice(m.index + m[0].length)).trim();
    if (m[1]) return { url: m[0].replace(/^(?:https?:\/\/)?/i, 'https://').replace(/[?#].*$/, ''), id: null, rest };
    return { url: `https://www.instagram.com/${m[2].toLowerCase().replace('reels', 'reel')}/${m[3]}/`, id: m[3], rest };
  }

  /** "2 eggs, salt, 1 onion, diced" -> three ingredients. A piece that only describes the one before stays with it. */
  function splitList(text, table) {
    const out = [];
    for (const part of text.split(/[,;]\s+(?![^(]*\))/)) {
      const p = part.replace(/^and\s+/i, '').replace(/\.$/, '').trim(); if (!p) continue;
      if (!out.length || QUANTITY.test(p) || (!p.split(' ').every(isLoose) && findName(p, table).sure)) out.push(p); else out[out.length - 1] += ', ' + p;
    }
    return out;
  }

  /** Like readRecipe, for the way people write recipes under a post: emoji, hashtags, one long paragraph, "Soy sauce - 2 tbsp". */
  function readCaption(text, ingredients = []) {
    const table = nameTable(ingredients), left = [], body = []; let title = '';
    const lines = String(text || '').replace(/[\u{1D400}-\u{1D7FF}]/gu, c => c.normalize('NFKC'))      // letters made to look bold
      .replace(/(\d)\uFE0F?\u20E3\s*/gu, '\n$1. ').replace(/🔟\s*/gu, '\n10. ')
      .replace(/[^\S\n]+(?=(?:ingredients|method|instructions|directions|steps)\s*:)/gi, '\n')
      .split(/\r\n|[\r\n\u2028]/).flatMap(l => { const n = (l.match(/[•▪◦‣]/g) || []).length; return n > 1 ? l.split(/[•▪◦‣]/) : (l.match(/\s[-–]\s+(?=\d)/g) || []).length > 1 ? l.split(/\s[-–]\s+(?=\d)/) : [l]; });
    // Copying a whole embedded post brings its header and buttons, which end at the number of likes. The poster's name comes next.
    const end = lines.findLastIndex(l => /^\s*(?:view more on instagram|(?:like\s*)?(?:comment\s*)?share\s*save|[\d,.]+[km]? likes?|liked by .*)\s*$/i.test(l));
    if (end >= 0 && lines.slice(0, end).every(l => l.length < 120)) { left.push(...lines.splice(0, end + 1).map(l => l.trim()).filter(Boolean)); while (lines.length && !lines[0].trim()) lines.shift(); if (/^\s*[\w.]+\s*$/.test(lines[0] || '')) left.push(lines.shift().trim()); }
    const plain = l => l.replace(PICTURE, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–—*•·◦‣~>|_.]+(?=\s|[\p{L}\d½¼¾⅓⅔⅛(]|$)/u, '').trim();
    const headed = lines.some(l => START_LINE.test(plain(l))), stepped = lines.some(l => STEPS_LINE.test(plain(l)));
    let part = headed ? 'before' : '', seen = false;
    for (const raw of lines) {
      let l = plain(raw);
      const tags = /(?:^|\s)((?:[#@][\p{L}\p{N}_.]+[\s,]*)+)$/u.exec(l); if (tags && (tags[1].includes('#') || tags.index === 0)) { left.push(tags[1].trim()); l = l.slice(0, tags.index).trim(); }
      if (!/[\p{L}\p{N}]/u.test(l)) continue;
      if (AROUND.test(l) || ASKS.test(l) || MACROS.test(l) || (!seen && !title && !/\s/.test(l) && /[._\d]/.test(l))) { left.push(l); continue; }
      let h = START_LINE.exec(l);
      if (h && !(l.length > 60 && !/^\s*[:\-–—(]/.test(l.slice(h[0].length)))) {
        part = 'in'; seen = true; body.push('Ingredients');
        const rest = l.slice(h[0].length).replace(/^[\s:\-–—]+/, ''), about = /^\(([^)]*)\)\s*[:\-–—]?\s*/.exec(rest), list = about ? rest.slice(about[0].length) : rest;
        if (about) (SERVES.test(about[1]) ? body : left).push(about[1]);
        if (!list) continue;
        if (SERVES.test(list) && list.length < 30) body.push(list); else if (/^for\b/i.test(list) && list.length < 40) { const n = /^for (\d+)(?: people| servings?)?:?$/i.exec(list); body.push(n ? 'Serves ' + n[1] : list.replace(/:?$/, ':')); if (n) left.push(list); } else body.push(...splitList(list, table));
        continue;
      }
      h = STEPS_LINE.exec(l);
      if (h) {
        if (part === 'before') { left.push(l); continue; }
        part = 'steps'; body.push('Instructions'); const rest = l.slice(h[0].length).replace(/^[\s:\-–—]+/, '');
        if (rest) body.push(...rest.split(/\s+(?=\d{1,2}[.)]\s+\p{L})/u)); continue;
      }
      if (part === 'before' || (!seen && !title && !QUANTITY.test(l))) {
        const s = SERVES.exec(l); if (s && l.length < 60) { body.push(l); continue; }
        if (title) { (part === 'before' ? left : body).push(l); continue; }
        // The name is usually what comes before the first emoji or the end of the first sentence.
        const cut = raw.split(PICTURE).map(plain).filter(p => /\p{L}/u.test(p)), first = cut[0] && l.startsWith(cut[0]) ? cut[0] : l, end = /^(.{3,70}?)(?:[.!?|:]+(?=\s|$)|\s[-–—]\s)/.exec(first);
        const name = (end ? end[1] : first).trim(); if (name.length > 70) { left.push(l); continue; }
        title = name; const rest = l.slice(name.length).replace(/^[\s.!?|:\-–—]+/, ''); if (rest) left.push(rest); continue;
      }
      if (part === 'in' || !part) {
        const aside = /^\(([\p{L} ]{3,30})\)$/u.exec(l); if (aside && seen) { body.push(aside[1] + ':'); continue; }   // "(for the breading)" on its own line is a group
        // "Soy sauce - 2 tbsp"
        const back = /^(\p{L}[\p{L} '’\-]{1,40}?)\s*(?:\s[-–—]|[:–—]|\.{2,})\s*([\d½¼¾⅓⅔⅛][^.]{0,24})$/u.exec(l);
        if (back && !SERVES.test(l) && !/\b(?:min|mins|minutes?|hours?|hrs?|k?cal)\b|°/i.test(l)) l = `${back[2]} ${back[1]}`;
        else if (!stepped && body.length && !QUANTITY.test(l) && l.split(' ').length > 2 && !/:$/.test(l) && DOING.test(l) && (seen || body.some(b => QUANTITY.test(b)))) { part = 'steps'; body.push('Instructions'); }
      }
      if (part !== 'steps') {
        l = l.replace(/^(\d+(?:\.\d+)?\s?(?:g|kg|ml|oz|lbs?))\s?\/\s?(\d+(?:\.\d+)?\s?(?:g|kg|ml|oz|lbs?|cups?))\b/i, '$1 ($2)');   // "200g/7oz"
        const both = /^((?:\S+ )?salt)\s*(?:&|and|\+)\s*((?:\S+ ){0,2}pepper)\b(.*)$/i.exec(l); if (both) { body.push(both[1]); l = both[2] + both[3]; }
      }
      body.push(l);
    }
    const r = readRecipe(body.join('\n'), ingredients);
    const added = l => l === 'Ingredients' || l === 'Instructions';
    return { ...r, title: caps(title) ? Core.capital(title.toLowerCase()) : title || r.title, left: [...left, ...(title && r.title ? [r.title] : []), ...r.left.filter(l => !added(l))] };
  }

  return { UNITS, ALL_UNITS, STARTER_NAMES: [...new Set(starter.values())].sort(), readRecipe, readCaption, instagramLink, readIngredient, findName, nameTable, inStarter: name => starter.has(Core.keyOf(name)), readNumber, writeNumber, amountText, pluralUnit };
});
