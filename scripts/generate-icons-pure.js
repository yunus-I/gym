const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const publicDir = path.join(__dirname, '..', 'public');
const iconsDir = path.join(publicDir, 'icons');
if (!fs.existsSync(iconsDir)) fs.mkdirSync(iconsDir, { recursive: true });

// Minimal PNG generator using Node's built-in zlib
function createPngBuffer(width, height, getPixelRGB) {
  // PNG signature
  const signature = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);

  // IHDR chunk
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth 8
  ihdr[9] = 6;  // color type 6 (RGBA)
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const ihdrChunk = createChunk('IHDR', ihdr);

  // Raw image data with scanline filter bytes (0)
  const rawData = Buffer.alloc(height * (width * 4 + 1));
  let offset = 0;

  for (let y = 0; y < height; y++) {
    rawData[offset++] = 0; // filter type 0 (None)
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = getPixelRGB(x, y, width, height);
      rawData[offset++] = r;
      rawData[offset++] = g;
      rawData[offset++] = b;
      rawData[offset++] = a;
    }
  }

  const compressed = zlib.deflateSync(rawData);
  const idatChunk = createChunk('IDAT', compressed);
  const iendChunk = createChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk]);
}

function createChunk(type, data) {
  const len = data.length;
  const buf = Buffer.alloc(8 + len + 4);
  buf.writeUInt32BE(len, 0);
  buf.write(type, 4, 4, 'ascii');
  data.copy(buf, 8);
  const crc = crc32(buf.subarray(4, 8 + len));
  buf.writeUInt32BE(crc, 8 + len);
  return buf;
}

// Standard CRC32 table & function
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    if (c & 1) c = 0xedb88320 ^ (c >>> 1);
    else c = c >>> 1;
  }
  crcTable[n] = c;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// Icon Pixel Generator
function gymIconPixel(x, y, width, height, isMaskable = false) {
  const cx = width / 2;
  const cy = height / 2;
  const size = Math.min(width, height);

  // Border & Background
  const distFromCenter = Math.hypot(x - cx, y - cy);
  const cornerRadius = size * 0.22;

  // Check if inside rounded square
  const dx = Math.max(0, Math.abs(x - cx) - (size / 2 - cornerRadius));
  const dy = Math.max(0, Math.abs(y - cy) - (size / 2 - cornerRadius));
  const isOutsideCorner = Math.hypot(dx, dy) > cornerRadius;

  if (!isMaskable && isOutsideCorner) {
    return [0, 0, 0, 0]; // Transparent outside icon shape
  }

  // Border orange ring check
  const borderThickness = size * 0.035;
  const isNearBorder = (!isMaskable) && (
    (Math.abs(x - cx) > size / 2 - borderThickness || Math.abs(y - cy) > size / 2 - borderThickness) ||
    (Math.hypot(dx, dy) > cornerRadius - borderThickness && Math.hypot(dx, dy) <= cornerRadius)
  );

  if (isNearBorder) {
    return [0xFF, 0x6B, 0x00, 0xFF]; // Orange glow border #FF6B00
  }

  // Dumbbell shape math
  const barW = size * 0.42;
  const barH = size * 0.08;

  const plateW1 = size * 0.08;
  const plateH1 = size * 0.36;

  const plateW2 = size * 0.05;
  const plateH2 = size * 0.26;

  const inBar = (Math.abs(x - cx) <= barW / 2) && (Math.abs(y - cy) <= barH / 2);
  
  const inLeftPlate1 = (x >= cx - barW/2 - plateW1 && x <= cx - barW/2) && (Math.abs(y - cy) <= plateH1 / 2);
  const inLeftPlate2 = (x >= cx - barW/2 + plateW1/2 && x <= cx - barW/2 + plateW1/2 + plateW2) && (Math.abs(y - cy) <= plateH2 / 2);

  const inRightPlate1 = (x >= cx + barW/2 && x <= cx + barW/2 + plateW1) && (Math.abs(y - cy) <= plateH1 / 2);
  const inRightPlate2 = (x >= cx + barW/2 - plateW1/2 - plateW2 && x <= cx + barW/2 - plateW1/2) && (Math.abs(y - cy) <= plateH2 / 2);

  if (inBar || inLeftPlate1 || inLeftPlate2 || inRightPlate1 || inRightPlate2) {
    // #FF6B00 Vibrant Orange
    return [0xFF, 0x6B, 0x00, 0xFF];
  }

  // Dark background #0B0B0B / #151515 gradient
  const bgBrightness = Math.floor(11 + (y / height) * 10);
  return [bgBrightness, bgBrightness, bgBrightness, 0xFF];
}

console.log('Generating PNG icons using pure Node zlib engine...');
const icon192 = createPngBuffer(192, 192, (x, y, w, h) => gymIconPixel(x, y, w, h, false));
const icon512 = createPngBuffer(512, 512, (x, y, w, h) => gymIconPixel(x, y, w, h, false));
const icon512m = createPngBuffer(512, 512, (x, y, w, h) => gymIconPixel(x, y, w, h, true));
const appleIcon = createPngBuffer(180, 180, (x, y, w, h) => gymIconPixel(x, y, w, h, false));
const favicon = createPngBuffer(64, 64, (x, y, w, h) => gymIconPixel(x, y, w, h, false));

fs.writeFileSync(path.join(iconsDir, 'icon-192x192.png'), icon192);
fs.writeFileSync(path.join(iconsDir, 'icon-512x512.png'), icon512);
fs.writeFileSync(path.join(iconsDir, 'icon-512x512-maskable.png'), icon512m);
fs.writeFileSync(path.join(iconsDir, 'apple-touch-icon.png'), appleIcon);
fs.writeFileSync(path.join(iconsDir, 'favicon.png'), favicon);
console.log('All PWA PNG icons successfully created in public/icons!');
