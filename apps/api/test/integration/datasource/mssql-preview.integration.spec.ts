import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomBytes } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { ExceptionSchema } from '@excepio/shared';
import type { ConnectionConfig, PreviewRequestDto } from '@excepio/shared';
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

// El tipo y la longitud los fija el servidor con la introspección
const ref = (column: string) => ({ column, sqlType: 'varchar', maxLength: null });

describe.skipIf(!connection)('SQL Server preview (MSSQL_TEST_URL)', () => {
  const config = connection as ConnectionConfig;
  let factory: MssqlConnectionFactory;
  let service: DataSourceService;

  const exceptionManager: PreviewRequestDto = {
    ...config,
    tableSchema: 'dbo',
    tableName: 'Exception_Manager',
    timezone: 'UTC',
    fieldMapping: {
      id: ref('Pk_id'),
      message: ref('MessageException'),
      createdAt: ref('PublicationDate'),
      level: ref('Fk_TypeId'),
      platform: ref('Fk_PortalId'),
      userId: ref('USERNAME'),
      url: ref('Url'),
      metadata: [ref('ClassName'), ref('MethodName'), ref('ObjectState')],
    },
    emptyValues: ['', '0'],
    levelValueMap: [
      { value: '3', levelId: 3 },
      { value: '5', levelId: 4 },
    ],
    platformValueMap: [{ value: '29', platformId: 1 }],
  };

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

  it('should return the 5 most recent rows of Exception_Manager as valid ExceptionDto', async () => {
    const { rows } = await service.preview(exceptionManager);

    expect(rows).toHaveLength(5);
    rows.forEach((row) => expect(ExceptionSchema.safeParse(row).success).toBe(true));
    // En init.sql los ids más altos son los más recientes
    expect(rows.map((r) => r.id)).toEqual(['100', '99', '98', '97', '96']);
    const dates = rows.map((r) => r.createdAt);
    expect([...dates].sort().reverse()).toEqual(dates);
  });

  it("should return USERNAME '0' as null", async () => {
    const { rows } = await service.preview(exceptionManager);
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));

    // USERNAME = '0' cuando id % 3 = 0
    expect(byId['99'].userId).toBeNull();
    expect(byId['96'].userId).toBeNull();
    expect(byId['100'].userId).toBe('usuario0');
  });

  it('should map levels and use the defaults for unmapped values', async () => {
    const { rows } = await service.preview(exceptionManager);
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));

    // Fk_TypeId = 3 cuando id % 4 = 0, si no 5; Fk_PortalId 3 (sin mapear) para 97
    expect(byId['100'].levelId).toBe(3);
    expect(byId['99'].levelId).toBe(4);
    expect(byId['97'].platformId).toBe(0);
  });

  it('should only keep non-empty metadata', async () => {
    const { rows } = await service.preview(exceptionManager);
    const row100 = rows.find((r) => r.id === '100');

    // ObjectState = '0' cuando id % 5 = 0
    expect(row100?.metadata).toEqual({ ClassName: 'PedidoController', MethodName: 'Listar' });
  });

  it('should convert dates from the source time zone', async () => {
    const utc = await service.preview(exceptionManager);
    const madrid = await service.preview({ ...exceptionManager, timezone: 'Europe/Madrid' });

    // Diciembre: Madrid es UTC+1
    const diffMs = Date.parse(utc.rows[0].createdAt) - Date.parse(madrid.rows[0].createdAt);
    expect(diffMs).toBe(60 * 60 * 1000);
  });

  it('should preview dbo.Logs with text levels and platforms', async () => {
    const { rows } = await service.preview({
      ...config,
      tableSchema: 'dbo',
      tableName: 'Logs',
      timezone: 'America/Sao_Paulo',
      fieldMapping: {
        id: ref('Id'),
        message: ref('Message'),
        createdAt: ref('TimeStamp'),
        level: ref('Level'),
        platform: ref('ApplicationContext'),
        stackTrace: ref('Exception'),
        url: ref('RequestPath'),
        metadata: [ref('MachineName'), ref('SourceContext')],
      },
      emptyValues: [''],
      levelValueMap: [
        { value: 'Error', levelId: 4 },
        { value: 'Fatal', levelId: 5 },
        { value: 'Warning', levelId: 3 },
      ],
      platformValueMap: [{ value: 'Bra.Api', platformId: 5 }],
    });

    expect(rows).toHaveLength(5);
    rows.forEach((row) => expect(ExceptionSchema.safeParse(row).success).toBe(true));
    expect(rows.every((r) => [2, 3, 4, 5].includes(r.levelId))).toBe(true);
  });
});
