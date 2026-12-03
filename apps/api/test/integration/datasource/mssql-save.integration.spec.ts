import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import type { ConnectionConfig, CreateDataSourceDto } from '@excepio/shared';
import {
  MssqlConnectionFactory,
  mssqlDriver,
} from '@datasource/connection/mssql-connection.factory';
import { DataSourceService } from '@datasource/data-source.service';
import { mssqlTestConnection } from '@test/helpers/mssql-test-url';
import { createDataSourceTestContext } from '@test/helpers/data-source-test-context';

// Validación al guardar contra la base EXCEPIO de docker/sqlserver/init.sql.
// Se salta si no hay MSSQL_TEST_URL.
const connection = mssqlTestConnection();

const ref = (column: string) => ({ column, sqlType: 'varchar', maxLength: null });

describe.skipIf(!connection)('SQL Server save validation (MSSQL_TEST_URL)', () => {
  let factory: MssqlConnectionFactory;
  let service: DataSourceService;

  const exceptionManager = (): CreateDataSourceDto => ({
    ...(connection as ConnectionConfig),
    name: 'BRA – Exception Manager',
    type: 'SQLSERVER',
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
      metadata: [ref('ClassName'), ref('MethodName')],
    },
    emptyValues: ['', '0'],
    levelValueMap: [
      { value: '3', levelId: 3 },
      { value: '5', levelId: 4 },
    ],
    // El portal 29 se añade a mano aunque solo tenga 2 filas
    platformValueMap: [{ value: '29', label: 'Portal 29', platformId: 1 }],
  });

  const fieldsOf = async (promise: Promise<unknown>) => {
    const error = await promise.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BadRequestException);
    return ((error as BadRequestException).getResponse() as { errors: { field: string }[] }).errors.map(
      (e) => e.field,
    );
  };

  beforeAll(() => {
    ({ service, connections: factory } = createDataSourceTestContext({ driver: mssqlDriver }));
  });

  afterAll(async () => {
    await factory.onModuleDestroy();
  });

  it('should save a valid mapping with the real column types', async () => {
    const saved = await service.create(exceptionManager());

    expect(saved.fieldMapping.level).toEqual({ column: 'Fk_TypeId', sqlType: 'tinyint', maxLength: null });
    expect(saved.fieldMapping.userId).toEqual({ column: 'USERNAME', sqlType: 'nvarchar', maxLength: 200 });
    expect(saved.fieldMapping.createdAt.sqlType).toBe('smalldatetime');
  });

  it('should reject an invented column', async () => {
    const dto = exceptionManager();
    dto.fieldMapping.message = ref('ColumnaInventada');

    expect(await fieldsOf(service.create(dto))).toEqual(['fieldMapping.message.column']);
  });

  it('should reject a level value out of range for tinyint', async () => {
    expect(
      await fieldsOf(service.create({ ...exceptionManager(), levelValueMap: [{ value: '256', levelId: 4 }] })),
    ).toEqual(['levelValueMap.0.value']);
  });

  it('should reject a wrong password on the password field', async () => {
    expect(
      await fieldsOf(service.create({ ...exceptionManager(), password: 'Wrong-Password-123' })),
    ).toEqual(['password']);
  });
});
