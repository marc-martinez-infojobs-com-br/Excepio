import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomBytes } from 'crypto';
import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ConnectionConfig } from '@excepio/shared';
import {
  MssqlConnectionFactory,
  mssqlDriver,
} from '@datasource/connection/mssql-connection.factory';
import { DataSourceService } from '@datasource/data-source.service';
import { DataSourceMemoryRepository } from '@datasource/repository';
import { CredentialCipherService } from '@datasource/crypto/credential-cipher.service';
import { SqlServerIntrospectionService } from '@datasource/sqlserver/sqlserver-introspection.service';
import { mssqlTestConnection } from '@test/helpers/mssql-test-url';

// Contra la base EXCEPIO de docker/sqlserver/init.sql. Se salta si no hay MSSQL_TEST_URL.
const connection = mssqlTestConnection();

describe.skipIf(!connection)('SQL Server introspection (MSSQL_TEST_URL)', () => {
  const config = connection as ConnectionConfig;
  const logs = { tableSchema: 'dbo', tableName: 'Logs' };
  const exceptionManager = { tableSchema: 'dbo', tableName: 'Exception_Manager' };
  let factory: MssqlConnectionFactory;
  let service: DataSourceService;

  beforeAll(() => {
    const key = randomBytes(32).toString('base64');
    const cipher = new CredentialCipherService({
      get: (name: string) => (name === 'DATASOURCE_ENCRYPTION_KEY' ? key : undefined),
    } as ConfigService);
    factory = new MssqlConnectionFactory(mssqlDriver);
    service = new DataSourceService(
      new DataSourceMemoryRepository(),
      cipher,
      factory,
      new SqlServerIntrospectionService(),
    );
  });

  afterAll(async () => {
    await factory.onModuleDestroy();
  });

  it('should list dbo.Exception_Manager and dbo.Logs', async () => {
    const tables = await service.introspectTables(config);

    expect(tables).toEqual(
      expect.arrayContaining([
        { schema: 'dbo', name: 'Exception_Manager', type: 'TABLE' },
        { schema: 'dbo', name: 'Logs', type: 'TABLE' },
      ]),
    );
  });

  it('should return the columns of dbo.Logs with their types', async () => {
    const columns = await service.introspectColumns({ ...config, ...logs });
    const byName = Object.fromEntries(columns.map((c) => [c.name, c]));

    // Id + 17 columnas de docker/sqlserver/init.sql
    expect(columns).toHaveLength(18);
    expect(byName.Id).toEqual({ name: 'Id', sqlType: 'int', maxLength: null, nullable: false });
    expect(byName.Message).toEqual({
      name: 'Message',
      sqlType: 'nvarchar',
      maxLength: -1,
      nullable: true,
    });
    expect(byName.TimeStamp).toEqual(expect.objectContaining({ sqlType: 'datetime' }));
    expect(byName.ApplicationContext).toEqual(
      expect.objectContaining({ sqlType: 'varchar', maxLength: 250 }),
    );
    expect(byName.UserId).toEqual(expect.objectContaining({ sqlType: 'nvarchar', maxLength: 128 }));
  });

  it('should return NOT NULL columns for dbo.Exception_Manager', async () => {
    const columns = await service.introspectColumns({ ...config, ...exceptionManager });

    expect(columns.every((c) => !c.nullable)).toBe(true);
    expect(columns.find((c) => c.name === 'Fk_TypeId')).toEqual(
      expect.objectContaining({ sqlType: 'tinyint', maxLength: null }),
    );
    expect(columns.find((c) => c.name === 'PublicationDate')?.sqlType).toBe('smalldatetime');
  });

  it('should return the distinct values of ApplicationContext, including NULL and empty', async () => {
    const values = await service.introspectDistinctValues({
      ...config,
      ...logs,
      column: 'ApplicationContext',
    });

    expect(values).toHaveLength(10);
    expect(values.every((v) => v.count === 10)).toBe(true);
    expect(values.map((v) => v.value)).toEqual(expect.arrayContaining(['Bra.Api', '', null]));
  });

  it('should return the portal values of Exception_Manager, with 29 in 2 rows', async () => {
    const values = await service.introspectDistinctValues({
      ...config,
      ...exceptionManager,
      column: 'Fk_PortalId',
    });

    expect(values.map((v) => v.value).sort()).toEqual(['29', '3', '4', '40']);
    expect(values.find((v) => v.value === '29')?.count).toBe(2);
  });

  it('should work with an nvarchar(max) column', async () => {
    const values = await service.introspectDistinctValues({ ...config, ...logs, column: 'Level' });

    expect(values.map((v) => v.value)).toEqual(
      expect.arrayContaining(['Error', 'Warning', 'Information', 'Fatal', null]),
    );
  });

  it('should reject a table that does not exist', async () => {
    await expect(
      service.introspectColumns({ ...config, tableSchema: 'dbo', tableName: 'NoExiste' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should reject a column that does not exist', async () => {
    await expect(
      service.introspectDistinctValues({ ...config, ...logs, column: 'NoExiste' }),
    ).rejects.toThrow(BadRequestException);
  });
});
