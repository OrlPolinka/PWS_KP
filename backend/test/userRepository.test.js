const assert = require('node:assert/strict');
const { afterEach, test } = require('node:test');
const database = require('../src/config/database');
const { UserRepository } = require('../src/repositories/userRepository');

const originalGetTransactionClient = database.getTransactionClient;

afterEach(() => {
  database.getTransactionClient = originalGetTransactionClient;
});

function installClient(options = {}) {
  const calls = [];
  database.getTransactionClient = async () => ({
    async query(text, params) {
      calls.push({ text, params });
      if (text.startsWith('SELECT id, role, photo_url FROM users')) {
        return options.user === null
          ? { rows: [], rowCount: 0 }
          : {
              rows: [{
                id: 'client-id',
                role: options.role || 'client',
                photo_url: '/uploads/client-photo.jpg',
              }],
              rowCount: 1,
            };
      }
      if (options.failOn && text.startsWith(options.failOn)) {
        throw new Error('simulated delete failure');
      }
      if (text.startsWith('DELETE FROM users')) return { rows: [{ id: 'client-id' }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    release() {
      calls.push({ text: 'RELEASE' });
    },
  });
  return calls;
}

test('deleteClientAccount removes client-owned rows in one transaction before deleting the account', async () => {
  const calls = installClient();

  const result = await UserRepository.deleteClientAccount('client-id');

  assert.deepEqual(result, { photo_url: '/uploads/client-photo.jpg' });
  const deletes = calls
    .filter((call) => call.text.trimStart().startsWith('DELETE FROM'))
    .map((call) => call.text.trimStart().match(/^DELETE FROM ([a-z_]+)/)[1]);
  assert.deepEqual(deletes, [
    'messages',
    'attendance',
    'bookings',
    'membership_extension_requests',
    'memberships',
    'payments',
    'users',
  ]);
  assert.equal(calls.some((call) => call.text === 'BEGIN'), true);
  assert.equal(calls.some((call) => call.text === 'COMMIT'), true);
  assert.equal(calls.at(-1).text, 'RELEASE');
});

test('deleteClientAccount rejects non-client accounts without deleting related data', async () => {
  const calls = installClient({ role: 'trainer' });

  await assert.rejects(
    UserRepository.deleteClientAccount('client-id'),
    /Таким способом можно удалить только аккаунты клиентов/
  );

  assert.equal(calls.some((call) => call.text.trimStart().startsWith('DELETE FROM')), false);
  assert.equal(calls.some((call) => call.text === 'ROLLBACK'), true);
});

test('deleteClientAccount rolls back all related deletions if one database operation fails', async () => {
  const calls = installClient({ failOn: 'DELETE FROM payments' });

  await assert.rejects(
    UserRepository.deleteClientAccount('client-id'),
    /simulated delete failure/
  );

  assert.equal(calls.some((call) => call.text.startsWith('DELETE FROM users')), false);
  assert.equal(calls.some((call) => call.text === 'ROLLBACK'), true);
  assert.equal(calls.at(-1).text, 'RELEASE');
});

test('deleteClientAccount returns null when the user does not exist', async () => {
  const calls = installClient({ user: null });

  assert.equal(await UserRepository.deleteClientAccount('missing-id'), null);
  assert.equal(calls.some((call) => call.text === 'COMMIT'), true);
  assert.equal(calls.some((call) => call.text.trimStart().startsWith('DELETE FROM')), false);
});
