import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { DATA_SOURCE_PERMISSION_DENIED } from '@excepio/shared';
import { SqlServerIntrospectionService } from '@datasource/sqlserver/sqlserver-introspection.service';
import { DataSourcePermissionError } from '@datasource/sqlserver/data-source-permission.error';
import { driverErrors, fakePool } from '@test/helpers/fake-mssql-driver';
import type { QueryHandler } from '@test/helpers/fake-mssql-driver';

// Filas tal como las devuelve SQL Server (max_length en bytes)
const LOGS_COLUMNS = [
  { name: 'Id', sqlType: 'int', maxLength: 4, nullable: false },
  { name: 'Message', sqlType: 'nvarchar', maxLength: -1, nullable: true },
  { name: 'Level', sqlType: 'nvarchar', maxLength: -1, nullable: true },
  { name: 'TimeStamp', sqlType: 'datetime', maxLength: 8, nullable: true },
  { name: 'UserId', sqlType: 'nvarchar', maxLength: 256, nullable: true },
  { name: 'ApplicationContext', sqlType: 'varchar', maxLength: 250, nullable: true },
  { name: 'Code', sqlType: 'nchar', maxLength: 20, nullable: true },
  { name: 'Payload', sqlType: 'varbinary', maxLength: -1, nullable: true },
  { name: 'Weird]Name', sqlType: 'varchar', maxLength: 10, nullable: true },
];

const TABLES = [
  { schema: 'dbo', name: 'Exception_Manager', type: 'TABLE' },
  { schema: 'dbo', name: 'Logs', type: 'TABLE' },
  { schema: 'report', name: 'vw_Errores', type: 'VIEW' },
];

const isColumnsQuery = (text: string) => text.includes('sys.columns');
const isTablesQuery = (text: string) => text.includes('sys.objects') && !isColumnsQuery(text);

// Simula el catálogo: solo existe dbo.Logs con LOGS_COLUMNS
const catalog =
  (distinct: QueryHandler = () => []): QueryHandler =>
  (text, inputs) => {
    if (isColumnsQuery(text)) {
      return inputs.tableSchema === 'dbo' && inputs.tableName === 'Logs' ? LOGS_COLUMNS : [];
    }
    if (isTablesQuery(text)) return TABLES;
    return distinct(text, inputs);
  };

const service = new SqlServerIntrospectionService();

function fieldErrors(error: unknown): string[] {
  expect(error).toBeInstanceOf(BadRequestException);
  const body = (error as BadRequestException).getResponse() as { errors: { field: string }[] };
  return body.errors.map((e) => e.field);
}

describe('SqlServerIntrospectionService', () => {
  describe('listTables', () => {
    it('should return tables and views from the catalog', async () => {
      const pool = fakePool(catalog());

      const result = await service.listTables(pool);

      expect(result).toEqual(TABLES);
      expect(pool.queries[0].text).toMatch(/sys\.objects/);
      expect(pool.queries[0].text).toMatch(/'U'\s*,\s*'V'/);
    });
  });

  describe('listColumns', () => {
    it('should pass schema and table as parameters, never in the SQL text', async () => {
      const pool = fakePool(catalog());

      await service.listColumns(pool, 'dbo', 'Logs');

      expect(pool.queries[0].inputs).toEqual({ tableSchema: 'dbo', tableName: 'Logs' });
      expect(pool.queries[0].text).not.toContain('Logs');
    });

    it('should convert max_length from bytes to characters', async () => {
      const pool = fakePool(catalog());

      const result = await service.listColumns(pool, 'dbo', 'Logs');
      const byName = Object.fromEntries(result.map((c) => [c.name, c]));

      expect(byName.Id).toEqual({ name: 'Id', sqlType: 'int', maxLength: null, nullable: false });
      expect(byName.TimeStamp.maxLength).toBeNull();
      expect(byName.Message.maxLength).toBe(-1);
      expect(byName.UserId.maxLength).toBe(128);
      expect(byName.ApplicationContext.maxLength).toBe(250);
      expect(byName.Code.maxLength).toBe(10);
      expect(byName.Payload.maxLength).toBe(-1);
    });

    it('should keep the column order of the table', async () => {
      const result = await service.listColumns(fakePool(catalog()), 'dbo', 'Logs');
      expect(result.map((c) => c.name)).toEqual(LOGS_COLUMNS.map((c) => c.name));
    });

    it('should reject a table that does not exist with a 400 on tableName', async () => {
      const error = await service
        .listColumns(fakePool(catalog()), 'dbo', 'NoExiste')
        .catch((e: unknown) => e);

      expect(fieldErrors(error)).toEqual(['tableName']);
    });
  });

  describe('listDistinctValues', () => {
    const distinctRows = [
      { value: 'Bra.Api', count: 10 },
      { value: null, count: 7 },
      { value: '', count: 3 },
    ];

    it('should return the top values with their count, keeping NULL as null', async () => {
      const pool = fakePool(catalog(() => distinctRows));

      const result = await service.listDistinctValues(pool, 'dbo', 'Logs', 'ApplicationContext');

      expect(result).toEqual([
        { value: 'Bra.Api', count: 10 },
        { value: null, count: 7 },
        { value: '', count: 3 },
      ]);
    });

    it('should build a TOP 50 query with escaped identifiers and nvarchar(200)', async () => {
      const pool = fakePool(catalog(() => distinctRows));

      await service.listDistinctValues(pool, 'dbo', 'Logs', 'ApplicationContext');

      const query = pool.queries[pool.queries.length - 1].text;
      expect(query).toMatch(/SELECT TOP 50/);
      expect(query).toContain('FROM [dbo].[Logs]');
      expect(query).toContain('CAST([ApplicationContext] AS nvarchar(200))');
      expect(query).toMatch(/COUNT\(\*\)/);
      expect(query).not.toMatch(/OFFSET|FETCH|TRY_CAST|STRING_AGG|FORMAT\(/);
    });

    it('should escape a closing bracket in the column name', async () => {
      const pool = fakePool(catalog(() => []));

      await service.listDistinctValues(pool, 'dbo', 'Logs', 'Weird]Name');

      expect(pool.queries[pool.queries.length - 1].text).toContain('[Weird]]Name]');
    });

    it('should convert counts to numbers', async () => {
      const pool = fakePool(catalog(() => [{ value: '3', count: '42' }]));

      const result = await service.listDistinctValues(pool, 'dbo', 'Logs', 'Level');

      expect(result).toEqual([{ value: '3', count: 42 }]);
    });

    it('should reject a column that does not exist without querying the table', async () => {
      const pool = fakePool(catalog());

      const error = await service
        .listDistinctValues(pool, 'dbo', 'Logs', 'NoExiste')
        .catch((e: unknown) => e);

      expect(fieldErrors(error)).toEqual(['column']);
      expect(pool.queries.every((q) => isColumnsQuery(q.text))).toBe(true);
    });

    it('should reject a table that does not exist', async () => {
      const error = await service
        .listDistinctValues(fakePool(catalog()), 'dbo', 'NoExiste', 'Level')
        .catch((e: unknown) => e);

      expect(fieldErrors(error)).toEqual(['tableName']);
    });

    it('should reject a column with a binary type', async () => {
      const error = await service
        .listDistinctValues(fakePool(catalog()), 'dbo', 'Logs', 'Payload')
        .catch((e: unknown) => e);

      expect(fieldErrors(error)).toEqual(['column']);
    });

    it('should match the column name case-insensitively like SQL Server', async () => {
      const pool = fakePool(catalog(() => []));

      await service.listDistinctValues(pool, 'dbo', 'Logs', 'applicationcontext');

      expect(pool.queries[pool.queries.length - 1].text).toContain('[ApplicationContext]');
    });
  });

  describe('permissions', () => {
    it('should convert a permission denied error into DataSourcePermissionError (403)', async () => {
      const pool = fakePool(catalog(() => driverErrors.selectDenied()));

      const error = await service
        .listDistinctValues(pool, 'dbo', 'Logs', 'Level')
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(DataSourcePermissionError);
      const body = (error as DataSourcePermissionError).getResponse();
      expect(body).toEqual(
        expect.objectContaining({ statusCode: 403, code: DATA_SOURCE_PERMISSION_DENIED }),
      );
      expect(JSON.stringify(body)).not.toContain('The SELECT permission was denied');
    });

    it('should let other driver errors through', async () => {
      const timeout = driverErrors.requestTimeout();
      const pool = fakePool(() => timeout);

      const error = await service.listTables(pool).catch((e: unknown) => e);

      expect(error).toBe(timeout);
    });
  });
});
