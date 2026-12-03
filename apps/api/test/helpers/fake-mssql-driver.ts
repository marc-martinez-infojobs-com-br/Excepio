import sql from 'mssql';
import type { MssqlDriver, MssqlPool } from '@datasource/connection/mssql-connection.factory';

export const PROBE_RESULT = { compatibilityLevel: 100, productVersion: '16.0.4325.4' };

export type QueryInputs = Record<string, unknown>;

/**
 * Responde a una consulta: filas o un error.
 * Recibe el texto SQL y los parámetros (request.input).
 */
export type QueryHandler = (text: string, inputs: QueryInputs) => Record<string, unknown>[] | Error;

export interface ExecutedQuery {
  text: string;
  inputs: QueryInputs;
}

const probeHandler: QueryHandler = () => [PROBE_RESULT];

/**
 * Pool simulado de mssql. Por defecto conecta y la consulta devuelve PROBE_RESULT.
 */
export class FakePool {
  connected = false;
  closed = false;
  closeCalls = 0;
  queries: ExecutedQuery[] = [];

  constructor(
    readonly config: sql.config,
    private readonly connectError: Error | null,
    private readonly handler: QueryHandler,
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
    const inputs: QueryInputs = {};
    const request = {
      input: (name: string, _type: unknown, value?: unknown) => {
        inputs[name] = value === undefined ? _type : value;
        return request;
      },
      query: async (text: string) => {
        this.queries.push({ text, inputs: { ...inputs } });
        const outcome = this.handler(text, inputs);
        if (outcome instanceof Error) throw outcome;
        return { recordset: outcome };
      },
    };
    return request;
  }
}

/**
 * Crea un pool simulado ya conectado, para probar servicios que reciben un pool.
 */
export function fakePool(handler: QueryHandler): FakePool & MssqlPool {
  const pool = new FakePool({} as sql.config, null, handler);
  pool.connected = true;
  return pool as unknown as FakePool & MssqlPool;
}

/**
 * Driver simulado: registra cada pool creado y permite programar errores.
 */
export class FakeMssqlDriver {
  pools: FakePool[] = [];
  private connectError: Error | null = null;
  private handler: QueryHandler = probeHandler;

  failConnect(error: Error): this {
    this.connectError = error;
    return this;
  }

  failQuery(error: Error): this {
    this.handler = () => error;
    return this;
  }

  onQuery(handler: QueryHandler): this {
    this.handler = handler;
    return this;
  }

  succeed(): this {
    this.connectError = null;
    this.handler = probeHandler;
    return this;
  }

  readonly driver: MssqlDriver = (config) => {
    const pool = new FakePool(config, this.connectError, this.handler);
    this.pools.push(pool);
    return pool as unknown as MssqlPool;
  };

  get lastPool(): FakePool {
    return this.pools[this.pools.length - 1];
  }
}

// Error de SQL Server con número (p. ej. 229 = permiso denegado)
function sqlServerError(message: string, number: number): sql.RequestError {
  const error = new sql.RequestError(message, 'EREQUEST');
  (error as unknown as { number: number }).number = number;
  return error;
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
  selectDenied: () =>
    sqlServerError(
      "The SELECT permission was denied on the object 'Logs', database 'EXCEPIO', schema 'dbo'.",
      229,
    ),
};
