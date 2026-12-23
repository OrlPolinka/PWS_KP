const assert = require('node:assert/strict');
const { afterEach, test } = require('node:test');
const { DanceStyleRepository, MembershipTypeRepository } = require('../src/repositories');
const { MembershipTypeService } = require('../src/services/membershipTypeService');

const originalMethods = new Map();

function stub(target, method, implementation) {
  if (!originalMethods.has(target)) {
    originalMethods.set(target, new Map());
  }
  const methods = originalMethods.get(target);
  if (!methods.has(method)) methods.set(method, target[method]);
  target[method] = implementation;
}

afterEach(() => {
  for (const [target, methods] of originalMethods) {
    for (const [method, original] of methods) target[method] = original;
  }
  originalMethods.clear();
});

test('membership type read operations return one type and filtered collections', async () => {
  const type = { id: 4, name: 'Ten visits', visit_count: 10, duration_days: 90, is_active: true };
  let filtersReceived;
  stub(MembershipTypeRepository, 'findById', async () => type);
  stub(MembershipTypeRepository, 'findAll', async (filters) => {
    filtersReceived = filters;
    return [type];
  });

  assert.equal(await MembershipTypeService.getMembershipTypeById(4), type);
  assert.deepEqual(await MembershipTypeService.getAllMembershipTypes({ is_active: true }), [type]);
  assert.deepEqual(filtersReceived, { is_active: true });

  stub(MembershipTypeRepository, 'findById', async () => null);
  await assert.rejects(MembershipTypeService.getMembershipTypeById(99), /Тип абонемента не найден/);
});

test('membership type create and update validate data before persistence', async () => {
  const type = { id: 4, name: 'Ten visits', visit_count: 10, duration_days: 90, is_active: true };
  let created;
  let updated;
  stub(MembershipTypeRepository, 'findById', async () => type);
  stub(MembershipTypeRepository, 'create', async (data) => {
    created = data;
    return type;
  });
  stub(MembershipTypeRepository, 'update', async (_id, data) => {
    updated = data;
    return type;
  });
  stub(DanceStyleRepository, 'findById', async () => ({ id: 7, is_active: true }));

  const createData = {
    name: ' Ten visits ',
    price: 100,
    visit_count: 10,
    duration_days: 90,
    dance_style_id: 7,
  };
  assert.equal(await MembershipTypeService.createMembershipType(createData), type);
  assert.deepEqual(created, createData);
  await MembershipTypeService.createMembershipType({
    name: 'Ten visits, unlimited time',
    price: 100,
    visit_count: 10,
    duration_days: null,
  });
  assert.equal(created.duration_days, null);
  assert.equal(await MembershipTypeService.updateMembershipType(4, { name: 'Updated' }), type);
  assert.deepEqual(updated, { name: 'Updated' });
});

test('membership type create and update reject invalid values without writing', async () => {
  let writes = 0;
  stub(MembershipTypeRepository, 'findById', async () => ({ id: 4, is_active: true }));
  stub(MembershipTypeRepository, 'create', async () => {
    writes++;
    return {};
  });
  stub(MembershipTypeRepository, 'update', async () => {
    writes++;
    return {};
  });
  stub(DanceStyleRepository, 'findById', async () => ({ id: 7, is_active: true }));

  const invalidCases = [
    { field: 'name', value: '   ', error: /Название не может быть пустым/ },
    { field: 'price', value: -1, error: /Цена не может быть отрицательной/ },
    { field: 'price', value: Number.NaN, error: /Цена не может быть отрицательной/ },
    { field: 'visit_count', value: 0, error: /Количество посещений должно быть положительным/ },
    { field: 'duration_days', value: 0, error: /Срок действия должен быть положительным/ },
    { field: 'duration_days', value: 1.5, error: /Срок действия должен быть положительным/ },
  ];

  for (const scenario of invalidCases) {
    await assert.rejects(
      MembershipTypeService.createMembershipType({
        name: 'Valid',
        price: 10,
        visit_count: 5,
        duration_days: 30,
        [scenario.field]: scenario.value,
      }),
      scenario.error
    );
    await assert.rejects(
      MembershipTypeService.updateMembershipType(4, { [scenario.field]: scenario.value }),
      scenario.error
    );
  }

  await assert.rejects(
    MembershipTypeService.createMembershipType({
      name: 'Unlimited',
      price: 10,
      visit_count: null,
      duration_days: null,
    }),
    /Укажите количество занятий или срок действия/
  );
  await assert.rejects(
    MembershipTypeService.updateMembershipType(4, { visit_count: null, duration_days: null }),
    /Укажите количество занятий или срок действия/
  );

  stub(DanceStyleRepository, 'findById', async () => ({ id: 7, is_active: false }));
  await assert.rejects(
    MembershipTypeService.createMembershipType({
      name: 'Valid',
      price: 10,
      visit_count: null,
      duration_days: 30,
      dance_style_id: 7,
    }),
    /не найдено или удалено/
  );
  assert.equal(writes, 0);
});

test('membership type delete archives, active state changes, and permanent delete requires archived type', async () => {
  let activeState;
  let deleteCount = 0;
  stub(MembershipTypeRepository, 'findById', async (_id) => ({ id: 4, is_active: activeState ?? true }));
  stub(MembershipTypeRepository, 'setActive', async (_id, isActive) => {
    activeState = isActive;
    return { id: 4, is_active: isActive };
  });
  stub(MembershipTypeRepository, 'delete', async () => {
    deleteCount++;
    return true;
  });

  await assert.rejects(
    MembershipTypeService.permanentlyDeleteMembershipType(4),
    /Перед окончательным удалением тип абонемента нужно архивировать/
  );
  assert.equal(deleteCount, 0);
  await MembershipTypeService.deleteMembershipType(4);
  assert.equal(activeState, false);
  await MembershipTypeService.setMembershipTypeActive(4, true);
  assert.equal(activeState, true);
  await MembershipTypeService.setMembershipTypeActive(4, false);
  await MembershipTypeService.permanentlyDeleteMembershipType(4);
  assert.equal(deleteCount, 1);
});
