import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomBytes } from 'crypto';
import { ConfigService } from '@nestjs/config';
import type { ConnectionConfig } from '@excepio/shared';
import {
  MssqlConnectionFactory,
  mssqlDriver,
} from '@datasource/connection/mssql-connection.factory';
import { DataSourceUnavailableError } from '@datasource/connection/data-source-unavailable.error';
import { DataSourceService } from '@datasource/data-source.service';
import { DataSourceMemoryRepository } from '@datasource/repository';
import { CredentialCipherService } from '@datasource/crypto/credential-cipher.service';
import { SqlServerIntrospectionService } from '@datasource/sqlserver/sqlserver-introspection.service';
import { mssqlTestConnection } from '@test/helpers/mssql-test-url';

// Contra el contenedor de `pnpm db:mssql:up`. Se salta si no hay MSSQL_TEST_URL.
const connection = mssqlTestConnection();

describe.skipIf(!connection)('SQL Server connection (MSSQL_TEST_URL)', () => {
  const config = connection as ConnectionConfig;
  let factory: MssqlConnectionFactory;
  let service: DataSourceService;

  const reasonOf = async (promise: Promise<unknown>) => {
    const error = await promise.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DataSourceUnavailableError);
    return (error as DataSourceUnavailableError).getResponse() as { reason: string };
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

  it('should connect and return compatibility level 100', async () => {
    const result = await service.testConnection(config);

    expect(result.compatibilityLevel).toBe(100);
    expect(result.productVersion).toMatch(/^\d+\./);
  });

  it('should return LOGIN_FAILED with a wrong password and never include it', async () => {
    const wrong = 'Wrong-Password-123';

    const body = await reasonOf(service.testConnection({ ...config, password: wrong }));

    expect(body.reason).toBe('LOGIN_FAILED');
    expect(JSON.stringify(body)).not.toContain(wrong);
  });

  it('should return LOGIN_FAILED with a database that does not exist', async () => {
    const body = await reasonOf(service.testConnection({ ...config, database: 'NO_EXISTE' }));
    expect(body.reason).toBe('LOGIN_FAILED');
  });

  it('should return CERTIFICATE when the self-signed certificate is not trusted', async () => {
    const body = await reasonOf(
      service.testConnection({ ...config, encrypt: true, trustServerCertificate: false }),
    );
    expect(body.reason).toBe('CERTIFICATE');
  });

  it('should return UNREACHABLE when nothing listens on the port', async () => {
    const body = await reasonOf(service.testConnection({ ...config, port: 1 }));
    expect(body.reason).toBe('UNREACHABLE');
  });
});
