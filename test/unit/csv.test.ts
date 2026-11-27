import { describe, expect, it } from 'vitest';
import { toCsv } from '../../src/services/csv.js';

const BOM = '﻿';

describe('toCsv', () => {
  it('starts with a BOM, quotes every field and ends each line with CRLF', () => {
    expect(toCsv(['a', 'b'], [['x', 'y']])).toBe(`${BOM}"a","b"\r\n"x","y"\r\n`);
  });

  it('writes only the header when there are no rows', () => {
    expect(toCsv(['id'], [])).toBe(`${BOM}"id"\r\n`);
  });

  it('doubles embedded quotes and keeps commas and newlines inside the quoted field', () => {
    expect(toCsv(['v'], [['say "hi", ok'], ['line1\nline2'], ['a\r\nb']])).toBe(
      `${BOM}"v"\r\n"say ""hi"", ok"\r\n"line1\nline2"\r\n"a\r\nb"\r\n`,
    );
  });

  it('writes null as an empty quoted field', () => {
    expect(toCsv(['a', 'b'], [[null, 'x']])).toBe(`${BOM}"a","b"\r\n"","x"\r\n`);
  });

  it('writes numbers as plain digits, including negatives', () => {
    expect(toCsv(['n'], [[42], [0], [-3.5]])).toBe(`${BOM}"n"\r\n"42"\r\n"0"\r\n"-3.5"\r\n`);
  });

  it('keeps unicode text intact', () => {
    expect(toCsv(['name'], [['Zoë Nguyễn'], ['Søren Ōtani'], ["Chloé O'Brien"]])).toBe(
      `${BOM}"name"\r\n"Zoë Nguyễn"\r\n"Søren Ōtani"\r\n"Chloé O'Brien"\r\n`,
    );
  });

  it.each(['=', '+', '-', '@', '\t', '\r'])('neutralises a cell starting with %j', (prefix) => {
    const value = `${prefix}SUM(A1:A2)`;
    expect(toCsv(['v'], [[value]])).toBe(`${BOM}"v"\r\n"'${value}"\r\n`);
  });

  it('neutralises a formula that also needs quote escaping', () => {
    expect(toCsv(['v'], [['=HYPERLINK("http://x","y")']])).toBe(`${BOM}"v"\r\n"'=HYPERLINK(""http://x"",""y"")"\r\n`);
  });

  it('leaves formula characters alone when they are not the first character', () => {
    expect(toCsv(['v'], [['a=b'], [' =x'], ['x-y@z']])).toBe(`${BOM}"v"\r\n"a=b"\r\n" =x"\r\n"x-y@z"\r\n`);
  });
});
