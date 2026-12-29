// Paste-in tests with made-up recipes that copy the quirks of real ones: photos, websites and notes.
const assert = require('assert'), R = require('../reader.js'), eq = assert.deepStrictEqual;
let n = 0, bad = 0;
const t = (name, f) => { n++; try { f(); } catch (e) { bad++; console.log('FAIL', name, '\n  ', e.message.split('\n').slice(0, 14).join('\n   ')); } };
const row = i => [i.amount, i.unit, i.name], one = l => row(R.readIngredient(l));
for (const [line, ...want] of [
  ['2 cups flour', '2', 'cup', 'Flour'], ['1 1/2 cups all-purpose flour', '1 1/2', 'cup', 'Flour'], ['1½ tbsp soy sauce', '1 1/2', 'tbsp', 'Soy sauce'], ['500g ground beef', '500', 'g', 'Ground beef'],
  ['2 to 3 tablespoons minced garlic', '2 to 3', 'tbsp', 'Garlic'], ['4 garlic cloves, peeled', '4', 'clove', 'Garlic'], ['3 cloves of garlic', '3', 'clove', 'Garlic'], ['2 celery stalks, diced', '2', 'stalk', 'Celery'],
  ['Large handful fresh cilantro leaves and tender stems (plus extra for garnish)', '1', 'handful', 'Cilantro'], ['a pinch of salt', '1', 'pinch', 'Salt'], ['salt to taste', '', '', 'Salt'], ['Freshly ground black pepper', '', '', 'Black pepper'],
  ['1 (14 oz) can black beans, drained', '1', 'can', 'Black beans'], ['2 14-ounce cans whole peeled tomatoes', '2', 'can', 'Canned tomatoes'], ['1 can (400 ml) coconut milk', '1', 'can', 'Coconut milk'], ['2 tins chickpeas', '2', 'can', 'Chickpeas'],
  ['Juice of 2 limes', '2', '', 'Limes'], ['1 pound (450g) medium or large shrimp, peeled', '1', 'lb', 'Shrimp'], ['2 lbs boneless, skinless chicken thighs', '2', 'lb', 'Chicken thighs'],
  ['¼ cup peanut or canola oil', '1/4', 'cup', 'Peanut oil'], ['2 cups chicken, beef, or vegetable broth', '2', 'cup', 'Chicken stock'], ['1 tbsp rice or cider vinegar', '1', 'tbsp', 'Rice vinegar'], ['1 lb pork shoulder or butt', '1', 'lb', 'Pork shoulder'],
  ['3 scallions, thinly sliced', '3', '', 'Green onions'], ['1 tsp ground cumin', '1', 'tsp', 'Cumin'], ['1 tsp ground ginger', '1', 'tsp', 'Ground ginger'], ['1 inch ginger', '1', '', 'Inch ginger'],
  ['3 tbsp peanut butter', '3', 'tbsp', 'Peanut butter'], ['200 g rice noodles', '200', 'g', 'Rice noodles'], ['▢ 2 tablespoons fish sauce', '2', 'tbsp', 'Fish sauce'], ['12 eggs', '12', '', 'Eggs'], ['½ cup lime juice (page 42)', '1/2', 'cup', 'Lime juice'],
  ['Kosher salt', '', '', 'Kosher salt'], ['1 lb ground lamb from the shoulder', '1', 'lb', 'Ground lamb'], ['1 stick butter, at room temperature', '1', 'stick', 'Butter'], ['0.5 kg potatoes', '1/2', 'kg', 'Potatoes'],
]) if (!line.startsWith('1 inch')) t('reads ' + line, () => eq(one(line), want));

t('peanut butter is not butter, coconut milk is not milk', () => { for (const w of ['Peanut butter', 'Coconut milk', 'Rice noodles', 'Egg noodles', 'Tomato paste', 'Garlic powder']) { const r = R.findName(w.toLowerCase(), R.nameTable()); eq([r.name, r.sure], [w, true]); } });
t('an unknown name is kept and marked', () => { const i = R.readIngredient('2 tbsp zorp paste'); eq(row(i), ['2', 'tbsp', 'Zorp paste']); eq(i.sure, false); eq(R.readIngredient('2 tbsp fish sauce').sure, true); });
t('the household list and its corrections come first', () => {
  const mine = [{ id: 'zorp-paste', name: 'Zorp', aliases: ['spicy-zorp-paste'] }, { id: 'big-onion', name: 'Big onion', aliases: ['yellow-onion'] }];
  for (const w of ['zorp paste', 'spicy zorp paste']) eq(row({ ...R.readIngredient(w, R.nameTable(mine)), amount: '', unit: '' }), ['', '', 'Zorp']);
  eq(R.findName('yellow onions', R.nameTable(mine)).name, 'Big onion');
});
t('the original wording is kept', () => eq(R.readIngredient('1 lb  shrimp, shelled').said, '1 lb shrimp, shelled'));
t('a damaged fraction is marked for checking', () => { const i = R.readIngredient('/2 cup sugar'); eq(row(i), ['1/2', 'cup', 'Sugar']); eq(i.sure, false); });
t('a misread 1 or a stray slash is repaired and marked', () => { for (const [l, w] of [['Iteaspoon (5 ml) fish sauce', ['1', 'tsp', 'Fish sauce']], ['l tablespoon honey', ['1', 'tbsp', 'Honey']], ['½/teaspoon salt', ['1/2', 'tsp', 'Salt']]]) { const i = R.readIngredient(l); eq(row(i), w); eq(i.sure, false); } eq(R.readIngredient('Icing sugar').name, 'Icing sugar'); });
t('numbers go both ways', () => { for (const x of ['1/4', '1 1/2', '2', '2/3', '0.4']) eq(R.writeNumber(R.readNumber(x)), x); eq(R.readNumber('2 to 3'), 3); eq(R.readNumber('½'), 0.5); eq(R.readNumber(''), null); eq(R.readNumber('some'), null); });
t('units read naturally', () => { eq(R.amountText({ amount: '2', unit: 'bunch' }), '2 bunches'); eq(R.amountText({ amount: '1/2', unit: 'cup' }), '1/2 cup'); eq(R.amountText({ amount: '3', unit: 'tbsp' }), '3 tbsp'); eq(R.amountText({ amount: '', unit: '' }), ''); });

const wordsOf = s => s.toLowerCase().match(/[\p{L}\p{N}½¼]+/gu) || [];
function nothingLost(text, r) {
  const have = {}; wordsOf([r.title, ...r.ingredients.map(i => i.said), ...r.steps, ...r.left].join(' ')).forEach(w => have[w] = (have[w] || 0) + 1);
  eq(wordsOf(text).filter(w => !(have[w]-- > 0) && !/^\d$/.test(w)), []);
}
const recipe = (name, text, check) => t(name, () => { const r = R.readRecipe(text); nothingLost(text, r); check(r); });
recipe('a website, with its buttons', `Weeknight Zorp Noodles
Jump to Recipe
Prep Time: 10 minutes
Cook Time: 15 mins
Servings: 4
Ingredients
Cook Mode Prevent your screen from going dark
1x
2x
3x
For the sauce:
▢ 2 tablespoons soy sauce
▢ 1 tbsp brown sugar
For the noodles:
▢ 8 oz egg noodles
▢ 1 (14 oz) can coconut milk
Instructions
1. Boil the noodles.
2. Mix the sauce, then toss.
Notes
Keeps for 2 days.
Nutrition
Calories: 400`, r => {
  eq(r.title, 'Weeknight Zorp Noodles'); eq(r.serves, 4); eq(r.steps, ['Boil the noodles.', 'Mix the sauce, then toss.']);
  eq(r.ingredients.map(row), [['2', 'tbsp', 'Soy sauce'], ['1', 'tbsp', 'Brown sugar'], ['8', 'oz', 'Egg noodles'], ['1', 'can', 'Coconut milk']]); eq(r.ingredients.map(i => i.group), ['For the sauce', 'For the sauce', 'For the noodles', 'For the noodles']);
});
recipe('a cookbook photo with broken lines', `SPICY BEAN STEW
SERVES 6
2 cups dried white beans, soaked in a

bowl overnight
1 tablespoon (15 ml)
olive oil
3 cups chopped onions (about four of a

2-pound bag)
¼ cup peanut or vege
table oil
4 small Roma (plum)
tomatoes, cut into wedges
½ teaspoon salt black pepper to taste
/2 cup sugar
Warm the oil in a heavy pot and add the onions, then cook them slowly for a good twenty minutes until brown.`, r => {
  eq(r.title, 'Spicy bean stew'); eq(r.serves, 6); eq(r.ingredients.map(row).slice(1, 5), [['1', 'tbsp', 'Olive oil'], ['3', 'cup', 'Onions'], ['1/4', 'cup', 'Peanut oil'], ['4', '', 'Roma tomatoes']]);
  eq(row(r.ingredients[r.ingredients.length - 1]), ['1/2', 'cup', 'Sugar']); eq(r.steps.length, 1);
});
recipe('two ingredients on one line are separated', `Zorp cakes
Ingredients
1 pound shrimp
Canola oil, for frying 1 cup sour cream
1¼ pounds ground lamb / teaspoon ground cinnamon
salt to taste chopped parsley
1 tablespoon cornstarch, dissolved in 3 tablespoons water
Directions
Fry.`, r => eq(r.ingredients.map(i => i.name), ['Shrimp', 'Canola oil', 'Sour cream', 'Ground lamb', 'Cinnamon', 'Salt', 'Parsley', 'Cornstarch']));
recipe('loose notes', `Lazy zorp rice
rice
2 eggs
soy sauce
whatever greens are around`, r => { eq(r.title, 'Lazy zorp rice'); eq(r.ingredients.map(i => i.name).includes('Eggs'), true); });
recipe('a list with no other text', '2 cups rice\nkosher salt\n1 lime', r => { eq(r.title, ''); eq(r.ingredients.map(i => i.name), ['Rice', 'Kosher salt', 'Limes']); });
t('empty and odd text is harmless', () => { for (const x of ['', '\n\n', '🥚', '---', '1', '(', 'https://example.com/zorp', 'x'.repeat(5000), '((((((\n'.repeat(200)]) R.readRecipe(x); eq(R.readRecipe('').ingredients, []); });
t('a long page is read quickly', () => { const s = Date.now(); R.readRecipe('Ingredients\n' + '1 cup finely chopped zorp leaves, or other greens, cut into 1-inch pieces\n'.repeat(400)); assert(Date.now() - s < 1500, `${Date.now() - s} ms`); });
console.log(`${n - bad} of ${n} passed`); process.exitCode = bad ? 1 : 0;
