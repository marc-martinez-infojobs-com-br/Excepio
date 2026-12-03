import { describe, it, expect } from 'vitest';
import { checkValueForColumn } from '@datasource/validation/value-compatibility';

const column = (sqlType: string, maxLength: number | null = null) => ({
  column: 'C',
  sqlType,
  maxLength,
});

const ok = (canonical: string) => ({ ok: true, canonical });
const rejected = { ok: false, message: expect.any(String) };

describe('checkValueForColumn', () => {
  describe('integers', () => {
    it.each([
      ['tinyint', '0', '0'],
      ['tinyint', '255', '255'],
      ['tinyint', '029', '29'],
      ['smallint', '-32768', '-32768'],
      ['int', '2147483647', '2147483647'],
      ['int', '-0', '0'],
      ['bigint', '9223372036854775807', '9223372036854775807'],
    ])('%s should accept %s as %s', (sqlType, value, canonical) => {
      expect(checkValueForColumn(value, column(sqlType))).toEqual(ok(canonical));
    });

    it.each([
      ['tinyint', '256'],
      ['tinyint', '-1'],
      ['smallint', '32768'],
      ['int', '2147483648'],
      ['bigint', '9223372036854775808'],
      ['int', '1.5'],
      ['int', 'abc'],
      ['int', ''],
      ['int', ' 3'],
    ])('%s should reject %j', (sqlType, value) => {
      expect(checkValueForColumn(value, column(sqlType))).toEqual(rejected);
    });
  });

  describe('bit', () => {
    it.each([
      ['1', 'true'],
      ['0', 'false'],
      ['true', 'true'],
      ['FALSE', 'false'],
    ])('should accept %s as %s (mssql returns booleans)', (value, canonical) => {
      expect(checkValueForColumn(value, column('bit'))).toEqual(ok(canonical));
    });

    it('should reject 2', () => {
      expect(checkValueForColumn('2', column('bit'))).toEqual(rejected);
    });
  });

  describe('decimals', () => {
    it.each([
      ['decimal', '1.50', '1.5'],
      ['numeric', '-3', '-3'],
      ['float', '0.25', '0.25'],
      ['money', '10.00', '10'],
    ])('%s should accept %s as %s', (sqlType, value, canonical) => {
      expect(checkValueForColumn(value, column(sqlType))).toEqual(ok(canonical));
    });

    it.each(['1,5', 'x', ''])('should reject %j', (value) => {
      expect(checkValueForColumn(value, column('decimal'))).toEqual(rejected);
    });
  });

  describe('text', () => {
    it('should accept a value within the length', () => {
      expect(checkValueForColumn('Bra.Api', column('varchar', 250))).toEqual(ok('Bra.Api'));
    });

    it('should accept the empty string', () => {
      expect(checkValueForColumn('', column('varchar', 250))).toEqual(ok(''));
    });

    it('should accept any length in a max column', () => {
      expect(checkValueForColumn('x'.repeat(200), column('nvarchar', -1))).toEqual(
        ok('x'.repeat(200)),
      );
    });

    it('should reject a value longer than the column', () => {
      expect(checkValueForColumn('abcdef', column('char', 5))).toEqual(rejected);
    });
  });

  describe('uniqueidentifier', () => {
    it('should accept a GUID', () => {
      const guid = '6F9619FF-8B86-D011-B42D-00C04FC964FF';
      expect(checkValueForColumn(guid, column('uniqueidentifier'))).toEqual(ok(guid));
    });

    it('should reject something else', () => {
      expect(checkValueForColumn('29', column('uniqueidentifier'))).toEqual(rejected);
    });
  });

  it.each(['datetime', 'varbinary', 'xml', 'geography'])(
    'should reject any value for a %s column',
    (sqlType) => {
      expect(checkValueForColumn('1', column(sqlType))).toEqual(rejected);
    },
  );
});
