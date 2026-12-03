const assert = require('node:assert/strict');
const { afterEach, test } = require('node:test');
const database = require('../src/config/database');
const { MembershipRepository } = require('../src/repositories/membershipRepository');

const originalGetTransactionClient = database.getTransactionClient;

afterEach(() => {
  database.getTransactionClient = originalGetTransactionClient;
});

function installClient(purchaseState) {
  const calls = [];
  database.getTransactionClient = async () => ({
    async query(text, params) {
      calls.push({ text, params });
      if (text.trimStart().startsWith('SELECT mer.*')) {
        return {
          rows: [{
            id: 'extension-request-id',
            membership_id: 'expired-membership-id',
            client_id: 'client-id',
            status: 'pending',
            end_date: '2026-11-30',
            membership_status: 'active',
            duration_days: 30,
            requested_unit: 'days',
            requested_days: 5,
          }],
          rowCount: 1,
        };
      }
      if (text.startsWith('SELECT id FROM users')) {
        return { rows: [{ id: 'client-id' }], rowCount: 1 };
      }
      if (text.includes('has_other_active_membership')) {
        return { rows: [purchaseState], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {
      calls.push({ text: 'RELEASE' });
    },
  });
  return calls;
}

test('extension approval is blocked while another active membership exists', async () => {
  const calls = installClient({
    has_other_active_membership: true,
    has_pending_membership_payment: false,
  });

  await assert.rejects(
    MembershipRepository.updateExtensionRequest('extension-request-id', 'approved', 'admin-id'),
    /действует другой абонемент/
  );

  assert.equal(calls.some((call) => call.text.startsWith('UPDATE memberships')), false);
  assert.equal(calls.some((call) => call.text === 'ROLLBACK'), true);
  assert.equal(calls.at(-1).text, 'RELEASE');
});

test('extension approval is blocked while a new membership payment is pending', async () => {
  const calls = installClient({
    has_other_active_membership: false,
    has_pending_membership_payment: true,
  });

  await assert.rejects(
    MembershipRepository.updateExtensionRequest('extension-request-id', 'approved', 'admin-id'),
    /незавершенная оплата нового абонемента/
  );

  assert.equal(calls.some((call) => call.text.startsWith('UPDATE memberships')), false);
  assert.equal(calls.some((call) => call.text === 'ROLLBACK'), true);
});
