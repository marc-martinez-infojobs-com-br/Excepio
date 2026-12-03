import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import sql from 'mssql';
import type { ConnectionConfig } from '@excepio/shared';
import { DataSourceUnavailableError } from '@datasource/connection/data-source-unavailable.error';

/** Parte del ConnectionPool de mssql que usa la API (permite simularlo en tests). */
export type MssqlPool = Pick<sql.ConnectionPool, 'connect' | 'close' | 'request'>;

/** Crea un pool sin conectar. */
export type MssqlDriver = (config: sql.config) => MssqlPool;

export const MSSQL_DRIVER = 'MSSQL_DRIVER';

export const mssqlDriver: MssqlDriver = (config) => new sql.ConnectionPool(config);

/** Conexión de una fuente guardada. updatedAt forma parte de la clave del pool. */
export type SavedConnection = ConnectionConfig & {
  id: string;
  name: string;
  updatedAt: string;
};

const TIMEOUT_MS = 10_000;

function toDriverConfig(connection: ConnectionConfig): sql.config {
  return {
    server: connection.host,
    port: connection.port,
    database: connection.database,
    user: connection.username,
    password: connection.password,
    connectionTimeout: TIMEOUT_MS,
    requestTimeout: TIMEOUT_MS,
    options: {
      encrypt: connection.encrypt,
      trustServerCertificate: connection.trustServerCertificate,
      appName: 'Excepio',
      // Las fechas sin zona (datetime, smalldatetime...) llegan con la hora guardada
      // en los campos UTC del Date; localTimeToUtc aplica después la zona de la fuente
      useUTC: true,
    },
    pool: { min: 0, max: 5, idleTimeoutMillis: 30_000 },
  };
}

async function closeQuietly(pool: Promise<MssqlPool>): Promise<void> {
  try {
    await (await pool).close();
  } catch {
    // Un pool que no llegó a conectar ya se cerró al fallar
  }
}

/**
 * Ejecuta fn convirtiendo los errores del driver en DataSourceUnavailableError (503).
 * El resto de errores se relanzan tal cual.
 */
async function runNormalized<T>(dataSourceName: string | null, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (DataSourceUnavailableError.isDriverError(error)) {
      throw DataSourceUnavailableError.fromDriverError(error, dataSourceName);
    }
    throw error;
  }
}

/**
 * Conexiones a SQL Server (spec §5.7).
 * - Fuentes guardadas: un pool por fuente con clave id + updatedAt. Se cierra al
 *   actualizar o borrar la fuente (release) y al parar la API.
 * - Configuraciones sin guardar: pool temporal que se cierra al terminar.
 * - connectionTimeout y requestTimeout de 10 s.
 */
@Injectable()
export class MssqlConnectionFactory implements OnModuleDestroy {
  private readonly pools = new Map<string, { key: string; pool: Promise<MssqlPool> }>();

  constructor(@Inject(MSSQL_DRIVER) private readonly driver: MssqlDriver) {}

  /**
   * Ejecuta fn con el pool de una fuente guardada (lo crea si hace falta).
   */
  async withPool<T>(source: SavedConnection, fn: (pool: MssqlPool) => Promise<T>): Promise<T> {
    return runNormalized(source.name, async () => fn(await this.getPool(source)));
  }

  /**
   * Ejecuta fn con un pool temporal que se cierra siempre al terminar.
   */
  async withTemporaryPool<T>(
    connection: ConnectionConfig,
    fn: (pool: MssqlPool) => Promise<T>,
    dataSourceName: string | null = null,
  ): Promise<T> {
    const pool = this.driver(toDriverConfig(connection));
    try {
      return await runNormalized(dataSourceName, async () => {
        await pool.connect();
        return fn(pool);
      });
    } finally {
      await pool.close().catch(() => undefined);
    }
  }

  /**
   * Cierra el pool de una fuente (al actualizarla o borrarla).
   */
  async release(id: string): Promise<void> {
    const entry = this.pools.get(id);
    if (!entry) return;
    this.pools.delete(id);
    await closeQuietly(entry.pool);
  }

  async onModuleDestroy(): Promise<void> {
    const entries = Array.from(this.pools.values());
    this.pools.clear();
    await Promise.all(entries.map((entry) => closeQuietly(entry.pool)));
  }

  private async getPool(source: SavedConnection): Promise<MssqlPool> {
    const key = `${source.id}:${source.updatedAt}`;
    const existing = this.pools.get(source.id);
    if (existing?.key === key) {
      return existing.pool;
    }

    const pool = this.driver(toDriverConfig(source));
    const connecting: Promise<MssqlPool> = pool.connect().then(
      () => pool,
      async (error: unknown) => {
        // No se guarda un pool que no ha conectado: la siguiente petición lo reintenta
        if (this.pools.get(source.id)?.pool === connecting) {
          this.pools.delete(source.id);
        }
        await pool.close().catch(() => undefined);
        throw error;
      },
    );

    // Se registra antes de cualquier await para que las peticiones simultáneas lo compartan
    this.pools.set(source.id, { key, pool: connecting });
    if (existing) {
      await closeQuietly(existing.pool);
    }
    return connecting;
  }
}
