const assert = require('node:assert/strict');
const { afterEach, test } = require('node:test');
const database = require('../src/config/database');
const { BookingRepository } = require('../src/repositories/bookingRepository');

const originalGetTransactionClient = database.getTransactionClient;

afterEach(() => {
  database.getTransactionClient = originalGetTransactionClient;
});

function nextWeekday(weekday) {
  const date = new Date();
  const today = date.getUTCDay() || 7;
  const offset = (weekday - today + 7) % 7 || 7;
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function installBookingCreationClient(membershipRows = [{ id: 'oldest-membership' }], dayOfWeek = 1) {
  const calls = [];
  database.getTransactionClient = async () => ({
    async query(text, params) {
      calls.push({ text, params });
      if (text.startsWith('SELECT id FROM users')) return { rows: [{ id: 'client-id' }], rowCount: 1 };
      if (text.startsWith('SELECT id, dance_style_id')) {
        return {
          rows: [{
            id: 'schedule-id',
            dance_style_id: 7,
            day_of_week: dayOfWeek,
            start_time: '23:59:00',
            end_time: '23:59:59',
            max_capacity: 10,
            status: 'scheduled',
          }],
          rowCount: 1,
        };
      }
      if (text.startsWith('SELECT m.id, m.remaining_visits')) return { rows: membershipRows, rowCount: membershipRows.length };
      if (text.startsWith('SELECT COUNT(*)::int AS count FROM bookings')) {
        return { rows: [{ count: 0 }], rowCount: 1 };
      }
      if (text.startsWith('INSERT INTO bookings')) {
        return { rows: [{ id: 'booking-id', membership_id: params[2] }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release() {},
  });
  return calls;
}

function installFakeClient(rows, options = {}) {
  const calls = [];
  const client = {
    async query(text, params) {
      calls.push({ text, params });
      if (text.startsWith('SELECT b.id, s.trainer_id')) return { rows, rowCount: rows.length };
      if (text.startsWith('INSERT INTO attendance')) {
        return { rows: [], rowCount: options.insertConflict ? 0 : 1 };
      }
      if (text.startsWith('UPDATE bookings')) {
        if (options.failUpdate) throw new Error('simulated update failure');
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release() {
      calls.push({ text: 'RELEASE' });
    },
  };
  database.getTransactionClient = async () => client;
  return calls;
}

test('create assigns the oldest eligible membership and counts existing bookings as reserved visits', async () => {
  const date = nextWeekday(1);
  const calls = installBookingCreationClient([{ id: 'oldest-membership' }], 1);

  const result = await BookingRepository.create({
    schedule_id: 'schedule-id',
    client_id: 'client-id',
    class_date: date,
  });

  const membershipQuery = calls.find((call) => call.text.startsWith('SELECT m.id, m.remaining_visits'));
  const insert = calls.find((call) => call.text.startsWith('INSERT INTO bookings'));
  assert.match(membershipQuery.text, /m\.status = 'active'/);
  assert.match(membershipQuery.text, /m\.start_date <= \$2::date/);
  assert.match(membershipQuery.text, /m\.end_date IS NULL OR m\.end_date >= \$2::date/);
  assert.match(membershipQuery.text, /mt\.dance_style_id IS NULL OR mt\.dance_style_id = \$3/);
  assert.match(membershipQuery.text, /m\.remaining_visits > \(/);
  assert.match(membershipQuery.text, /ORDER BY m\.purchase_date ASC, m\.id ASC/);
  assert.equal(insert.params[2], 'oldest-membership');
  assert.equal(result.membership_id, 'oldest-membership');
});

test('create rejects a date with no eligible membership', async () => {
  const date = nextWeekday(1);
  const calls = installBookingCreationClient([], 1);

  await assert.rejects(
    BookingRepository.create({ schedule_id: 'schedule-id', client_id: 'client-id', class_date: date }),
    /Нет активного абонемента с доступными посещениями/
  );
  assert.equal(calls.some((call) => call.text.startsWith('INSERT INTO bookings')), false);
});

test('markPastBookingsAsNoShow inserts a no-show attendance row and commits each eligible booking', async () => {
  const calls = installFakeClient([
    { id: 'booking-1', trainer_id: 'trainer-1' },
    { id: 'booking-2', trainer_id: 'trainer-2' },
  ]);

  const updated = await BookingRepository.markPastBookingsAsNoShow();

  assert.equal(updated, 2);
  assert.equal(calls.filter((call) => call.text.startsWith('INSERT INTO attendance')).length, 2);
  assert.equal(calls.filter((call) => call.text.startsWith('UPDATE bookings')).length, 2);
  assert.equal(calls.filter((call) => call.text === 'COMMIT').length, 1);
  assert.equal(calls.some((call) => call.text.includes('FOR UPDATE OF b SKIP LOCKED')), true);
  assert.equal(calls.some((call) => call.text.includes("b.class_end + INTERVAL '3 hours' <= NOW()")), true);
  assert.equal(calls.at(-1).text, 'RELEASE');
});

test('markAttendanceByIdentifier allows marking on the class date without a time cutoff', async () => {
  const calls = [];
  database.getTransactionClient = async () => ({
    async query(text) {
      calls.push(text);
      if (text.trimStart().startsWith('SELECT b.id AS booking_id')) {
        return {
          rows: [{
            booking_id: 'booking-id',
            booking_status: 'booked',
            trainer_id: 'trainer-id',
            attendance_open: true,
            remaining_visits: null,
          }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {},
  });

  await BookingRepository.markAttendanceByIdentifier(
    'schedule-id',
    '2026-11-25',
    'CL-123',
    'trainer-user-id',
    false
  );
  assert.equal(calls.some((text) => text.startsWith('INSERT INTO attendance')), true);
  assert.equal(calls.includes('COMMIT'), true);
});

test('markAttendanceByIdentifier rejects a future class date', async () => {
  const calls = [];
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowDate = tomorrow.toISOString().slice(0, 10);
  database.getTransactionClient = async () => ({
    async query(text) {
      calls.push(text);
      if (text.trimStart().startsWith('SELECT b.id AS booking_id')) {
        return {
          rows: [{
            booking_status: 'booked',
            attendance_open: false,
          }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {},
  });

  await assert.rejects(
    BookingRepository.markAttendanceByIdentifier('schedule-id', tomorrowDate, 'CL-123', 'trainer-user-id', true),
    /Посещение можно отметить только в день занятия/
  );
  assert.equal(calls.some((text) => text.startsWith('INSERT INTO attendance')), false);
  assert.equal(calls.includes('ROLLBACK'), true);
});

test('markAttendanceByIdentifier debits a limited membership for a present client', async () => {
  const calls = [];
  database.getTransactionClient = async () => ({
    async query(text) {
      calls.push(text);
      if (text.trimStart().startsWith('SELECT b.id AS booking_id')) {
        return {
          rows: [{
            booking_id: 'booking-id',
            booking_status: 'booked',
            attendance_open: true,
            client_id: 'client-id',
            client_name: 'Client',
            client_code: 'CL-123',
            membership_id: 'membership-id',
            membership_name: '10 занятий',
            remaining_visits: 3,
            trainer_id: 'trainer-id',
          }],
          rowCount: 1,
        };
      }
      if (text.startsWith('SELECT remaining_visits FROM memberships')) {
        return { rows: [{ remaining_visits: 2 }], rowCount: 1 };
      }
      if (text.startsWith('UPDATE memberships')) {
        return { rows: [{ remaining_visits: 2 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {},
  });

  const result = await BookingRepository.markAttendanceByIdentifier(
    'schedule-id',
    '2026-11-25',
    'CL-123',
    'trainer-user-id',
    true
  );

  assert.equal(result.remaining_visits, 2);
  assert.equal(calls.some((text) => text.startsWith('SELECT remaining_visits FROM memberships')), true);
  assert.equal(calls.some((text) => text.startsWith('UPDATE memberships')), false);
});

test('checkIn records attendance without manually decrementing a trigger-managed membership', async () => {
  const calls = [];
  database.getTransactionClient = async () => ({
    async query(text, params) {
      calls.push({ text, params });
      if (text.trimStart().startsWith('SELECT b.id, b.status')) {
        return {
          rows: [{
            id: 'booking-id',
            status: 'booked',
            checked_in: false,
            trainer_id: 'trainer-id',
            attendance_open: true,
            membership_id: 'membership-id',
            remaining_visits: 2,
          }],
          rowCount: 1,
        };
      }
      if (text.startsWith('UPDATE bookings')) {
        return { rows: [{ id: 'booking-id', status: 'attended' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {},
  });

  const result = await BookingRepository.checkIn('booking-id', 'trainer-user-id');

  assert.equal(result.status, 'attended');
  assert.equal(calls.some((call) => call.text.startsWith('INSERT INTO attendance')), true);
  assert.equal(calls.some((call) => call.text.startsWith('UPDATE memberships')), false);
  assert.equal(calls.some((call) => call.text === 'COMMIT'), true);
});

test('markPastBookingsAsNoShow skips a booking if attendance already exists', async () => {
  const calls = installFakeClient([{ id: 'booking-1', trainer_id: 'trainer-1' }], { insertConflict: true });

  const updated = await BookingRepository.markPastBookingsAsNoShow();

  assert.equal(updated, 0);
  assert.equal(calls.some((call) => call.text.startsWith('UPDATE bookings')), false);
  assert.equal(calls.some((call) => call.text === 'COMMIT'), true);
});

test('markPastBookingsAsNoShow rolls back and releases the client when a write fails', async () => {
  const calls = installFakeClient([{ id: 'booking-1', trainer_id: 'trainer-1' }], { failUpdate: true });

  await assert.rejects(BookingRepository.markPastBookingsAsNoShow(), /simulated update failure/);

  assert.equal(calls.some((call) => call.text === 'ROLLBACK'), true);
  assert.equal(calls.at(-1).text, 'RELEASE');
});
