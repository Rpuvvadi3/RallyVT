const path = require('path');

// File extension for an uploaded photo, from the type the app says it is ("image/jpeg" -> ".jpg").
// The original filename isn't trusted for this: iPhone photos keep an "IMG_1234.HEIC" name after being
// converted to JPEG, and a JPEG saved as ".HEIC" won't display.
const EXTENSIONS = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/heic': '.heic', 'image/heif': '.heif' };

function photoExtension(file) {
  return EXTENSIONS[file.mimetype] || path.extname(file.originalname).toLowerCase() || '.jpg';
}

module.exports = { photoExtension };
