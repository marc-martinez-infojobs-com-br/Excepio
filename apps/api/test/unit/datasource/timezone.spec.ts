import { describe, it, expect } from 'vitest';
import { localTimeToUtc } from '@datasource/mapping/timezone';

// Hora local de la fuente como la devuelve el driver: en los campos UTC del Date
const wall = (iso: string) => new Date(`${iso}Z`);
const toUtc = (iso: string, timeZone: string) => localTimeToUtc(wall(iso), timeZone).toISOString();

describe('localTimeToUtc', () => {
  it('should keep the time in UTC', () => {
    expect(toUtc('2026-07-01T10:00:00.000', 'UTC')).toBe('2026-07-01T10:00:00.000Z');
  });

  it('should keep the milliseconds', () => {
    expect(toUtc('2026-01-15T10:00:00.123', 'Europe/Madrid')).toBe('2026-01-15T09:00:00.123Z');
  });

  describe('Europe/Madrid', () => {
    it('should subtract 1 h in winter (CET)', () => {
      expect(toUtc('2026-01-15T10:00:00.000', 'Europe/Madrid')).toBe('2026-01-15T09:00:00.000Z');
    });

    it('should subtract 2 h in summer (CEST)', () => {
      expect(toUtc('2026-07-01T10:00:00.000', 'Europe/Madrid')).toBe('2026-07-01T08:00:00.000Z');
    });

    it('should handle the day change', () => {
      expect(toUtc('2026-07-01T01:00:00.000', 'Europe/Madrid')).toBe('2026-06-30T23:00:00.000Z');
    });

    it('should use the right offset just before and after the spring change (29 Mar 2026)', () => {
      expect(toUtc('2026-03-29T01:59:00.000', 'Europe/Madrid')).toBe('2026-03-29T00:59:00.000Z');
      expect(toUtc('2026-03-29T03:00:00.000', 'Europe/Madrid')).toBe('2026-03-29T01:00:00.000Z');
    });

    it('should move a time that does not exist (02:30 on the spring change) forward to 03:30', () => {
      expect(toUtc('2026-03-29T02:30:00.000', 'Europe/Madrid')).toBe('2026-03-29T01:30:00.000Z');
    });

    it('should use the first occurrence of a repeated time (02:30 on the autumn change)', () => {
      expect(toUtc('2026-10-25T02:30:00.000', 'Europe/Madrid')).toBe('2026-10-25T00:30:00.000Z');
    });

    it('should use the right offset after the autumn change', () => {
      expect(toUtc('2026-10-25T03:00:00.000', 'Europe/Madrid')).toBe('2026-10-25T02:00:00.000Z');
    });
  });

  describe('America/Sao_Paulo', () => {
    it('should add 3 h (no daylight saving time since 2019)', () => {
      expect(toUtc('2026-01-15T10:00:00.000', 'America/Sao_Paulo')).toBe('2026-01-15T13:00:00.000Z');
      expect(toUtc('2026-07-01T10:00:00.000', 'America/Sao_Paulo')).toBe('2026-07-01T13:00:00.000Z');
    });

    it('should add 2 h during the old daylight saving time (Jan 2019)', () => {
      expect(toUtc('2019-01-15T10:00:00.000', 'America/Sao_Paulo')).toBe('2019-01-15T12:00:00.000Z');
    });

    it('should move a time that did not exist (00:30 on 4 Nov 2018) forward to 01:30', () => {
      expect(toUtc('2018-11-04T00:30:00.000', 'America/Sao_Paulo')).toBe('2018-11-04T03:30:00.000Z');
    });

    it('should use the first occurrence of a repeated time (23:30 on 16 Feb 2019)', () => {
      expect(toUtc('2019-02-16T23:30:00.000', 'America/Sao_Paulo')).toBe('2019-02-17T01:30:00.000Z');
    });
  });

  it('should reject an unknown time zone', () => {
    expect(() => localTimeToUtc(wall('2026-01-15T10:00:00.000'), 'Europe/Atlantis')).toThrow();
  });
});
