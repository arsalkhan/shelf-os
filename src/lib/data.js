import {
  collection,
  doc,
  getDoc,
  getDocFromCache,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  writeBatch,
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

export async function saveAgentConfig(uid, config) {
  await setDoc(doc(db, 'users', uid, 'meta', 'agentConfig'), {
    ...config,
    updatedAt: new Date().toISOString(),
  }, { merge: true });
}

// ---- Prepared daily coaching and editable workbook ----
export async function getDailyBrief(uid, dateKey = todayKey()) {
  const snap = await getDoc(doc(db, 'users', uid, 'dailyBriefs', dateKey));
  return snap.exists() ? snap.data() : null;
}

export async function getWorkbook(uid, dateKey = todayKey()) {
  const snap = await getDoc(doc(db, 'users', uid, 'workbooks', dateKey));
  return snap.exists() ? snap.data() : null;
}

export async function saveWorkbook(uid, dateKey, workbook) {
  const ref = doc(db, 'users', uid, 'workbooks', dateKey);
  const current = await getDoc(ref);
  if (current.exists() && current.data().closedAt) throw new Error('This workbook is closed');
  await setDoc(ref, {
    ...workbook,
    date: dateKey,
    editable: true,
    updatedAt: new Date().toISOString(),
  }, { merge: true });
}

export async function getRecentWorkbooks(uid, count = 14) {
  const q = query(
    collection(db, 'users', uid, 'workbooks'),
    orderBy('date', 'desc'),
    limit(count)
  );
  const snap = await getDocs(q);
  return snap.docs.map((item) => item.data());
}

// ---- Health check-ins and imports ----
export async function getHealthDay(uid, dateKey = todayKey()) {
  const snap = await getDoc(doc(db, 'users', uid, 'healthDays', dateKey));
  return snap.exists() ? snap.data() : null;
}

export async function saveHealthDay(uid, dateKey, values) {
  await setDoc(doc(db, 'users', uid, 'healthDays', dateKey), {
    ...values,
    date: dateKey,
    source: values.source || 'manual',
    updatedAt: new Date().toISOString(),
  }, { merge: true });
}

export async function importHealthDays(uid, rows) {
  const batch = writeBatch(db);
  rows.forEach((row) => {
    batch.set(doc(db, 'users', uid, 'healthDays', row.date), {
      ...row,
      source: 'csv',
      importedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }, { merge: true });
  });
  await batch.commit();
}

// ---- Agent outputs and Progress materialization ----
export async function getProgressView(uid) {
  const snap = await getDoc(doc(db, 'users', uid, 'progressViews', 'current'));
  return snap.exists() ? snap.data() : null;
}

export function observeProgressView(uid, onValue, onError) {
  return onSnapshot(
    doc(db, 'users', uid, 'progressViews', 'current'),
    { includeMetadataChanges: true },
    (snap) => onValue(snap.exists() ? snap.data() : null, {
      fromCache: snap.metadata.fromCache,
      pendingWrites: snap.metadata.hasPendingWrites,
    }),
    onError
  );
}

export async function getRecentAgentRuns(uid, count = 12) {
  const q = query(
    collection(db, 'users', uid, 'agentRuns'),
    orderBy('updatedAt', 'desc'),
    limit(count)
  );
  const snap = await getDocs(q);
  return snap.docs.map((item) => item.data());
}

export async function getRecentActions(uid, count = 30) {
  const q = query(
    collection(db, 'users', uid, 'actions'),
    orderBy('updatedAt', 'desc'),
    limit(count)
  );
  const snap = await getDocs(q);
  return snap.docs.map((item) => ({ id: item.id, ...item.data() }));
}

export async function getRecentReviews(uid, count = 8) {
  const q = query(
    collection(db, 'users', uid, 'reviews'),
    orderBy('generatedAt', 'desc'),
    limit(count)
  );
  const snap = await getDocs(q);
  return snap.docs.map((item) => ({ id: item.id, ...item.data() }));
}

export { todayKey };
