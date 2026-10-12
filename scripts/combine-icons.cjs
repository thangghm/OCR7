/**
 * Combines multiple single-size .ico files into one multi-size .ico file.
 * ICO format:
 *   - Header (6 bytes): reserved(2) + type(2) + count(2)
 *   - Directory entries (16 bytes each): width, height, colorCount, reserved, planes(2), bitCount(2), dataSize(4), dataOffset(4)
 *   - Image data blocks
 */
const fs = require('fs');
const path = require('path');

const imgsDir = path.join(__dirname, '..', 'imgs');

// Source ICO files in order (smallest to largest)
const sourceFiles = [
  '16.ico',
  '32.ico',
  '48.ico',
  '64.ico',
  '128.ico',
  '256.ico',
];

// Parse a single .ico file and extract its image entries
function parseIco(filePath) {
  const buf = fs.readFileSync(filePath);

  // Read header
  const reserved = buf.readUInt16LE(0);
  const type = buf.readUInt16LE(2);
  const count = buf.readUInt16LE(4);

  if (type !== 1) {
    console.warn(`Warning: ${filePath} type is ${type}, expected 1 (ICO)`);
  }

  const entries = [];
  for (let i = 0; i < count; i++) {
    const offset = 6 + i * 16;
    const entry = {
      width: buf.readUInt8(offset),       // 0 means 256
      height: buf.readUInt8(offset + 1),   // 0 means 256
      colorCount: buf.readUInt8(offset + 2),
      reserved: buf.readUInt8(offset + 3),
      planes: buf.readUInt16LE(offset + 4),
      bitCount: buf.readUInt16LE(offset + 6),
      dataSize: buf.readUInt32LE(offset + 8),
      dataOffset: buf.readUInt32LE(offset + 12),
    };
    // Extract raw image data
    entry.data = buf.subarray(entry.dataOffset, entry.dataOffset + entry.dataSize);
    entries.push(entry);
  }

  return entries;
}

// Collect all entries from all source files
const allEntries = [];
for (const file of sourceFiles) {
  const filePath = path.join(imgsDir, file);
  if (!fs.existsSync(filePath)) {
    console.warn(`Skipping missing file: ${file}`);
    continue;
  }
  const entries = parseIco(filePath);
  console.log(`  ${file}: ${entries.length} image(s), sizes: ${entries.map(e => `${e.width || 256}x${e.height || 256}`).join(', ')}`);
  allEntries.push(...entries);
}

console.log(`\nTotal images to combine: ${allEntries.length}`);

// Build the combined ICO
const HEADER_SIZE = 6;
const DIR_ENTRY_SIZE = 16;
const dirSize = DIR_ENTRY_SIZE * allEntries.length;
let dataOffset = HEADER_SIZE + dirSize;

// Calculate total size
let totalSize = dataOffset;
for (const entry of allEntries) {
  totalSize += entry.dataSize;
}

const output = Buffer.alloc(totalSize);

// Write header
output.writeUInt16LE(0, 0);                  // reserved
output.writeUInt16LE(1, 2);                  // type = ICO
output.writeUInt16LE(allEntries.length, 4);  // image count

// Write directory entries and image data
let currentDataOffset = dataOffset;
for (let i = 0; i < allEntries.length; i++) {
  const entry = allEntries[i];
  const dirOffset = 6 + i * 16;

  output.writeUInt8(entry.width, dirOffset);
  output.writeUInt8(entry.height, dirOffset + 1);
  output.writeUInt8(entry.colorCount, dirOffset + 2);
  output.writeUInt8(0, dirOffset + 3);  // reserved
  output.writeUInt16LE(entry.planes || 1, dirOffset + 4);
  output.writeUInt16LE(entry.bitCount || 32, dirOffset + 6);
  output.writeUInt32LE(entry.dataSize, dirOffset + 8);
  output.writeUInt32LE(currentDataOffset, dirOffset + 12);

  // Copy image data
  entry.data.copy(output, currentDataOffset);
  currentDataOffset += entry.dataSize;
}

// Backup old icon.ico
const outputPath = path.join(imgsDir, 'icon.ico');
const backupPath = path.join(imgsDir, 'icon.ico.bak');
if (fs.existsSync(outputPath)) {
  fs.copyFileSync(outputPath, backupPath);
  console.log(`Backed up old icon.ico -> icon.ico.bak`);
}

// Write combined ICO
fs.writeFileSync(outputPath, output);
console.log(`\nCreated ${outputPath}`);
console.log(`  File size: ${output.length} bytes`);
console.log(`  Contains ${allEntries.length} images`);
