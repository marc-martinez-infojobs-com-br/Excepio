import { describe, it, expect } from 'vitest';
import { DataSourceType, Prisma } from '@prisma/client';

describe('Prisma Schema', () => {
  it('should have Status model with correct fields', () => {
    const fields = Prisma.StatusScalarFieldEnum;
    expect(fields).toHaveProperty('id');
    expect(fields).toHaveProperty('name');
  });

  it('should have Level model with correct fields', () => {
    const fields = Prisma.LevelScalarFieldEnum;
    expect(fields).toHaveProperty('id');
    expect(fields).toHaveProperty('name');
    expect(fields).toHaveProperty('order');
    expect(fields).toHaveProperty('statusId');
  });

  it('should have Platform model with correct fields', () => {
    const fields = Prisma.PlatformScalarFieldEnum;
    expect(fields).toHaveProperty('id');
    expect(fields).toHaveProperty('name');
    expect(fields).toHaveProperty('apiKey');
    expect(fields).toHaveProperty('statusId');
    expect(fields).toHaveProperty('createdAt');
  });

  it('should have Exception model with correct fields', () => {
    const fields = Prisma.ExceptionScalarFieldEnum;
    expect(fields).toHaveProperty('id');
    expect(fields).toHaveProperty('platformId');
    expect(fields).toHaveProperty('levelId');
    expect(fields).toHaveProperty('message');
    expect(fields).toHaveProperty('stackTrace');
    expect(fields).toHaveProperty('userId');
    expect(fields).toHaveProperty('url');
    expect(fields).toHaveProperty('userAgent');
    expect(fields).toHaveProperty('appVersion');
    expect(fields).toHaveProperty('metadata');
    expect(fields).toHaveProperty('createdAt');
  });

  it('should have DataSource model with correct fields', () => {
    const fields = Prisma.DataSourceScalarFieldEnum;
    const expected = [
      'id',
      'name',
      'type',
      'host',
      'port',
      'database',
      'username',
      'passwordEncrypted',
      'encrypt',
      'trustServerCertificate',
      'tableSchema',
      'tableName',
      'timezone',
      'fieldMapping',
      'emptyValues',
      'levelValueMap',
      'platformValueMap',
      'statusId',
      'lastCheckAt',
      'lastCheckOk',
      'lastCheckError',
      'createdAt',
      'updatedAt',
    ];
    expected.forEach((field) => expect(fields).toHaveProperty(field));
    expect(fields).not.toHaveProperty('password');
  });

  it('should have DataSourceType enum with SQLSERVER', () => {
    expect(DataSourceType).toEqual({ SQLSERVER: 'SQLSERVER' });
  });

  it('should NOT have Project model', () => {
    expect(Prisma).not.toHaveProperty('ProjectScalarFieldEnum');
  });

  it('should NOT have projectId in Exception model', () => {
    const fields = Prisma.ExceptionScalarFieldEnum;
    expect(fields).not.toHaveProperty('projectId');
  });
});
