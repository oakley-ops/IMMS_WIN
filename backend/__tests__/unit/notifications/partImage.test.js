const fs = require('fs');
const os = require('os');
const path = require('path');
const { resolvePartImage, PART_IMAGE_CID } = require('../../../src/services/notifications/partImage');

let root;
beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'imms-partimg-'));
  fs.mkdirSync(path.join(root, 'uploads', 'part_images'), { recursive: true });
  fs.writeFileSync(path.join(root, 'uploads', 'part_images', 'part-7.png'), 'png');
  fs.writeFileSync(path.join(root, '.env'), 'SECRET=1');
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

test('resolves a stored part image to an inline attachment', () => {
  expect(resolvePartImage('/uploads/part_images/part-7.png', { root })).toEqual({
    filename: 'part-7.png',
    path: path.join(root, 'uploads', 'part_images', 'part-7.png'),
    cid: PART_IMAGE_CID,
  });
});

test('no image, missing file, or path outside part_images → null', () => {
  expect(resolvePartImage(null, { root })).toBeNull();
  expect(resolvePartImage('', { root })).toBeNull();
  expect(resolvePartImage('/uploads/part_images/missing.png', { root })).toBeNull();
  expect(resolvePartImage('/uploads/part_images/../../.env', { root })).toBeNull();
  expect(resolvePartImage('/.env', { root })).toBeNull();
});
