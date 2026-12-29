// Needs the Firestore emulator (port 8085). Run through tests/README.md.
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { doc, getDoc, getDocs, setDoc, deleteDoc, collection, collectionGroup } = require('firebase/firestore');
const fs = require('fs'), path = require('path');
(async () => {
  const env = await initializeTestEnvironment({ projectId: 'demo-rules', firestore: { host: '127.0.0.1', port: 8085, rules: fs.readFileSync(path.join(__dirname, '../firestore.rules'), 'utf8') } });
  let n = 0, bad = 0;
  const t = async (name, p) => { n++; try { await p; } catch (e) { bad++; console.log('FAIL', name, e.message.split('\n')[0]); } };
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'households/home/items/milk'), { name: 'Milk' }));
  const people = { first: env.authenticatedContext('FIRST_USER_ID'), second: env.authenticatedContext('SECOND_USER_ID'), stranger: env.authenticatedContext('someone-else'), signedOut: env.unauthenticatedContext() };
  for (const [who, ctx] of Object.entries(people)) {
    const db = ctx.firestore(), ok = who === 'first' || who === 'second', want = ok ? assertSucceeds : assertFails;
    for (const c of ['stores', 'ingredients', 'items', 'recipes', 'meals']) {
      await t(`${who} list ${c}`, want(getDocs(collection(db, `households/home/${c}`))));
      await t(`${who} write ${c}`, want(setDoc(doc(db, `households/home/${c}/x`), { a: 1 })));
      await t(`${who} delete ${c}`, want(deleteDoc(doc(db, `households/home/${c}/x`))));
    }
    await t(`${who} read home`, want(getDoc(doc(db, 'households/home'))));
    await t(`${who} write home`, want(setDoc(doc(db, 'households/home'), { schemaVersion: 1 })));
    await t(`${who} read one`, want(getDoc(doc(db, 'households/home/items/milk'))));
    await t(`${who} other household`, assertFails(getDoc(doc(db, 'households/other'))));
    await t(`${who} other collection`, assertFails(setDoc(doc(db, 'anything/x'), { a: 1 })));
    await t(`${who} unknown subcollection`, assertFails(setDoc(doc(db, 'households/home/secrets/x'), { a: 1 })));
    await t(`${who} collection group`, assertFails(getDocs(collectionGroup(db, 'items'))));
  }
  await env.cleanup(); console.log(`${n - bad} of ${n} access checks passed`); process.exit(bad ? 1 : 0);
})();
