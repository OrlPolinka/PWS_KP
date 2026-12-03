const assert = require('node:assert/strict');
const { afterEach, test } = require('node:test');
const database = require('../src/config/database');
const { PaymentRepository } = require('../src/repositories/paymentRepository');

const originalGetTransactionClient = database.getTransactionClient;

afterEach(() => {
  database.getTransactionClient = originalGetTransactionClient;
});

function installClient(options = {}) {
  const calls = [];
  const client = {
    async query(text, params) {
      calls.push({ text, params });
      if (text.startsWith('SELECT id FROM users')) {
        return { rows: [{ id: 'client-id' }], rowCount: 1 };
      }
      if (text.includes('FROM memberships')) {
        return options.activeMembership
          ? { rows: [{ id: 'active-membership' }], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      }
      if (text.includes('FROM payments') && text.startsWith('SELECT id, user_id')) {
        return { rows: [options.payment], rowCount: 1 };
      }
      if (text.includes('FROM payments') && text.includes("metadata ? 'membership_type_id'")) {
        return options.pendingPayment
          ? { rows: [{ id: 'pending-payment' }], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      }
      if (text.startsWith('INSERT INTO payments')) {
        return { rows: [{ id: 'new-payment' }], rowCount: 1 };
      }
      if (text.startsWith('INSERT INTO memberships')) {
        return { rows: [{ id: 'new-membership' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {
      calls.push({ text: 'RELEASE' });
    },
  };
  database.getTransactionClient = async () => client;
  return calls;
}

const createPayment = () => PaymentRepository.createMembershipPayment(
  'client-id',
  100,
  'BYN',
  'mock',
  3,
  100,
  30,
  10,
  'local test payment'
);

test('createMembershipPayment creates one pending payment when no active membership exists', async () => {
  const calls = installClient();

  const payment = await createPayment();

  assert.deepEqual(payment, { id: 'new-payment' });
  assert.equal(calls.some((call) => call.text.startsWith('SELECT id FROM users') && call.text.includes('FOR UPDATE')), true);
  assert.equal(calls.some((call) => call.text.includes('metadata ?') && call.text.includes('membership_type_id')), true);
  assert.equal(calls.some((call) => call.text.startsWith('INSERT INTO payments')), true);
  assert.equal(calls.some((call) => call.text === 'COMMIT'), true);
  assert.equal(calls.at(-1).text, 'RELEASE');
});

test('createMembershipPayment rejects a second active membership without creating a payment', async () => {
  const calls = installClient({ activeMembership: true });

  await assert.rejects(createPayment(), /действующий абонемент/);

  assert.equal(calls.some((call) => call.text.startsWith('INSERT INTO payments')), false);
  assert.equal(calls.some((call) => call.text === 'ROLLBACK'), true);
  assert.equal(calls.at(-1).text, 'RELEASE');
});

test('createMembershipPayment prevents multiple unfinished membership checkouts', async () => {
  const calls = installClient({ pendingPayment: true });

  await assert.rejects(createPayment(), /незавершенная оплата абонемента/);

  assert.equal(calls.some((call) => call.text.startsWith('INSERT INTO payments')), false);
  assert.equal(calls.some((call) => call.text === 'ROLLBACK'), true);
});

test('processPaymentResult prevents activating a second active membership', async () => {
  const calls = installClient({
    activeMembership: true,
    payment: {
      id: 'payment-id',
      user_id: 'client-id',
      amount: '100',
      currency: 'BYN',
      status: 'pending',
      provider_payment_id: null,
      metadata: {
        membership_type_id: 3,
        price_byn: '100.00',
        duration_days: 30,
        visit_count: 10,
      },
    },
  });

  await assert.rejects(
    PaymentRepository.processPaymentResult(
      'payment-id',
      'mock',
      'local-test:payment-id',
      'succeeded',
      undefined,
      undefined,
      'client-id'
    ),
    /Нельзя активировать второй действующий абонемент/
  );

  assert.equal(calls.some((call) => call.text.startsWith('INSERT INTO memberships')), false);
  assert.equal(calls.some((call) => call.text === 'ROLLBACK'), true);
});
