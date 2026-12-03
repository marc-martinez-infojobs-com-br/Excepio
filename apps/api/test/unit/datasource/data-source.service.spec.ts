import { describe, it, expect, beforeEach } from 'vitest';
import { randomBytes } from 'crypto';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { STATUS_ID } from '@excepio/shared';
import type { CreateDataSourceDto, UpdateDataSourceDto } from '@excepio/shared';
import { DataSourceService } from '@datasource/data-source.service';
import { DataSourceMemoryRepository } from '@datasource/repository';
import { CredentialCipherService } from '@datasource/crypto/credential-cipher.service';
import { MssqlConnectionFactory } from '@datasource/connection/mssql-connection.factory';
import { DataSourceUnavailableError } from '@datasource/connection/data-source-unavailable.error';
import { FakeMssqlDriver, PROBE_RESULT, driverErrors } from '@test/helpers/fake-mssql-driver';
import { SqlServerIntrospectionService } from '@datasource/sqlserver/sqlserver-introspection.service';
import { DataSourcePermissionError } from '@datasource/sqlserver/data-source-permission.error';

const PASSWORD = 'Sup3r-Secret!';
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

const createDto: CreateDataSourceDto = {
  name: 'BRA – Exception Manager',
  type: 'SQLSERVER',
  host: 'localhost',
  port: 1433,
  database: 'EXCEPIO',
  username: 'sa',
  password: PASSWORD,
  encrypt: true,
  trustServerCertificate: true,
  tableSchema: 'dbo',
  tableName: 'Exception_Manager',
  timezone: 'Europe/Madrid',
  fieldMapping: {
    id: { column: 'Pk_id', sqlType: 'int', maxLength: null },
    message: { column: 'MessageException', sqlType: 'varchar', maxLength: 500 },
    createdAt: { column: 'PublicationDate', sqlType: 'smalldatetime', maxLength: null },
    level: { column: 'Fk_TypeId', sqlType: 'tinyint', maxLength: null },
    metadata: [{ column: 'ClassName', sqlType: 'varchar', maxLength: 255 }],
  },
  emptyValues: ['', '0'],
  levelValueMap: [{ value: '5', label: 'Error', levelId: 4 }],
  platformValueMap: [{ value: '29', platformId: 1 }],
};

const { password: _password, ...updateWithoutPassword } = createDto;

describe('DataSourceService', () => {
  let service: DataSourceService;
  let repository: DataSourceMemoryRepository;
  let cipher: CredentialCipherService;
  let fake: FakeMssqlDriver;

  // Comprueba que en la respuesta no aparece la contraseña de ninguna forma
  const expectNoPassword = (value: unknown) => {
    const json = JSON.stringify(value);
    expect(json).not.toContain(PASSWORD);
    expect(json).not.toContain('passwordEncrypted');
    expect(json).not.toMatch(/"password"/);
    expect(json).not.toMatch(/v1:[^"]+:[^"]+:/);
  };

  beforeEach(() => {
    const key = randomBytes(32).toString('base64');
    cipher = new CredentialCipherService({
      get: (name: string) => (name === 'DATASOURCE_ENCRYPTION_KEY' ? key : undefined),
    } as ConfigService);
    repository = new DataSourceMemoryRepository();
    fake = new FakeMssqlDriver();
    service = new DataSourceService(
      repository,
      cipher,
      new MssqlConnectionFactory(fake.driver),
      new SqlServerIntrospectionService(),
    );
  });

  describe('create', () => {
    it('Given_ValidDto_When_Create_Then_StoresEncryptedPassword', async () => {
      const result = await service.create(createDto);

      const stored = await repository.findById(result.id);
      expect(stored?.passwordEncrypted).toMatch(/^v1:/);
      expect(stored?.passwordEncrypted).not.toContain(PASSWORD);
      expect(cipher.decrypt(stored!.passwordEncrypted)).toBe(PASSWORD);
    });

    it('Given_ValidDto_When_Create_Then_ReturnsActiveSourceWithoutPassword', async () => {
      const result = await service.create(createDto);

      expect(result).toEqual(
        expect.objectContaining({
          name: createDto.name,
          host: createDto.host,
          tableName: createDto.tableName,
          timezone: 'Europe/Madrid',
          fieldMapping: createDto.fieldMapping,
          levelValueMap: createDto.levelValueMap,
          hasPassword: true,
          statusId: STATUS_ID.ACTIVE,
          lastCheckAt: null,
          lastCheckOk: null,
          lastCheckError: null,
        }),
      );
      expectNoPassword(result);
    });
  });

  describe('findAll', () => {
    it('Given_ActiveAndDeletedSources_When_FindAll_Then_ReturnsAllWithoutPassword', async () => {
      const first = await service.create(createDto);
      await service.create({ ...createDto, name: 'BRA – Logs', tableName: 'Logs' });
      await service.delete(first.id);

      const result = await service.findAll();

      expect(result).toHaveLength(2);
      expect(result.map((source) => source.statusId).sort()).toEqual([
        STATUS_ID.ACTIVE,
        STATUS_ID.DELETED,
      ]);
      expectNoPassword(result);
    });

    it('Given_NoSources_When_FindAll_Then_ReturnsEmptyArray', async () => {
      expect(await service.findAll()).toEqual([]);
    });
  });

  describe('findById', () => {
    it('Given_ExistingId_When_FindById_Then_ReturnsSourceWithoutPassword', async () => {
      const created = await service.create(createDto);

      const result = await service.findById(created.id);

      expect(result.id).toBe(created.id);
      expect(result.hasPassword).toBe(true);
      expectNoPassword(result);
    });

    it('Given_UnknownId_When_FindById_Then_ThrowsNotFound', async () => {
      await expect(service.findById(UNKNOWN_ID)).rejects.toThrow(NotFoundException);
    });

    it('Given_DeletedId_When_FindById_Then_ThrowsNotFound', async () => {
      const created = await service.create(createDto);
      await service.delete(created.id);

      await expect(service.findById(created.id)).rejects.toThrow(NotFoundException);
    });
  });

  describe('update', () => {
    it('Given_NoPassword_When_Update_Then_KeepsStoredPassword', async () => {
      const created = await service.create(createDto);
      const before = (await repository.findById(created.id))!.passwordEncrypted;

      const result = await service.update(created.id, {
        ...updateWithoutPassword,
        name: 'Renombrada',
      });

      const after = (await repository.findById(created.id))!.passwordEncrypted;
      expect(result.name).toBe('Renombrada');
      expect(result.hasPassword).toBe(true);
      expect(after).toBe(before);
      expect(cipher.decrypt(after)).toBe(PASSWORD);
      expectNoPassword(result);
    });

    it('Given_NewPassword_When_Update_Then_StoresNewEncryptedPassword', async () => {
      const created = await service.create(createDto);
      const dto: UpdateDataSourceDto = { ...updateWithoutPassword, password: 'New-Secret-2' };

      const result = await service.update(created.id, dto);

      const stored = (await repository.findById(created.id))!.passwordEncrypted;
      expect(cipher.decrypt(stored)).toBe('New-Secret-2');
      expect(JSON.stringify(result)).not.toContain('New-Secret-2');
    });

    it('Given_UnknownId_When_Update_Then_ThrowsNotFound', async () => {
      await expect(service.update(UNKNOWN_ID, updateWithoutPassword)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('Given_DeletedId_When_Update_Then_ThrowsNotFound', async () => {
      const created = await service.create(createDto);
      await service.delete(created.id);

      await expect(service.update(created.id, updateWithoutPassword)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('delete', () => {
    it('Given_ExistingId_When_Delete_Then_MarksAsDeleted', async () => {
      const created = await service.create(createDto);

      const result = await service.delete(created.id);

      expect(result.statusId).toBe(STATUS_ID.DELETED);
      expectNoPassword(result);
    });

    it('Given_UnknownId_When_Delete_Then_ThrowsNotFound', async () => {
      await expect(service.delete(UNKNOWN_ID)).rejects.toThrow(NotFoundException);
    });
  });

  describe('activate', () => {
    it('Given_DeletedSource_When_Activate_Then_MarksAsActive', async () => {
      const created = await service.create(createDto);
      await service.delete(created.id);

      const result = await service.activate(created.id);

      expect(result.statusId).toBe(STATUS_ID.ACTIVE);
      expect((await service.findById(created.id)).statusId).toBe(STATUS_ID.ACTIVE);
      expectNoPassword(result);
    });

    it('Given_UnknownId_When_Activate_Then_ThrowsNotFound', async () => {
      await expect(service.activate(UNKNOWN_ID)).rejects.toThrow(NotFoundException);
    });
  });

  describe('testConnection (unsaved configuration)', () => {
    const { host, port, database, username, password, encrypt, trustServerCertificate } =
      createDto;
    const connection = { host, port, database, username, password, encrypt, trustServerCertificate };

    it('Given_ReachableServer_When_TestConnection_Then_ReturnsCompatibilityLevel', async () => {
      const result = await service.testConnection(connection);

      expect(result).toEqual(PROBE_RESULT);
      expect(fake.lastPool.config.password).toBe(PASSWORD);
      expect(fake.lastPool.closed).toBe(true);
    });

    it('Given_DataSourceIdWithoutPassword_When_TestConnection_Then_UsesStoredPassword', async () => {
      const created = await service.create(createDto);
      const { password: _p, ...withoutPassword } = connection;

      await service.testConnection({ ...withoutPassword, dataSourceId: created.id });

      const testPool = fake.lastPool;
      expect(testPool.config.password).toBe(PASSWORD);
      expect(testPool.closed).toBe(true);
    });

    it('Given_DataSourceIdAndNewPassword_When_TestConnection_Then_UsesNewPassword', async () => {
      const created = await service.create(createDto);

      await service.testConnection({ ...connection, password: 'Other', dataSourceId: created.id });

      expect(fake.lastPool.config.password).toBe('Other');
    });

    it('Given_UnknownDataSourceId_When_TestConnection_Then_ThrowsNotFound', async () => {
      const { password: _p, ...withoutPassword } = connection;

      await expect(
        service.testConnection({ ...withoutPassword, dataSourceId: UNKNOWN_ID }),
      ).rejects.toThrow(NotFoundException);
    });

    it('Given_BadCredentials_When_TestConnection_Then_Throws503WithoutPassword', async () => {
      fake.failConnect(driverErrors.login());

      const error = await service.testConnection(connection).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(DataSourceUnavailableError);
      expect(JSON.stringify((error as DataSourceUnavailableError).getResponse())).not.toContain(
        PASSWORD,
      );
    });

    it('Given_TestConnection_When_Done_Then_DoesNotChangeSavedSources', async () => {
      const created = await service.create(createDto);

      await service.testConnection({ ...connection, dataSourceId: created.id });

      expect((await service.findById(created.id)).lastCheckAt).toBeNull();
    });
  });

  describe('test (saved source)', () => {
    it('Given_ReachableServer_When_Test_Then_ReturnsResultAndStoresSuccessfulCheck', async () => {
      const created = await service.create(createDto);

      const result = await service.test(created.id);

      const after = await service.findById(created.id);
      expect(result).toEqual(PROBE_RESULT);
      expect(fake.lastPool.config.password).toBe(PASSWORD);
      expect(after.lastCheckOk).toBe(true);
      expect(after.lastCheckError).toBeNull();
      expect(after.lastCheckAt).not.toBeNull();
    });

    it('Given_BadCredentials_When_Test_Then_Throws503AndStoresFailedCheck', async () => {
      const created = await service.create(createDto);
      fake.failConnect(driverErrors.login());

      const error = await service.test(created.id).catch((e: unknown) => e);

      const after = await service.findById(created.id);
      expect(error).toBeInstanceOf(DataSourceUnavailableError);
      expect((error as DataSourceUnavailableError).getResponse()).toEqual(
        expect.objectContaining({ reason: 'LOGIN_FAILED', dataSourceName: createDto.name }),
      );
      expect(after.lastCheckOk).toBe(false);
      expect(after.lastCheckError).toEqual(expect.any(String));
      expect(after.lastCheckError).not.toContain(PASSWORD);
      expect(after.lastCheckError).not.toContain('Login failed for user');
    });

    it('Given_FailedCheck_When_TestSucceeds_Then_ClearsTheError', async () => {
      const created = await service.create(createDto);
      fake.failConnect(driverErrors.refused());
      await service.test(created.id).catch(() => undefined);

      fake.succeed();
      await service.test(created.id);

      const after = await service.findById(created.id);
      expect(after.lastCheckOk).toBe(true);
      expect(after.lastCheckError).toBeNull();
    });

    it('Given_TwoTests_When_Test_Then_ReusesThePool', async () => {
      const created = await service.create(createDto);

      await service.test(created.id);
      await service.test(created.id);

      expect(fake.pools).toHaveLength(1);
      expect((await service.findById(created.id)).updatedAt).toBe(created.updatedAt);
    });

    it('Given_UnknownId_When_Test_Then_ThrowsNotFound', async () => {
      await expect(service.test(UNKNOWN_ID)).rejects.toThrow(NotFoundException);
    });

    it('Given_DeletedId_When_Test_Then_ThrowsNotFound', async () => {
      const created = await service.create(createDto);
      await service.delete(created.id);

      await expect(service.test(created.id)).rejects.toThrow(NotFoundException);
    });
  });

  describe('introspection', () => {
    const { host, port, database, username, password, encrypt, trustServerCertificate } =
      createDto;
    const connection = { host, port, database, username, password, encrypt, trustServerCertificate };
    const table = { tableSchema: 'dbo', tableName: 'Exception_Manager' };

    const COLUMNS = [
      { name: 'Pk_id', sqlType: 'int', maxLength: 4, nullable: false },
      { name: 'Fk_TypeId', sqlType: 'tinyint', maxLength: 1, nullable: false },
    ];

    beforeEach(() => {
      fake.onQuery((text, inputs) => {
        if (text.includes('sys.columns')) {
          return inputs.tableName === 'Exception_Manager' ? COLUMNS : [];
        }
        if (text.includes('sys.objects')) {
          return [{ schema: 'dbo', name: 'Exception_Manager', type: 'TABLE' }];
        }
        return [
          { value: '5', count: 75 },
          { value: '3', count: 25 },
        ];
      });
    });

    it('Given_UnsavedConfig_When_IntrospectTables_Then_UsesTemporaryPool', async () => {
      const result = await service.introspectTables(connection);

      expect(result).toEqual([{ schema: 'dbo', name: 'Exception_Manager', type: 'TABLE' }]);
      expect(fake.lastPool.closed).toBe(true);
    });

    it('Given_DataSourceIdWithoutPassword_When_IntrospectColumns_Then_UsesStoredPassword', async () => {
      const created = await service.create(createDto);
      const { password: _p, ...withoutPassword } = connection;

      const result = await service.introspectColumns({
        ...withoutPassword,
        ...table,
        dataSourceId: created.id,
      });

      expect(result.map((c) => c.name)).toEqual(['Pk_id', 'Fk_TypeId']);
      expect(fake.lastPool.config.password).toBe(PASSWORD);
    });

    it('Given_ValidColumn_When_IntrospectDistinctValues_Then_ReturnsValuesWithCount', async () => {
      const result = await service.introspectDistinctValues({
        ...connection,
        ...table,
        column: 'Fk_TypeId',
      });

      expect(result).toEqual([
        { value: '5', count: 75 },
        { value: '3', count: 25 },
      ]);
    });

    it('Given_UnknownDataSourceId_When_IntrospectTables_Then_ThrowsNotFound', async () => {
      const { password: _p, ...withoutPassword } = connection;

      await expect(
        service.introspectTables({ ...withoutPassword, dataSourceId: UNKNOWN_ID }),
      ).rejects.toThrow(NotFoundException);
    });

    it('Given_PermissionDenied_When_IntrospectWithSavedSource_Then_ThrowsPermissionErrorWithName', async () => {
      const created = await service.create(createDto);
      fake.failQuery(driverErrors.selectDenied());

      const error = await service
        .introspectTables({ ...connection, dataSourceId: created.id })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(DataSourcePermissionError);
      expect((error as DataSourcePermissionError).getResponse()).toEqual(
        expect.objectContaining({ dataSourceName: createDto.name }),
      );
    });

    it('Given_BadCredentials_When_Introspect_Then_Throws503', async () => {
      fake.failConnect(driverErrors.login());

      await expect(service.introspectTables(connection)).rejects.toThrow(
        DataSourceUnavailableError,
      );
    });
  });

  describe('preview', () => {
    const { password: _p, name: _n, type: _t, ...previewBody } = createDto;
    const preview = { ...previewBody, password: PASSWORD };

    const COLUMNS = [
      { name: 'Pk_id', sqlType: 'int', maxLength: 4, nullable: false },
      { name: 'MessageException', sqlType: 'varchar', maxLength: 500, nullable: false },
      { name: 'PublicationDate', sqlType: 'smalldatetime', maxLength: 4, nullable: false },
      { name: 'Fk_TypeId', sqlType: 'tinyint', maxLength: 1, nullable: false },
      { name: 'ClassName', sqlType: 'varchar', maxLength: 255, nullable: false },
    ];

    const ROWS = [
      {
        Pk_id: 100,
        MessageException: 'Timeout expired',
        PublicationDate: new Date('2026-07-01T10:00:00.000Z'),
        Fk_TypeId: 5,
        ClassName: 'PedidoController',
      },
      {
        Pk_id: 99,
        MessageException: 'Input string was not in a correct format.',
        PublicationDate: new Date('2026-07-01T09:00:00.000Z'),
        Fk_TypeId: 9,
        ClassName: '0',
      },
    ];

    beforeEach(() => {
      fake.onQuery((text, inputs) => {
        if (text.includes('sys.columns')) {
          return inputs.tableName === 'Exception_Manager' ? COLUMNS : [];
        }
        if (text.startsWith('SELECT TOP 5')) return ROWS;
        return new Error(`Unexpected query: ${text}`);
      });
    });

    it('Given_ValidMapping_When_Preview_Then_ReturnsMappedRows', async () => {
      const result = await service.preview(preview);

      expect(result.rows).toEqual([
        expect.objectContaining({
          id: '100',
          levelId: 4,
          platformId: 0,
          // Europe/Madrid en verano: UTC+2
          createdAt: '2026-07-01T08:00:00.000Z',
          metadata: { ClassName: 'PedidoController' },
        }),
        expect.objectContaining({ id: '99', levelId: 2, metadata: null }),
      ]);
      expect(fake.lastPool.closed).toBe(true);
    });

    it('Given_DataSourceIdWithoutPassword_When_Preview_Then_UsesStoredPassword', async () => {
      const created = await service.create(createDto);
      const { password: _omit, ...withoutPassword } = preview;

      await service.preview({ ...withoutPassword, dataSourceId: created.id });

      expect(fake.lastPool.config.password).toBe(PASSWORD);
    });

    it('Given_UnknownColumn_When_Preview_Then_Throws400WithoutQueryingTheTable', async () => {
      const error = await service
        .preview({
          ...preview,
          fieldMapping: {
            ...preview.fieldMapping,
            message: { column: 'NoExiste', sqlType: 'varchar', maxLength: 10 },
          },
        })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(BadRequestException);
      const body = (error as BadRequestException).getResponse() as { errors: { field: string }[] };
      expect(body.errors.map((e) => e.field)).toEqual(['fieldMapping.message.column']);
      expect(fake.lastPool.queries.some((q) => q.text.startsWith('SELECT TOP 5'))).toBe(false);
    });

    it('Given_UnknownTable_When_Preview_Then_Throws400OnTableName', async () => {
      const error = await service
        .preview({ ...preview, tableName: 'NoExiste' })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(BadRequestException);
    });
  });

  describe('pool release', () => {
    it('Given_OpenPool_When_Update_Then_ClosesThePool', async () => {
      const created = await service.create(createDto);
      await service.test(created.id);

      await service.update(created.id, updateWithoutPassword);

      expect(fake.lastPool.closed).toBe(true);
    });

    it('Given_OpenPool_When_Delete_Then_ClosesThePool', async () => {
      const created = await service.create(createDto);
      await service.test(created.id);

      await service.delete(created.id);

      expect(fake.lastPool.closed).toBe(true);
    });
  });
});
