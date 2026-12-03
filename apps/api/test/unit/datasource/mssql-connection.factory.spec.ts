import { describe, it, expect, beforeEach } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import { DATA_SOURCE_UNAVAILABLE } from '@excepio/shared';
import type { ConnectionConfig } from '@excepio/shared';
import {
  MssqlConnectionFactory,
  type SavedConnection,
} from '@datasource/connection/mssql-connection.factory';
import { DataSourceUnavailableError } from '@datasource/connection/data-source-unavailable.error';
import { FakeMssqlDriver, driverErrors } from '@test/helpers/fake-mssql-driver';

const PASSWORD = 'Sup3r-Secret!';

const connection: ConnectionConfig = {
  host: 'sql.example.test',
  port: 1433,
  database: 'EXCEPIO',
  username: 'reader',
  password: PASSWORD,
  encrypt: true,
  trustServerCertificate: false,
};

const saved = (overrides: Partial<SavedConnection> = {}): SavedConnection => ({
  ...connection,
  id: '550e8400-e29b-41d4-a716-446655440000',
  name: 'BRA – Logs',
  updatedAt: '2026-12-03T10:00:00.000Z',
  ...overrides,
});

const select1 = async () => 'ok';

async function catchError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Expected the promise to reject');
}

describe('MssqlConnectionFactory', () => {
  let fake: FakeMssqlDriver;
  let factory: MssqlConnectionFactory;

  beforeEach(() => {
    fake = new FakeMssqlDriver();
    factory = new MssqlConnectionFactory(fake.driver);
  });

  describe('driver configuration', () => {
    it('should map the connection and use 10 s timeouts', async () => {
      await factory.withTemporaryPool(connection, select1);

      expect(fake.lastPool.config).toEqual(
        expect.objectContaining({
          server: 'sql.example.test',
          port: 1433,
          database: 'EXCEPIO',
          user: 'reader',
          password: PASSWORD,
          connectionTimeout: 10_000,
          requestTimeout: 10_000,
          // useUTC: las fechas sin zona llegan con la hora local de la fuente en los campos UTC
          options: expect.objectContaining({
            encrypt: true,
            trustServerCertificate: false,
            useUTC: true,
          }),
        }),
      );
    });
  });

  describe('temporary pool (unsaved configuration)', () => {
    it('should return the callback result and close the pool', async () => {
      const result = await factory.withTemporaryPool(connection, select1);

      expect(result).toBe('ok');
      expect(fake.pools).toHaveLength(1);
      expect(fake.lastPool.closed).toBe(true);
    });

    it('should close the pool when the connection fails', async () => {
      fake.failConnect(driverErrors.login());

      await catchError(factory.withTemporaryPool(connection, select1));

      expect(fake.lastPool.closed).toBe(true);
    });

    it('should close the pool when the query fails', async () => {
      fake.failQuery(driverErrors.requestTimeout());

      await catchError(
        factory.withTemporaryPool(connection, async (pool) => pool.request().query('SELECT 1')),
      );

      expect(fake.lastPool.closed).toBe(true);
    });

    it('should never cache a temporary pool', async () => {
      await factory.withTemporaryPool(connection, select1);
      await factory.withTemporaryPool(connection, select1);

      expect(fake.pools).toHaveLength(2);
    });
  });

  describe('pool cache (saved source)', () => {
    it('should reuse the pool for the same id and updatedAt', async () => {
      await factory.withPool(saved(), select1);
      await factory.withPool(saved(), select1);

      expect(fake.pools).toHaveLength(1);
      expect(fake.lastPool.closed).toBe(false);
    });

    it('should share a single connection between concurrent calls', async () => {
      await Promise.all([factory.withPool(saved(), select1), factory.withPool(saved(), select1)]);

      expect(fake.pools).toHaveLength(1);
    });

    it('should replace and close the pool when updatedAt changes', async () => {
      await factory.withPool(saved(), select1);
      const first = fake.lastPool;

      await factory.withPool(saved({ updatedAt: '2026-12-03T11:00:00.000Z' }), select1);

      expect(fake.pools).toHaveLength(2);
      expect(first.closed).toBe(true);
      expect(fake.lastPool.closed).toBe(false);
    });

    it('should keep one pool per source', async () => {
      await factory.withPool(saved(), select1);
      await factory.withPool(saved({ id: '660e8400-e29b-41d4-a716-446655440000' }), select1);

      expect(fake.pools).toHaveLength(2);
      expect(fake.pools.every((pool) => !pool.closed)).toBe(true);
    });

    it('should not cache a pool that failed to connect', async () => {
      fake.failConnect(driverErrors.refused());
      await catchError(factory.withPool(saved(), select1));

      fake.succeed();
      await factory.withPool(saved(), select1);

      expect(fake.pools).toHaveLength(2);
      expect(fake.pools[0].closed).toBe(true);
      expect(fake.lastPool.closed).toBe(false);
    });

    it('should close the pool on release', async () => {
      await factory.withPool(saved(), select1);

      await factory.release(saved().id);

      expect(fake.lastPool.closed).toBe(true);
    });

    it('should create a new pool after release', async () => {
      await factory.withPool(saved(), select1);
      await factory.release(saved().id);

      await factory.withPool(saved(), select1);

      expect(fake.pools).toHaveLength(2);
    });

    it('should ignore release of an unknown source', async () => {
      await expect(factory.release('unknown')).resolves.toBeUndefined();
    });

    it('should close every pool on module destroy', async () => {
      await factory.withPool(saved(), select1);
      await factory.withPool(saved({ id: '660e8400-e29b-41d4-a716-446655440000' }), select1);

      await factory.onModuleDestroy();

      expect(fake.pools.every((pool) => pool.closed)).toBe(true);
    });
  });

  describe('error normalization', () => {
    const expectUnavailable = (error: unknown, reason: string, dataSourceName: string | null) => {
      expect(error).toBeInstanceOf(DataSourceUnavailableError);
      const http = error as DataSourceUnavailableError;
      expect(http.getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
      expect(http.getResponse()).toEqual(
        expect.objectContaining({
          statusCode: 503,
          code: DATA_SOURCE_UNAVAILABLE,
          reason,
          dataSourceName,
          message: expect.any(String),
        }),
      );
      return JSON.stringify(http.getResponse());
    };

    it('should convert a connection timeout into 503 TIMEOUT', async () => {
      fake.failConnect(driverErrors.connectTimeout());

      const error = await catchError(factory.withPool(saved(), select1));

      expectUnavailable(error, 'TIMEOUT', 'BRA – Logs');
    });

    it('should convert a request timeout into 503 TIMEOUT', async () => {
      fake.failQuery(driverErrors.requestTimeout());

      const error = await catchError(
        factory.withPool(saved(), async (pool) => pool.request().query('SELECT 1')),
      );

      expectUnavailable(error, 'TIMEOUT', 'BRA – Logs');
    });

    it('should convert bad credentials into 503 LOGIN_FAILED without the password', async () => {
      fake.failConnect(driverErrors.login());

      const error = await catchError(factory.withTemporaryPool(connection, select1));

      const body = expectUnavailable(error, 'LOGIN_FAILED', null);
      expect(body).not.toContain(PASSWORD);
      expect(String((error as Error).message)).not.toContain(PASSWORD);
    });

    it('should not expose the original driver message', async () => {
      fake.failConnect(driverErrors.login());

      const error = await catchError(factory.withTemporaryPool(connection, select1));

      const body = expectUnavailable(error, 'LOGIN_FAILED', null);
      expect(body).not.toContain('Login failed for user');
    });

    it('should convert a self-signed certificate error into 503 CERTIFICATE', async () => {
      fake.failConnect(driverErrors.selfSigned());

      const error = await catchError(factory.withTemporaryPool(connection, select1));

      expectUnavailable(error, 'CERTIFICATE', null);
    });

    it('should convert a refused connection into 503 UNREACHABLE', async () => {
      fake.failConnect(driverErrors.refused());

      const error = await catchError(factory.withTemporaryPool(connection, select1));

      expectUnavailable(error, 'UNREACHABLE', null);
    });

    it('should convert any other driver error into 503 UNKNOWN', async () => {
      fake.failConnect(driverErrors.unknown());

      const error = await catchError(factory.withTemporaryPool(connection, select1));

      expectUnavailable(error, 'UNKNOWN', null);
    });

    it('should rethrow errors that do not come from the driver', async () => {
      const bug = new TypeError('bug in the callback');

      const error = await catchError(
        factory.withTemporaryPool(connection, async () => {
          throw bug;
        }),
      );

      expect(error).toBe(bug);
    });
  });
});
