import sql from 'mssql';
import type { MssqlDriver, MssqlPool } from '@datasource/connection/mssql-connection.factory';

export const PROBE_RESULT = { compatibilityLevel: 100, productVersion: '16.0.4325.4' };

type Outcome = { error: Error } | { recordset: Record<string, unknown>[] };

/**
 * Pool simulado de mssql. Por defecto conecta y la consulta devuelve PROBE_RESULT.
 */
export class FakePool {
  connected = false;
  closed = false;
  closeCalls = 0;
  queries: string[] = [];

  constructor(
    readonly config: sql.config,
    private readonly connectError: Error | null,
    private readonly queryOutcome: Outcome,
  ) {}

  async connect(): Promise<this> {
    if (this.connectError) throw this.connectError;
    this.connected = true;
    return this;
  }

  async close(): Promise<void> {
    this.closeCalls += 1;
    this.closed = true;
    this.connected = false;
  }

  request() {
    return {
      input: () => this.request(),
      query: async (text: string) => {
        this.queries.push(text);
        if ('error' in this.queryOutcome) throw this.queryOutcome.error;
        return { recordset: this.queryOutcome.recordset };
      },
    };
  }
}

/**
 * Driver simulado: registra cada pool creado y permite programar errores.
 */
export class FakeMssqlDriver {
  pools: FakePool[] = [];
  private connectError: Error | null = null;
  private queryOutcome: Outcome = { recordset: [PROBE_RESULT] };

  failConnect(error: Error): this {
    this.connectError = error;
    return this;
  }

  failQuery(error: Error): this {
    this.queryOutcome = { error };
    return this;
  }

  succeed(): this {
    this.connectError = null;
    this.queryOutcome = { recordset: [PROBE_RESULT] };
    return this;
  }

  readonly driver: MssqlDriver = (config) => {
    const pool = new FakePool(config, this.connectError, this.queryOutcome);
    this.pools.push(pool);
    return pool as unknown as MssqlPool;
  };

  get lastPool(): FakePool {
    return this.pools[this.pools.length - 1];
  }
}

// Errores reales del driver, con los códigos observados contra SQL Server 2022
export const driverErrors = {
  login: () => new sql.ConnectionError("Login failed for user 'sa'.", 'ELOGIN'),
  connectTimeout: () =>
    new sql.ConnectionError('Failed to connect to localhost:1433 in 10000ms', 'ETIMEOUT'),
  requestTimeout: () =>
    new sql.RequestError('Timeout: Request failed to complete in 10000ms', 'ETIMEOUT'),
  refused: () =>
    new sql.ConnectionError('Failed to connect to localhost:1 - Could not connect (sequence)', 'ESOCKET'),
  selfSigned: () =>
    new sql.ConnectionError('Failed to connect to localhost:1433 - self-signed certificate', 'ESOCKET'),
  unknown: () => new sql.ConnectionError('Something odd happened', 'EUNKNOWN'),
};
