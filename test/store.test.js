// The email state on the core's database: the module's migration, the life of an email, retries, the task's UID.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'famulus-email-'));
process.env.DATA_DIR = dataDir;

const { DatabaseModule } = require('@duckpage/famulus');
const { EmailStore, EmailStatus } = require('../dist/store');
const { emailUidOf } = require('../dist/imap');

async function open() {
  const database = new DatabaseModule();
  database.moduleMigrations.set('@duckpage/famulus-email', path.resolve(__dirname, '..', 'drizzle'));
  await database.setup({});
  return database;
}

const email = (uid) => ({ uid, messageId: `<${uid}@test>`, fromAddr: 'a@example.com', toAddr: 'b@example.com', subject: `S${uid}`, date: '2026-12-18T10:00:00Z' });

test('an email goes from pending to completed, once', async () => {
  const database = await open();
  try {
    const store = new EmailStore(database.db);
    await store.init();
    await store.insertEmail(email(1));
    await store.insertEmail(email(1)); // the same UID again: ignored
    assert.equal(await store.getStatus(1), EmailStatus.PENDING);
    await store.markProcessing(1);
    assert.equal(await store.getStatus(1), EmailStatus.PROCESSING);
    await store.saveAiAnalysis(1, 'done', '{"ok":true}');
    assert.equal(await store.getStatus(1), EmailStatus.COMPLETED);
    assert.equal(await store.getStatus(99), null);
    const rows = database.db.$client.prepare('SELECT count(*) AS n FROM processed_emails').get();
    assert.equal(rows.n, 1);
    assert.equal(await store.cleanupOldRecords(0), 1);
  } finally {
    database.teardown();
  }
});

test('failures are retried up to the limit, then abandoned; a restart fails what was processing', async () => {
  let database = await open();
  try {
    const store = new EmailStore(database.db);
    await store.insertEmail(email(2));
    for (let i = 0; i < 4; i++) await store.markFailed(2, 'boom');
    assert.deepEqual(await store.getFailedUids(), [2]);
    await store.markFailed(2, 'boom');
    assert.deepEqual(await store.getFailedUids(), []);
    assert.deepEqual(await store.getAbandonedUids(), [2]);
    await store.insertEmail(email(3));
    await store.markProcessing(3);
  } finally {
    database.teardown();
  }
  database = await open();
  try {
    const store = new EmailStore(database.db);
    await store.init();
    assert.equal(await store.getStatus(3), EmailStatus.FAILED);
    const applied = database.db.$client.prepare('SELECT count(*) AS n FROM __migrations__duckpage_famulus_email').get();
    assert.equal(applied.n, 1);
  } finally {
    database.teardown();
  }
});

test('the UID of a queued email comes back from the task payload', async () => {
  const database = await open();
  try {
    const id = await database.enqueueTask('llm', 'Email', { payload: JSON.stringify({ email_uid: 42, subject: 'x' }) });
    const task = await database.dequeueTask();
    assert.equal(task.id, id);
    assert.equal(emailUidOf(task), 42);
    assert.equal(emailUidOf({ kind: 'other', payload: '{"email_uid":1}' }), null);
    assert.equal(emailUidOf({ kind: 'llm', payload: 'not json' }), null);
  } finally {
    database.teardown();
  }
});
