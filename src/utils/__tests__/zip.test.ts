import { describe, expect, it } from 'vitest';
import { crc32, createZip, dosDateTime } from '../zip';

const u32 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24);
const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);

describe('crc32', () => {
  it('matches the known IEEE check value', () => {
    // The standard check: CRC-32 of "123456789" is 0xCBF43926.
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('is zero for empty input', () => {
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it('differs for different content', () => {
    const a = crc32(new TextEncoder().encode('a'));
    const b = crc32(new TextEncoder().encode('b'));
    expect(a).not.toBe(b);
  });
});

describe('dosDateTime', () => {
  it('encodes a date into the MS-DOS fields', () => {
    const { date, time } = dosDateTime(new Date(2026, 10, 30, 14, 30, 20));
    expect((date >> 9) + 1980).toBe(2026);
    expect((date >> 5) & 0x0f).toBe(11);
    expect(date & 0x1f).toBe(30);
    expect(time >> 11).toBe(14);
    expect((time >> 5) & 0x3f).toBe(30);
  });

  it('clamps years before the DOS epoch', () => {
    const { date } = dosDateTime(new Date(1970, 0, 1));
    expect((date >> 9) + 1980).toBe(1980);
  });
});

describe('createZip', () => {
  const entries = [
    { name: 'status_2026.csv', content: 'zone,mean\ncentral_dune,0.482\n' },
    { name: 'meta.json', content: '{"a":1}' },
  ];

  it('starts with the local file header signature', () => {
    expect(u32(createZip(entries), 0)).toBe(0x04034b50);
  });

  it('ends with the end-of-central-directory record', () => {
    const zip = createZip(entries);
    // No archive comment, so the record is the last 22 bytes.
    expect(u32(zip, zip.length - 22)).toBe(0x06054b50);
  });

  it('records every entry in the central directory', () => {
    const zip = createZip(entries);
    expect(u16(zip, zip.length - 22 + 8)).toBe(2);
    expect(u16(zip, zip.length - 22 + 10)).toBe(2);
  });

  it('stores entries uncompressed, with equal sizes', () => {
    const zip = createZip([entries[0]]);
    expect(u16(zip, 8)).toBe(0); // method 0 = stored
    const compressed = u32(zip, 18);
    const uncompressed = u32(zip, 22);
    expect(compressed).toBe(uncompressed);
    expect(uncompressed).toBe(new TextEncoder().encode(entries[0].content).length);
  });

  it('writes the correct CRC into the header', () => {
    const zip = createZip([entries[0]]);
    expect(u32(zip, 14) >>> 0).toBe(crc32(new TextEncoder().encode(entries[0].content)));
  });

  it('writes the file name and its content verbatim', () => {
    const zip = createZip([entries[0]]);
    const nameLen = u16(zip, 26);
    const name = new TextDecoder().decode(zip.subarray(30, 30 + nameLen));
    expect(name).toBe('status_2026.csv');
    const body = new TextDecoder().decode(zip.subarray(30 + nameLen, 30 + nameLen + u32(zip, 22)));
    expect(body).toBe(entries[0].content);
  });

  it('marks names as UTF-8 so non-ASCII paths survive', () => {
    const zip = createZip([{ name: 'données.csv', content: 'x' }]);
    expect(u16(zip, 6) & 0x0800).toBe(0x0800);
  });

  it('handles an empty archive', () => {
    const zip = createZip([]);
    expect(u32(zip, 0)).toBe(0x06054b50);
    expect(u16(zip, 8)).toBe(0);
  });

  it('accepts binary content as well as text', () => {
    const bytes = new Uint8Array([0, 1, 2, 250]);
    const zip = createZip([{ name: 'b.bin', content: bytes }]);
    expect(u32(zip, 22)).toBe(4);
  });

  it('grows with the number of entries', () => {
    expect(createZip(entries).length).toBeGreaterThan(createZip([entries[0]]).length);
  });
});
