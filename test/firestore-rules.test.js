import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';

const OWNER_UID = '8vRUBzaD23TgCeCxL1r5Xf2eVaI2';
let environment;

before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) return;
  environment = await initializeTestEnvironment({
    projectId: 'shelf-os-rules-test',
    firestore: { rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'users', OWNER_UID, 'journal', '2026-08-12'), {
      date: '2026-08-12', complete: true, closedAt: '2026-08-13T00:00:00+05:00',
    });
    await setDoc(doc(context.firestore(), 'users', OWNER_UID, 'memoryCandidates', 'candidate-1'), {
      content: 'A candidate', status: 'pending', createdAt: '2026-08-13T00:00:00Z',
    });
  });
});

after(async () => environment?.cleanup());

test('owner can read historical journal but cannot rewrite it directly', async (t) => {
  if (!environment) return t.skip('Run through npm run test:rules');
  const db = environment.authenticatedContext(OWNER_UID).firestore();
  const ref = doc(db, 'users', OWNER_UID, 'journal', '2026-08-12');
  await assertSucceeds(getDoc(ref));
  await assertFails(setDoc(ref, { mindDump: 'rewrite' }, { merge: true }));
});

test('owner can review memory candidates only through the server handler', async (t) => {
  if (!environment) return t.skip('Run through npm run test:rules');
  const db = environment.authenticatedContext(OWNER_UID).firestore();
  const ref = doc(db, 'users', OWNER_UID, 'memoryCandidates', 'candidate-1');
  await assertSucceeds(getDoc(ref));
  await assertFails(setDoc(ref, { status: 'approved' }, { merge: true }));
});

test('another authenticated user cannot read owner data', async (t) => {
  if (!environment) return t.skip('Run through npm run test:rules');
  const db = environment.authenticatedContext('someone-else').firestore();
  await assertFails(getDoc(doc(db, 'users', OWNER_UID, 'journal', '2026-08-12')));
  assert.ok(true);
});
