const fs = require('fs');
const path = require('path');
const { createCanvas } = require('canvas');

const iconsDir = path.join(__dirname, '..', 'public', 'icons');
if (!fs.existsSync(iconsDir)) {
  fs.mkdirSync(iconsDir, { recursive: true });
}

function generateIcon(size, isMaskable = false) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');

  // Background
  if (isMaskable) {
    ctx.fillStyle = '#0B0B0B';
    ctx.fillRect(0, 0, size, size);
  } else {
    // Rounded rect container
    const radius = size * 0.22;
    ctx.beginPath();
    ctx.moveTo(radius, 0);
    ctx.lineTo(size - radius, 0);
    ctx.quadraticCurveTo(size, 0, size, radius);
    ctx.lineTo(size, size - radius);
    ctx.quadraticCurveTo(size, size, size - radius, size);
    ctx.lineTo(radius, size);
    ctx.quadraticCurveTo(0, size, 0, size - radius);
    ctx.lineTo(0, radius);
    ctx.quadraticCurveTo(0, 0, radius, 0);
    ctx.closePath();

    const bgGradient = ctx.createLinearGradient(0, 0, size, size);
    bgGradient.addColorStop(0, '#1A1A1A');
    bgGradient.addColorStop(1, '#0B0B0B');
    ctx.fillStyle = bgGradient;
    ctx.fill();

    // Border glow
    ctx.lineWidth = size * 0.03;
    ctx.strokeStyle = '#FF6B00';
    ctx.stroke();
  }

  // Draw Dumbbell Symbol
  const center = size / 2;
  const barWidth = size * 0.42;
  const barHeight = size * 0.08;

  // Bar Gradient
  const orangeGradient = ctx.createLinearGradient(0, 0, size, size);
  orangeGradient.addColorStop(0, '#FF6B00');
  orangeGradient.addColorStop(1, '#FFA04D');

  ctx.fillStyle = orangeGradient;
  ctx.fillRect(center - barWidth / 2, center - barHeight / 2, barWidth, barHeight);

  // Left Weight Plate Outer
  const plateW = size * 0.08;
  const plateH = size * 0.36;
  ctx.fillRect(center - barWidth / 2 - plateW, center - plateH / 2, plateW, plateH);

  // Left Weight Plate Inner
  const plateW2 = size * 0.06;
  const plateH2 = size * 0.26;
  ctx.fillRect(center - barWidth / 2 + plateW / 2, center - plateH2 / 2, plateW2, plateH2);

  // Right Weight Plate Outer
  ctx.fillRect(center + barWidth / 2, center - plateH / 2, plateW, plateH);

  // Right Weight Plate Inner
  ctx.fillRect(center + barWidth / 2 - plateW2 - plateW / 2, center - plateH2 / 2, plateW2, plateH2);

  return canvas.toBuffer('image/png');
}

try {
  fs.writeFileSync(path.join(iconsDir, 'icon-192x192.png'), generateIcon(192));
  fs.writeFileSync(path.join(iconsDir, 'icon-512x512.png'), generateIcon(512));
  fs.writeFileSync(path.join(iconsDir, 'icon-512x512-maskable.png'), generateIcon(512, true));
  fs.writeFileSync(path.join(iconsDir, 'apple-touch-icon.png'), generateIcon(180));
  fs.writeFileSync(path.join(iconsDir, 'favicon.png'), generateIcon(64));
  console.log('Icons generated successfully!');
} catch (err) {
  console.error('Error generating canvas icons, fallback to SVG script:', err.message);
}
