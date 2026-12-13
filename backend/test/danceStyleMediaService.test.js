const assert = require('node:assert/strict');
const { afterEach, test } = require('node:test');
const { DanceStyleRepository } = require('../src/repositories/danceStyleRepository');
const { DanceStyleService } = require('../src/services/danceStyleService');

const originalMethods = new Map();

function stub(method, implementation) {
  if (!originalMethods.has(method)) originalMethods.set(method, DanceStyleRepository[method]);
  DanceStyleRepository[method] = implementation;
}

afterEach(() => {
  for (const [method, original] of originalMethods) DanceStyleRepository[method] = original;
  originalMethods.clear();
});

test('adding style media appends gallery items and uses the first image as cover', async () => {
  let savedMedia;
  const style = { id: 3, name: 'Samba', is_active: true, gallery: [], cover: null };
  stub('findById', async () => style);
  stub('updateMedia', async (_id, cover, gallery) => {
    savedMedia = { cover, gallery };
    return { ...style, cover, gallery };
  });

  const result = await DanceStyleService.addMedia(3, [
    { url: '/uploads/style-media/photo.jpg', type: 'image' },
    { url: '/uploads/style-media/video.mp4', type: 'video' },
  ]);
  assert.equal(result.cover.url, '/uploads/style-media/photo.jpg');
  assert.deepEqual(savedMedia.gallery.map((item) => item.type), ['image', 'video']);
});

test('removing the current cover selects another gallery image and cover rejects videos', async () => {
  let savedMedia;
  const style = {
    id: 3,
    name: 'Samba',
    is_active: true,
    cover: { url: '/uploads/old-cover.jpg', type: 'image' },
    gallery: [
      { url: '/uploads/old-cover.jpg', type: 'image' },
      { url: '/uploads/next-cover.jpg', type: 'image' },
      { url: '/uploads/video.mp4', type: 'video' },
    ],
  };
  stub('findById', async () => style);
  stub('updateMedia', async (_id, cover, gallery) => {
    savedMedia = { cover, gallery };
    return { ...style, cover, gallery };
  });

  await DanceStyleService.removeMedia(3, '/uploads/old-cover.jpg');
  assert.equal(savedMedia.cover.url, '/uploads/next-cover.jpg');
  await assert.rejects(DanceStyleService.setCover(3, '/uploads/video.mp4'), /только фото/);
});
