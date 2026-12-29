# Meal Planner

A shared grocery list and recipe book for two people, installed on iPhones as a web app. Weekly meal planning comes in a later version.
Lists and recipes live in Firebase and are never stored in this repository. First-time steps are in [SETUP.md](SETUP.md).

| File | What it does |
| --- | --- |
| `core.js` | List logic: reading typed lines, stores, merging, editing. No screen or database code |
| `reader.js` | Turns pasted recipe text into ingredients and steps, and tidies ingredient names |
| `app.js`, `recipes.js`, `index.html`, `app.css` | The screens |
| `data.js` | The only file that talks to Firebase |
| `config.js` | Which Firebase project to use |
| `firestore.rules` | Who can read and change the data |
| `sw.js` | Offline copy of the app, and the update banner |
| `vendor/` | Firebase web SDK 13.5.1, unmodified except for local import paths, and parse-ingredient 3.2.1 (MIT) |
| `fonts/` | Jost, a free typeface under the SIL Open Font License (`fonts/LICENSE.txt`) |

## Releasing a change

1. Set the same version in `sw.js` and `app.js`. Phones only pick up a change, including one to `config.js`, when the version in `sw.js` changes.
2. Run the tests in [tests/README.md](tests/README.md).
3. Export a backup from the app, push to `main`, then tap **Reload** on the banner on each phone.
