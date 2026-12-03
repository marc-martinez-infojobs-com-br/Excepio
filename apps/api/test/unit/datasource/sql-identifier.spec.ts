import { describe, it, expect } from 'vitest';
import { quoteIdentifier, quoteTable } from '@datasource/sqlserver/sql-identifier';

describe('quoteIdentifier', () => {
  it.each([
    ['Logs', '[Logs]'],
    ['Exception_Manager', '[Exception_Manager]'],
    ['Nombre con espacios', '[Nombre con espacios]'],
    ['Año', '[Año]'],
    ['a]b', '[a]]b]'],
    ['x]];DROP TABLE dbo.Logs;--', '[x]]]];DROP TABLE dbo.Logs;--]'],
    ['[ya]', '[[ya]]]'],
  ])('should quote %s as %s', (name, expected) => {
    expect(quoteIdentifier(name)).toBe(expected);
  });

  it.each(['', 'x'.repeat(129)])('should reject an invalid name (%#)', (name) => {
    expect(() => quoteIdentifier(name)).toThrow();
  });
});

describe('quoteTable', () => {
  it('should quote schema and table', () => {
    expect(quoteTable('dbo', 'Exception_Manager')).toBe('[dbo].[Exception_Manager]');
  });

  it('should escape both parts', () => {
    expect(quoteTable('a]b', 'c]d')).toBe('[a]]b].[c]]d]');
  });
});
