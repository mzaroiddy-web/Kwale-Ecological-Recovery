import { describe, expect, it } from 'vitest';
import { escapeCsvField, toCSV } from '../csv';

describe('escapeCsvField', () => {
  it('leaves plain values alone', () => {
    expect(escapeCsvField('central_dune')).toBe('central_dune');
    expect(escapeCsvField(0.412)).toBe('0.412');
    expect(escapeCsvField(true)).toBe('true');
  });

  it('renders null and undefined as an empty field', () => {
    expect(escapeCsvField(null)).toBe('');
    expect(escapeCsvField(undefined)).toBe('');
  });

  it('quotes fields containing a comma', () => {
    expect(escapeCsvField('Central Dune, Kwale')).toBe('"Central Dune, Kwale"');
  });

  it('doubles embedded quotes', () => {
    expect(escapeCsvField('say "hello"')).toBe('"say ""hello"""');
  });

  it('quotes fields containing newlines', () => {
    expect(escapeCsvField('line1\nline2')).toBe('"line1\nline2"');
    expect(escapeCsvField('line1\r\nline2')).toBe('"line1\r\nline2"');
  });

  it('quotes fields with leading or trailing whitespace', () => {
    expect(escapeCsvField(' padded ')).toBe('" padded "');
  });

  it('renders non-finite numbers as empty', () => {
    expect(escapeCsvField(Number.NaN)).toBe('');
    expect(escapeCsvField(Number.POSITIVE_INFINITY)).toBe('');
  });
});

describe('toCSV', () => {
  const rows = [
    { zoneId: 'central_dune', year: 2019, mean: 0.412, sd: null },
    { zoneId: 'south_dune', year: 2019, mean: null, sd: null },
  ];

  it('writes a header row and one line per row', () => {
    const csv = toCSV(rows, { newline: '\n' });
    expect(csv.split('\n').filter(Boolean)).toEqual([
      'zoneId,year,mean,sd',
      'central_dune,2019,0.412,',
      'south_dune,2019,,',
    ]);
  });

  it('honours an explicit column order and ignores extra keys', () => {
    const csv = toCSV(rows, { columns: ['year', 'zoneId'], newline: '\n' });
    expect(csv.split('\n')[0]).toBe('year,zoneId');
    expect(csv.split('\n')[1]).toBe('2019,central_dune');
  });

  it('writes comment header lines above the header row', () => {
    const csv = toCSV(rows, { headerLines: ['source: sample data'], newline: '\n' });
    expect(csv.split('\n')[0]).toBe('# source: sample data');
    expect(csv.split('\n')[1]).toBe('zoneId,year,mean,sd');
  });

  it('uses CRLF by default and ends with a terminator', () => {
    const csv = toCSV([{ a: 1 }]);
    expect(csv).toBe('a\r\n1\r\n');
  });

  it('produces just a terminator for no rows and no columns', () => {
    expect(toCSV([], { newline: '\n' })).toBe('\n');
  });

  it('still writes a header when there are columns but no rows', () => {
    expect(toCSV([], { columns: ['zoneId', 'year'], newline: '\n' })).toBe('zoneId,year\n');
  });
});
