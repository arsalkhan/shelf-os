import {
  collection,
  doc,
  getDoc,
  getDocFromCache,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { db } from './firebase';
import { format } from 'date-fns';

const todayKey = () => format(new Date(), 'yyyy-MM-dd');

// ---- Persona (values, mission, goals, habits, stats) ----
export async function getPersona(uid) {
  const snap = await getDoc(doc(db, 'users', uid, 'meta', 'persona'));
  return snap.exists() ? snap.data() : {};
}

export async function savePersona(uid, persona) {
  await setDoc(doc(db, 'users', uid, 'meta', 'persona'), persona);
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

// ---- Visualization cache and compact weekly evidence ----
export async function getCachedVisualization(uid, timeframe) {
  try {
    const snap = await getDocFromCache(doc(db, 'users', uid, 'visualizations', timeframe));
    return snap.exists() ? snap.data() : null;
  } catch {
    return null;
  }
}

export async function getVisualization(uid, timeframe) {
  const snap = await getDoc(doc(db, 'users', uid, 'visualizations', timeframe));
  return snap.exists() ? snap.data() : null;
}

export async function saveVisualization(uid, timeframe, value) {
  await setDoc(
    doc(db, 'users', uid, 'visualizations', timeframe),
    value,
    { merge: true }
  );
}

export async function getVisualizationEvidence(uid, startDate) {
  const q = query(
    collection(db, 'users', uid, 'visualizationEvidence'),
    where('weekStart', '>=', startDate),
    orderBy('weekStart', 'desc'),
    limit(600)
  );
  const snap = await getDocs(q);
  return snap.docs.map((item) => item.data());
}

export async function saveVisualizationEvidenceWeek(uid, week) {
  await setDoc(
    doc(db, 'users', uid, 'visualizationEvidence', week.weekStart),
    week
  );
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
