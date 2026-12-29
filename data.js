// The only file that talks to Firebase. app.js uses these functions and nothing else.
import { initializeApp } from './vendor/firebase-app.js';
import { initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, onAuthStateChanged, signInWithEmailAndPassword,
  sendPasswordResetEmail, signOut as authSignOut, connectAuthEmulator } from './vendor/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, connectFirestoreEmulator, collection, doc,
  onSnapshot, writeBatch, waitForPendingWrites, terminate, clearIndexedDbPersistence } from './vendor/firebase-firestore.js';
import { firebaseConfig, emulator } from './config.js';

export const configured = !!firebaseConfig.projectId;
let auth, db;
if (configured) {
  const app = initializeApp(firebaseConfig);
  auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
  db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  if (emulator) { connectAuthEmulator(auth, emulator.auth, { disableWarnings: true }); connectFirestoreEmulator(db, emulator.host, emulator.port); }
}
const HOME = 'households/home', COLLECTIONS = ['stores', 'ingredients', 'items'], OPTIONAL = ['recipes', 'meals'];
const pathOf = p => p === 'home' ? HOME : `${HOME}/${p}`;

export const onUser = cb => onAuthStateChanged(auth, u => cb(u && { id: u.uid, email: u.email }));
export const signIn = (email, password) => signInWithEmailAndPassword(auth, email, password);
export const resetPassword = email => sendPasswordResetEmail(auth, email);

/** Calls onChange({state, pending, fromCache}) after every change, local or remote. Returns a stop function.
    The groceries don't wait for the recipes: state.recipes and state.meals are null until they load, or 'denied' if the published rules don't cover them yet. */
export function watch(onChange, onError) {
  const state = { home: null, stores: [], ingredients: [], items: [], recipes: null, meals: null }, meta = {};
  const emit = () => {
    if (!['home', ...COLLECTIONS].every(k => meta[k])) return;
    const all = Object.values(meta);
    onChange({ state: { ...state }, pending: all.some(m => m.hasPendingWrites), fromCache: all.some(m => m.fromCache) });
  };
  const opts = { includeMetadataChanges: true };
  const stops = [
    onSnapshot(doc(db, HOME), opts, s => { state.home = s.exists() ? s.data() : null; meta.home = s.metadata; emit(); }, onError),
    ...COLLECTIONS.map(c => onSnapshot(collection(db, `${HOME}/${c}`), opts,
      s => { state[c] = s.docs.map(d => ({ ...d.data(), id: d.id })); meta[c] = s.metadata; emit(); }, onError)),
    ...OPTIONAL.map(c => onSnapshot(collection(db, `${HOME}/${c}`), opts,
      s => { state[c] = s.docs.map(d => ({ ...d.data(), id: d.id })); meta[c] = s.metadata; emit(); },
      e => { state[c] = e.code === 'permission-denied' ? 'denied' : null; delete meta[c]; console.warn(c, e.code); emit(); }))
  ];
  return () => stops.forEach(f => f());
}

/** Offline, this shows on screen at once and is sent later, so the promise can stay open for hours. Don't await it. */
export function write(ops) {
  const batches = [];
  for (let i = 0; i < ops.length; i += 400) {
    const b = writeBatch(db);
    for (const { op, path, data, merge } of ops.slice(i, i + 400)) {
      const ref = doc(db, pathOf(path));
      if (op === 'set') b.set(ref, data, { merge: !!merge }); else if (op === 'update') b.update(ref, data); else b.delete(ref);
    }
    batches.push(b.commit());
  }
  return Promise.all(batches);
}

/** Signs out and wipes this phone's copy. Refuses (returns false) while changes are still unsent. */
export async function signOut() {
  const sent = await Promise.race([waitForPendingWrites(db).then(() => true), new Promise(r => setTimeout(r, 4000, false))]);
  if (!sent) return false;
  await authSignOut(auth);
  await terminate(db); await clearIndexedDbPersistence(db).catch(() => {});
  return true;
}
