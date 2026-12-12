const fs = require('fs');
const path = require('path');

// Content-ID the alert templates reference as <img src="cid:part-image">.
const PART_IMAGE_CID = 'part-image';

// parts.image_url is stored as "/uploads/part_images/<file>", relative to the backend dir.
const BACKEND_ROOT = path.resolve(__dirname, '..', '..', '..');

// Turn a part's image_url into a nodemailer inline attachment, or null when the part has
// no photo, the file is gone, or the path would escape uploads/part_images.
function resolvePartImage(imageUrl, { root = BACKEND_ROOT } = {}) {
  if (typeof imageUrl !== 'string' || imageUrl.trim() === '') return null;
  const imagesDir = path.join(root, 'uploads', 'part_images');
  const filePath = path.resolve(root, '.' + path.posix.normalize('/' + imageUrl.trim()));
  if (path.dirname(filePath) !== imagesDir) return null;
  if (!fs.existsSync(filePath)) return null;
  return { filename: path.basename(filePath), path: filePath, cid: PART_IMAGE_CID };
}

module.exports = { resolvePartImage, PART_IMAGE_CID };
