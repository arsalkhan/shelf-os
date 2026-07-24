import { doc, getDoc, setDoc, collection, query, orderBy, getDocs, limit } from 'firebase/firestore';
import { db } from './firebase';
import { format } from 'date-fns';

const todayKey = () => format(new Date(), 'yyyy-MM-dd');

// ---- Persona (values, mission, goals, habits, stats) ----
export async function getPersona(uid) {
  const snap = await getDoc(doc(db, 'users', uid, 'meta', 'persona'));
  return snap.exists() ? snap.data() : {};
}

export async function savePersona(uid, persona) {
  await setDoc(doc(db, 'users', uid, 'meta', 'persona'), persona, { merge: true });
}

// ---- Journal (one immutable doc per day, today is writable) ----
export async function getJournalEntry(uid, dateKey = todayKey()) {
  const snap = await getDoc(doc(db, 'users', uid, 'journal', dateKey));
  return snap.exists() ? snap.data() : null;
}

export async function saveTodayJournalEntry(uid, entry) {
  await setDoc(
    doc(db, 'users', uid, 'journal', todayKey()),
    { ...entry, date: todayKey(), updatedAt: new Date().toISOString() },
    { merge: true }
  );
}

export async function getRecentJournalEntries(uid, count = 14) {
  const q = query(collection(db, 'users', uid, 'journal'), orderBy('date', 'desc'), limit(count));
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data());
}

// ---- Daily history (SHELF minutes + tasks completed, for the Home history view) ----
export async function saveDailySummary(uid, dateKey, summary) {
  await setDoc(doc(db, 'users', uid, 'history', dateKey), summary, { merge: true });
}

export async function getHistory(uid, count = 30) {
  const q = query(collection(db, 'users', uid, 'history'), orderBy('date', 'desc'), limit(count));
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data());
}

// ---- Manually-added tasks (separate from Todoist-synced ones, still shown together) ----
export async function getLocalTasks(uid) {
  const snap = await getDoc(doc(db, 'users', uid, 'meta', 'localTasks'));
  return snap.exists() ? snap.data().items || [] : [];
}

export async function saveLocalTasks(uid, items) {
  await setDoc(doc(db, 'users', uid, 'meta', 'localTasks'), { items }, { merge: true });
}

export { todayKey };
