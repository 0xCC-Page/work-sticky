'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

function crc32(buf) {
  let crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    let c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function render(size, locked = false) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const inset = Math.round(size * 0.09);
  const barX1 = Math.round(size * 0.2);
  const barX2 = Math.round(size * 0.3);
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x++) {
      const o = row + 1 + x * 4;
      const inside = x >= inset && x < size - inset && y >= inset && y < size - inset;
      raw[o] = locked ? 196 : 253;
      raw[o + 1] = locked ? 196 : 246;
      raw[o + 2] = locked ? 196 : 227;
      raw[o + 3] = inside ? 255 : 0;
      if (inside && x >= barX1 && x <= barX2) {
        raw[o] = locked ? 128 : 217;
        raw[o + 1] = locked ? 128 : 119;
        raw[o + 2] = locked ? 128 : 6;
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

const outDir = path.join(__dirname, '..', 'assets');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'tray.png'), render(32));
fs.writeFileSync(path.join(outDir, 'tray-locked.png'), render(32, true));
fs.writeFileSync(path.join(outDir, 'icon.png'), render(256));
console.log('图标已生成:', fs.readdirSync(outDir).join(', '));
