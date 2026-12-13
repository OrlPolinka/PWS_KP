const assert = require('node:assert/strict');
const { afterEach, test } = require('node:test');
const { HallRepository } = require('../src/repositories/hallRepository');
const { HallService } = require('../src/services/hallService');

const originalMethods = new Map();

function stub(method, implementation) {
  if (!originalMethods.has(method)) originalMethods.set(method, HallRepository[method]);
  HallRepository[method] = implementation;
}

afterEach(() => {
  for (const [method, original] of originalMethods) HallRepository[method] = original;
  originalMethods.clear();
});

test('create and update halls trim text and normalize capacity', async () => {
  let created;
  let updated;
  const hall = { id: 2, name: 'Зал', capacity: 18, is_active: true };
  stub('create', async (data) => {
    created = data;
    return hall;
  });
  stub('findById', async () => hall);
  stub('update', async (_id, data) => {
    updated = data;
    return hall;
  });

  assert.equal(await HallService.create({ name: ' Зал ', capacity: '18', description: ' Описание ' }), hall);
  assert.deepEqual(created, { name: 'Зал', capacity: 18, description: 'Описание' });
  assert.equal(await HallService.update(2, { capacity: '20', description: ' ' }), hall);
  assert.deepEqual(updated, { capacity: 20, description: null, name: undefined });
});

test('invalid hall fields are rejected before creating or updating', async () => {
  let writes = 0;
  stub('findById', async () => ({ id: 2, name: 'Зал', capacity: 18, is_active: true }));
  stub('create', async () => { writes++; return {}; });
  stub('update', async () => { writes++; return {}; });

  await assert.rejects(HallService.create({ name: ' ', capacity: 18 }), /Укажите название зала/);
  await assert.rejects(HallService.create({ name: 'Зал', capacity: 0 }), /положительным целым числом/);
  await assert.rejects(HallService.update(2, { capacity: 2.5 }), /положительным целым числом/);
  assert.equal(writes, 0);
});

test('permanent hall deletion requires an archived hall', async () => {
  stub('findById', async () => ({ id: 2, name: 'Зал', capacity: 18, is_active: true }));
  await assert.rejects(HallService.permanentlyDelete(2), /Сначала переместите зал в архив/);
  stub('findById', async () => ({ id: 2, name: 'Зал', capacity: 18, is_active: false }));
  let deletedId;
  stub('delete', async (id) => { deletedId = id; return true; });
  await HallService.permanentlyDelete(2);
  assert.equal(deletedId, 2);
});
