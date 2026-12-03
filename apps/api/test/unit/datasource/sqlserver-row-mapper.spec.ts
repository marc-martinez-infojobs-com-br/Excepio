import { describe, it, expect } from 'vitest';
import { ExceptionSchema } from '@excepio/shared';
import type { FieldMapping } from '@excepio/shared';
import { SqlServerRowMapper, type RowMappingConfig } from '@datasource/sqlserver/sqlserver-row-mapper';

const col = (column: string, sqlType = 'varchar', maxLength: number | null = 255) => ({
  column,
  sqlType,
  maxLength,
});

const fieldMapping: FieldMapping = {
  id: col('Pk_id', 'int', null),
  message: col('MessageException', 'varchar', 500),
  createdAt: col('PublicationDate', 'smalldatetime', null),
  level: col('Fk_TypeId', 'tinyint', null),
  platform: col('Fk_PortalId', 'int', null),
  stackTrace: col('GlobalException', 'varchar', 4000),
  userId: col('USERNAME', 'nvarchar', 200),
  url: col('Url'),
  userAgent: col('UserAgent', 'varchar', 4000),
  metadata: [col('ClassName'), col('MethodName'), col('ObjectState', 'varchar', 4000), col('Retries', 'int', null)],
};

const config: RowMappingConfig = {
  fieldMapping,
  timezone: 'UTC',
  emptyValues: ['', '0'],
  levelValueMap: [
    { value: '3', label: 'Warning', levelId: 3 },
    { value: '5', label: 'Error', levelId: 4 },
  ],
  platformValueMap: [
    { value: '29', label: 'Portal 29', platformId: 1 },
    { value: '40', platformId: 2 },
  ],
};

// Fila tal como la devuelve mssql: la fecha local en los campos UTC del Date
const row = (overrides: Record<string, unknown> = {}) => ({
  Pk_id: 42,
  MessageException: 'Object reference not set to an instance of an object.',
  PublicationDate: new Date('2026-01-15T10:30:00.000Z'),
  Fk_TypeId: 5,
  Fk_PortalId: 29,
  GlobalException: 'System.Exception: Error\r\n   at Portal.Web.Controllers.X()',
  USERNAME: 'josé.garcía',
  Url: 'https://portal.example.test/pedido',
  UserAgent: 'Mozilla/5.0',
  ClassName: 'PedidoController',
  MethodName: 'Confirmar',
  ObjectState: '0',
  Retries: 3,
  ...overrides,
});

const map = (r: Record<string, unknown>, c: RowMappingConfig = config) => SqlServerRowMapper.map(r, c);

describe('SqlServerRowMapper', () => {
  it('should produce a valid ExceptionDto', () => {
    const result = map(row());
    expect(ExceptionSchema.parse(result)).toEqual(result);
  });

  it('should map every field', () => {
    expect(map(row())).toEqual({
      id: '42',
      message: 'Object reference not set to an instance of an object.',
      createdAt: '2026-01-15T10:30:00.000Z',
      levelId: 4,
      platformId: 1,
      stackTrace: 'System.Exception: Error\r\n   at Portal.Web.Controllers.X()',
      userId: 'josé.garcía',
      url: 'https://portal.example.test/pedido',
      userAgent: 'Mozilla/5.0',
      appVersion: null,
      metadata: { ClassName: 'PedidoController', MethodName: 'Confirmar', Retries: 3 },
    });
  });

  describe('id', () => {
    it('should convert a numeric id to string', () => {
      expect(map(row({ Pk_id: 7 })).id).toBe('7');
    });

    it('should keep a text id', () => {
      expect(map(row({ Pk_id: 'A-001' })).id).toBe('A-001');
    });
  });

  describe('empty values', () => {
    it("should return null for '0' and '' in optional fields", () => {
      const result = map(row({ USERNAME: '0', Url: '', UserAgent: '0' }));
      expect(result.userId).toBeNull();
      expect(result.url).toBeNull();
      expect(result.userAgent).toBeNull();
    });

    it('should return null for NULL in optional fields', () => {
      expect(map(row({ GlobalException: null })).stackTrace).toBeNull();
    });

    it('should ignore trailing spaces like SQL Server (char columns)', () => {
      expect(map(row({ USERNAME: '0   ' })).userId).toBeNull();
      expect(map(row({ Url: '   ' })).url).toBeNull();
    });

    it('should not treat a value as empty when there are no empty values configured', () => {
      expect(map(row({ USERNAME: '0' }), { ...config, emptyValues: [] }).userId).toBe('0');
    });

    it('should return an empty message instead of null', () => {
      expect(map(row({ MessageException: null })).message).toBe('');
    });

    it('should return null for unmapped optional fields', () => {
      const result = map(row(), {
        ...config,
        fieldMapping: { ...fieldMapping, url: undefined, userAgent: undefined, stackTrace: undefined },
      });
      expect(result.url).toBeNull();
      expect(result.userAgent).toBeNull();
      expect(result.stackTrace).toBeNull();
      expect(result.appVersion).toBeNull();
    });
  });

  describe('metadata', () => {
    it('should only include the non-empty values, keeping numbers', () => {
      expect(map(row({ MethodName: '' })).metadata).toEqual({
        ClassName: 'PedidoController',
        Retries: 3,
      });
    });

    it('should be null when every metadata value is empty', () => {
      const result = map(row({ ClassName: '0', MethodName: null, ObjectState: '', Retries: null }));
      expect(result.metadata).toBeNull();
    });

    it('should be null when no metadata column is mapped', () => {
      const result = map(row(), { ...config, fieldMapping: { ...fieldMapping, metadata: undefined } });
      expect(result.metadata).toBeNull();
    });

    it('should convert dates in metadata to UTC ISO strings', () => {
      const result = map(row({ ClassName: new Date('2026-07-01T10:00:00.000Z') }), {
        ...config,
        timezone: 'Europe/Madrid',
      });
      expect(result.metadata?.ClassName).toBe('2026-07-01T08:00:00.000Z');
    });
  });

  describe('level', () => {
    it('should map a configured value', () => {
      expect(map(row({ Fk_TypeId: 3 })).levelId).toBe(3);
    });

    it('should use INFO (2) for a value that is not mapped', () => {
      expect(map(row({ Fk_TypeId: 9 })).levelId).toBe(2);
    });

    it('should use INFO (2) for NULL', () => {
      expect(map(row({ Fk_TypeId: null })).levelId).toBe(2);
    });

    it('should compare text values ignoring case and trailing spaces like SQL Server', () => {
      const textConfig: RowMappingConfig = {
        ...config,
        fieldMapping: { ...fieldMapping, level: col('Level', 'nvarchar', -1) },
        levelValueMap: [{ value: 'Error', levelId: 4 }],
      };
      expect(map(row({ Level: 'ERROR ' }), textConfig).levelId).toBe(4);
      expect(map(row({ Level: 'Érror' }), textConfig).levelId).toBe(2);
    });
  });

  describe('platform', () => {
    it('should map a configured value', () => {
      expect(map(row({ Fk_PortalId: 40 })).platformId).toBe(2);
    });

    it('should use Desconocida (0) for a value that is not mapped', () => {
      expect(map(row({ Fk_PortalId: 3 })).platformId).toBe(0);
    });

    it('should use Desconocida (0) when the platform is not mapped', () => {
      const result = map(row(), {
        ...config,
        fieldMapping: { ...fieldMapping, platform: undefined },
      });
      expect(result.platformId).toBe(0);
    });
  });

  describe('createdAt', () => {
    it('should convert the local time of the source to UTC', () => {
      const madrid = { ...config, timezone: 'Europe/Madrid' };
      expect(map(row({ PublicationDate: new Date('2026-07-01T10:00:00.000Z') }), madrid).createdAt).toBe(
        '2026-07-01T08:00:00.000Z',
      );
      expect(map(row({ PublicationDate: new Date('2026-01-15T10:00:00.000Z') }), madrid).createdAt).toBe(
        '2026-01-15T09:00:00.000Z',
      );
    });

    it('should not convert a datetimeoffset, which is already an absolute instant', () => {
      const result = map(row({ PublicationDate: new Date('2026-07-01T08:00:00.000Z') }), {
        ...config,
        timezone: 'Europe/Madrid',
        fieldMapping: { ...fieldMapping, createdAt: col('PublicationDate', 'datetimeoffset', null) },
      });
      expect(result.createdAt).toBe('2026-07-01T08:00:00.000Z');
    });

    it('should throw when the value is not a date', () => {
      expect(() => map(row({ PublicationDate: 'ayer' }))).toThrow(/createdAt/);
    });
  });
});
