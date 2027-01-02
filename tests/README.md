# Tests

`node tests/run-tests.js` tests the list and recipe logic, `node tests/reader.test.js` tests reading pasted recipes, and `node tests/plan.test.js` tests the week. They need nothing installed.

The other two need the Firebase emulators, plus `npm i -g firebase-tools` and a recent Java:

    firebase emulators:start --project demo-meal
    node tests/rules.test.js    # needs: firebase, @firebase/rules-unit-testing
    python3 tests/e2e_week.py   # the Week tab; can run at the same time as e2e.py
    python3 tests/e2e_insta.py  # importing from an Instagram link, with a stand-in for Instagram
    python3 tests/e2e.py        # needs: pip install playwright, playwright install chromium

`e2e.py` drives two simulated iPhones in Chromium, not real Safari. The folder must be named `meal-planner`.
`node tests/make-demo.js out.html` builds a one-page demo with sample items.
