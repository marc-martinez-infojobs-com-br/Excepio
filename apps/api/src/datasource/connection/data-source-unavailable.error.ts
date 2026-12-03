import { ServiceUnavailableException } from '@nestjs/common';
import sql from 'mssql';
import { DATA_SOURCE_UNAVAILABLE } from '@excepio/shared';
import type {
  DataSourceUnavailableErrorDto,
  DataSourceUnavailableReason,
} from '@excepio/shared';

// Mensajes saneados: nunca incluyen la contraseña ni el mensaje original del driver
const MESSAGES: Record<DataSourceUnavailableReason, string> = {
  LOGIN_FAILED:
    'Usuario o contraseña incorrectos, o el usuario no tiene acceso a la base de datos',
  TIMEOUT: 'La fuente de datos no ha respondido en 10 s',
  UNREACHABLE: 'No se puede conectar con el servidor (revisa el host y el puerto)',
  CERTIFICATE:
    'El certificado del servidor no es de confianza (si es autofirmado, activa trustServerCertificate)',
  UNKNOWN: 'No se ha podido acceder a la fuente de datos',
};

// Códigos de mssql/tedious que indican que no se llega al servidor
const UNREACHABLE_CODES = new Set(['ESOCKET', 'EINSTLOOKUP', 'ENOTOPEN', 'ECONNCLOSED']);

/**
 * Error 503 cuando una fuente de datos externa no es accesible.
 * Respuesta: { statusCode, error, code: 'DATA_SOURCE_UNAVAILABLE', reason, dataSourceName, message }
 */
export class DataSourceUnavailableError extends ServiceUnavailableException {
  readonly reason: DataSourceUnavailableReason;

  constructor(reason: DataSourceUnavailableReason, dataSourceName: string | null) {
    const body: DataSourceUnavailableErrorDto = {
      statusCode: 503,
      error: 'Service Unavailable',
      code: DATA_SOURCE_UNAVAILABLE,
      reason,
      dataSourceName,
      message: MESSAGES[reason],
    };
    super(body);
    this.reason = reason;
  }

  /**
   * Indica si el error viene del driver de SQL Server (conexión o consulta).
   */
  static isDriverError(error: unknown): error is sql.MSSQLError {
    return error instanceof sql.MSSQLError;
  }

  /**
   * Convierte un error del driver en un 503 con el motivo normalizado.
   */
  static fromDriverError(
    error: sql.MSSQLError,
    dataSourceName: string | null,
  ): DataSourceUnavailableError {
    return new DataSourceUnavailableError(reasonFor(error), dataSourceName);
  }
}

function reasonFor(error: sql.MSSQLError): DataSourceUnavailableReason {
  const code = error.code ?? (error.originalError as { code?: string } | undefined)?.code;

  if (code === 'ELOGIN') return 'LOGIN_FAILED';
  if (code === 'ETIMEOUT') return 'TIMEOUT';
  if (code && UNREACHABLE_CODES.has(code)) {
    return /certificate/i.test(error.message) ? 'CERTIFICATE' : 'UNREACHABLE';
  }
  return 'UNKNOWN';
}
