# Tests

`node tests/run-tests.js` tests the list and recipe logic, `node tests/reader.test.js` tests reading pasted recipes, `node tests/plan.test.js` tests the week, and `node tests/import.test.js` tests loading a recipe file. They need nothing installed.

The other two need the Firebase emulators, plus `npm i -g firebase-tools` and a recent Java:

    firebase emulators:start --project demo-meal
    node tests/rules.test.js    # needs: firebase, @firebase/rules-unit-testing
    python3 tests/e2e_week.py   # the Week tab; can run at the same time as e2e.py
    python3 tests/e2e_import.py # loading a recipe file
    python3 tests/e2e.py        # needs: pip install playwright, playwright install chromium

`e2e.py` drives two simulated iPhones in Chromium, not real Safari. The folder must be named `meal-planner`.
`node tests/make-demo.js out.html` builds a one-page demo with sample items.
