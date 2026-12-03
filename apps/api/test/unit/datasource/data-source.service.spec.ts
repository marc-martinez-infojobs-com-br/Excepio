import { describe, it, expect, beforeEach } from 'vitest';
import { randomBytes } from 'crypto';
import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { STATUS_ID } from '@excepio/shared';
import type { CreateDataSourceDto, UpdateDataSourceDto } from '@excepio/shared';
import { DataSourceService } from '@datasource/data-source.service';
import { DataSourceMemoryRepository } from '@datasource/repository';
import { CredentialCipherService } from '@datasource/crypto/credential-cipher.service';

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
    service = new DataSourceService(repository, cipher);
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
});
