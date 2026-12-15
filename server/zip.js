// Writes a ZIP straight to a stream, without compressing (videos are already compressed).
// Each file's size and checksum follow its data, so nothing has to be read twice.
import { createReadStream } from 'node:fs';
import { crc32 } from 'node:zlib';

function header(name, flags) {
  const nameBytes = Buffer.from(name, 'utf8');
  const head = Buffer.alloc(30);
  head.writeUInt32LE(0x04034b50, 0);
  head.writeUInt16LE(20, 4); // version needed
  head.writeUInt16LE(flags, 6);
  head.writeUInt16LE(0, 8); // stored, not compressed
  head.writeUInt32LE(0, 10); // time and date
  head.writeUInt32LE(0, 14); // checksum comes later
  head.writeUInt32LE(0, 18);
  head.writeUInt32LE(0, 22);
  head.writeUInt16LE(nameBytes.length, 26);
  head.writeUInt16LE(0, 28);
  return Buffer.concat([head, nameBytes]);
}

const write = (stream, data) =>
  new Promise((resolve, reject) => {
    if (stream.write(data)) resolve();
    else {
      stream.once('drain', resolve);
      stream.once('error', reject);
    }
  });

// `entries` are { name, file } or { name, text }.
export async function writeZip(stream, entries) {
  const FLAGS = 0x0808; // sizes after the data, names in UTF-8
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    const head = header(entry.name, FLAGS);
    await write(stream, head);
    let crc = 0;
    let size = 0;
    if (entry.file) {
      for await (const chunk of createReadStream(entry.file)) {
        crc = crc32(chunk, crc);
        size += chunk.length;
        await write(stream, chunk);
      }
    } else {
      const data = Buffer.from(entry.text, 'utf8');
      crc = crc32(data);
      size = data.length;
      await write(stream, data);
    }
    const descriptor = Buffer.alloc(16);
    descriptor.writeUInt32LE(0x08074b50, 0);
    descriptor.writeUInt32LE(crc >>> 0, 4);
    descriptor.writeUInt32LE(size, 8);
    descriptor.writeUInt32LE(size, 12);
    await write(stream, descriptor);
    central.push({ name: Buffer.from(entry.name, 'utf8'), crc, size, offset });
    offset += head.length + size + descriptor.length;
  }
  const start = offset;
  for (const item of central) {
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE(20, 4);
    record.writeUInt16LE(20, 6);
    record.writeUInt16LE(FLAGS, 8);
    record.writeUInt16LE(0, 10);
    record.writeUInt32LE(0, 12);
    record.writeUInt32LE(item.crc >>> 0, 16);
    record.writeUInt32LE(item.size, 20);
    record.writeUInt32LE(item.size, 24);
    record.writeUInt16LE(item.name.length, 28);
    record.writeUInt32LE(item.offset, 42);
    await write(stream, Buffer.concat([record, item.name]));
    offset += 46 + item.name.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length, 8);
  end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(offset - start, 12);
  end.writeUInt32LE(start, 16);
  await write(stream, end);
  stream.end();
}
