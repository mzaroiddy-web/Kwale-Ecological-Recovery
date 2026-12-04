/**
 * Minimal ZIP writer, store-only (no compression).
 *
 * The data package is a handful of small CSVs and a JSON file, so compression
 * would save little and a dependency would cost more than it returns. "Stored"
 * entries are part of the ZIP specification and every unzip tool reads them.
 *
 * Layout written here:
 *   [local file header + data] per entry
 *   [central directory header] per entry
 *   [end of central directory record]
 */

export interface ZipEntry {
  /** Path inside the archive, e.g. "data/status_2026.csv". */
  name: string;
  content: string | Uint8Array;
  /** Defaults to now. */
  date?: Date;
}

/** CRC-32 (IEEE 802.3), the checksum the ZIP format requires. */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** MS-DOS date and time, which is what the ZIP header stores. */
export function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  return {
    time:
      (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

class ByteWriter {
  private parts: Uint8Array[] = [];
  private length = 0;

  get size(): number {
    return this.length;
  }

  push(bytes: Uint8Array): void {
    this.parts.push(bytes);
    this.length += bytes.length;
  }

  u16(value: number): void {
    this.push(new Uint8Array([value & 0xff, (value >>> 8) & 0xff]));
  }

  u32(value: number): void {
    this.push(
      new Uint8Array([
        value & 0xff,
        (value >>> 8) & 0xff,
        (value >>> 16) & 0xff,
        (value >>> 24) & 0xff,
      ]),
    );
  }

  concat(): Uint8Array {
    const out = new Uint8Array(this.length);
    let offset = 0;
    for (const part of this.parts) {
      out.set(part, offset);
      offset += part.length;
    }
    return out;
  }
}

function toBytes(content: string | Uint8Array): Uint8Array {
  return typeof content === 'string' ? new TextEncoder().encode(content) : content;
}

/** Build a ZIP archive from the given entries. */
export function createZip(entries: ZipEntry[]): Uint8Array {
  const out = new ByteWriter();
  const central: Array<{
    name: Uint8Array;
    crc: number;
    size: number;
    offset: number;
    time: number;
    date: number;
  }> = [];

  for (const entry of entries) {
    const nameBytes = new TextEncoder().encode(entry.name);
    const data = toBytes(entry.content);
    const crc = crc32(data);
    const { time, date } = dosDateTime(entry.date ?? new Date());
    const offset = out.size;

    out.u32(0x04034b50); // local file header
    out.u16(20); // version needed
    out.u16(0x0800); // flags: UTF-8 names
    out.u16(0); // method 0 = stored
    out.u16(time);
    out.u16(date);
    out.u32(crc);
    out.u32(data.length); // compressed size == uncompressed for stored
    out.u32(data.length);
    out.u16(nameBytes.length);
    out.u16(0); // extra field length
    out.push(nameBytes);
    out.push(data);

    central.push({ name: nameBytes, crc, size: data.length, offset, time, date });
  }

  const centralStart = out.size;
  for (const item of central) {
    out.u32(0x02014b50); // central directory header
    out.u16(20); // version made by
    out.u16(20); // version needed
    out.u16(0x0800);
    out.u16(0);
    out.u16(item.time);
    out.u16(item.date);
    out.u32(item.crc);
    out.u32(item.size);
    out.u32(item.size);
    out.u16(item.name.length);
    out.u16(0); // extra
    out.u16(0); // comment
    out.u16(0); // disk number
    out.u16(0); // internal attributes
    out.u32(0); // external attributes
    out.u32(item.offset);
    out.push(item.name);
  }

  const centralSize = out.size - centralStart;

  out.u32(0x06054b50); // end of central directory
  out.u16(0); // disk
  out.u16(0); // disk with central directory
  out.u16(central.length);
  out.u16(central.length);
  out.u32(centralSize);
  out.u32(centralStart);
  out.u16(0); // comment length

  return out.concat();
}

/** Trigger a browser download of a ZIP built from these entries. */
export function downloadZip(filename: string, entries: ZipEntry[]): void {
  const bytes = createZip(entries);
  // Copy into a fresh buffer: Blob needs a plain ArrayBuffer, not a view.
  const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
