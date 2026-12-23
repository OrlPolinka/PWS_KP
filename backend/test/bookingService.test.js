const assert = require('node:assert/strict');
const { afterEach, test } = require('node:test');
const {
  BookingRepository,
  ScheduleRepository,
  UserRepository,
} = require('../src/repositories');
const { BookingService } = require('../src/services/bookingService');

const originalMethods = new Map();

function stub(target, method, implementation) {
  const key = `${target.constructor.name}.${method}`;
  if (!originalMethods.has(key)) {
    originalMethods.set(key, { target, method, original: target[method] });
  }
  target[method] = implementation;
}

afterEach(() => {
  for (const { target, method, original } of originalMethods.values()) {
    target[method] = original;
  }
  originalMethods.clear();
});

function nextWeekday(weekday) {
  const date = new Date();
  const today = date.getUTCDay() || 7;
  let offset = (weekday - today + 7) % 7;
  if (offset === 0) offset = 7;
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function setupBooking(overrides = {}) {
  const classDate = overrides.class_date || nextWeekday(1);
  const classDay = new Date(`${classDate}T00:00:00Z`).getUTCDay() || 7;
  const data = {
    schedule_id: 'schedule-id',
    client_id: 'client-id',
    class_date: classDate,
    ...overrides,
  };
  const schedule = {
    id: 'schedule-id',
    day_of_week: classDay,
    start_time: '23:59:00',
    end_time: '23:59:59',
    status: 'scheduled',
    dance_style_id: 7,
    ...overrides.schedule,
  };
  const booking = { id: 'booking-id', status: 'booked' };
  const calls = { create: 0 };

  stub(UserRepository, 'findById', async () => ({ id: data.client_id, role: 'client' }));
  stub(ScheduleRepository, 'findById', async () => schedule);
  stub(ScheduleRepository, 'checkCapacity', async () => ({ current: 0, max: 10 }));
  stub(BookingRepository, 'findByClientAndSchedule', async () => null);
  stub(BookingRepository, 'hasOverlappingBooking', async () => false);
  stub(BookingRepository, 'create', async (received) => {
    calls.create++;
    calls.data = received;
    return booking;
  });

  return { data, schedule, booking, calls };
}

test('createBooking delegates a valid future booking and returns the saved row', async () => {
  const { data, booking, calls } = setupBooking();

  const result = await BookingService.createBooking(data);

  assert.equal(result, booking);
  assert.equal(calls.create, 1);
  assert.equal(calls.data, data);
});

test('createBooking rejects unknown or non-client users before accessing booking data', async () => {
  setupBooking();
  stub(UserRepository, 'findById', async () => null);
  await assert.rejects(BookingService.createBooking({}), /Пользователь не найден/);

  stub(UserRepository, 'findById', async () => ({ id: 'trainer-id', role: 'trainer' }));
  await assert.rejects(BookingService.createBooking({}), /Пользователь должен быть клиентом/);
});

test('createBooking rejects invalid calendar dates, a mismatched weekday, and unavailable schedules', async () => {
  const { data } = setupBooking();

  await assert.rejects(
    BookingService.createBooking({ ...data, class_date: '2026-02-30' }),
    /Укажите корректную дату занятия/
  );
  await assert.rejects(
    BookingService.createBooking({ ...data, class_date: nextWeekday(2) }),
    /Выбранная дата не соответствует дню занятия в расписании/
  );

  stub(ScheduleRepository, 'findById', async () => ({ status: 'cancelled' }));
  await assert.rejects(BookingService.createBooking(data), /Нельзя записаться на отменённое или завершённое занятие/);
});

test('createBooking rejects a class that has already started', async () => {
  const yesterday = new Date();
  yesterday.setUTCDate(yesterday.getUTCDate() - 7);
  const classDate = yesterday.toISOString().slice(0, 10);
  const classDay = new Date(`${classDate}T00:00:00Z`).getUTCDay() || 7;
  const { data } = setupBooking({
    class_date: classDate,
    schedule: { day_of_week: classDay, start_time: '00:00:00' },
  });

  await assert.rejects(BookingService.createBooking(data), /Нельзя записаться на прошедшее занятие/);
});

test('createBooking prevents duplicate, overlapping, and over-capacity bookings', async (t) => {
  const cases = [
    {
      configure: () => stub(BookingRepository, 'findByClientAndSchedule', async () => ({ status: 'booked' })),
      error: /Вы уже записаны на это занятие/,
    },
    {
      configure: () => stub(BookingRepository, 'hasOverlappingBooking', async () => true),
      error: /У вас уже есть запись на занятие в это время/,
    },
    {
      configure: () => stub(ScheduleRepository, 'checkCapacity', async () => ({ current: 10, max: 10 })),
      error: /На занятие больше нет свободных мест/,
    },
  ];

  for (const scenario of cases) {
    await t.test(scenario.error.source, async () => {
      const { data, calls } = setupBooking();
      scenario.configure();
      await assert.rejects(BookingService.createBooking(data), scenario.error);
      assert.equal(calls.create, 0);
    });
    for (const { target, method, original } of originalMethods.values()) {
      target[method] = original;
    }
    originalMethods.clear();
  }
});

test('markAttendanceByIdentifier checks trainer ownership and class weekday, then normalizes the identifier', async () => {
  const classDate = nextWeekday(1);
  const schedule = { id: 'schedule-id', trainer_id: 'trainer-id', day_of_week: 1 };
  let received;
  stub(ScheduleRepository, 'findById', async () => schedule);
  stub(require('../src/repositories').TrainerRepository, 'findByUserId', async () => ({ id: 'trainer-id' }));
  stub(BookingRepository, 'markAttendanceByIdentifier', async (...args) => {
    received = args;
    return { is_present: true };
  });

  const result = await BookingService.markAttendanceByIdentifier(
    'schedule-id',
    classDate,
    '  CL-123  ',
    'trainer-user-id',
    true
  );

  assert.deepEqual(received, ['schedule-id', classDate, 'CL-123', 'trainer-user-id', true]);
  assert.equal(result.is_present, true);
  await assert.rejects(
    BookingService.markAttendanceByIdentifier('schedule-id', classDate, ' ', 'trainer-user-id', true),
    /Введите номер клиента/
  );
  await assert.rejects(
    BookingService.markAttendanceByIdentifier('schedule-id', classDate, 'CL-123', 'trainer-user-id', 'yes'),
    /Выберите, отметить ли клиента/
  );
});
