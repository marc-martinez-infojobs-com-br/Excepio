import { ForbiddenException } from '@nestjs/common';
import sql from 'mssql';
import { DATA_SOURCE_PERMISSION_DENIED } from '@excepio/shared';
import type { DataSourcePermissionDeniedErrorDto } from '@excepio/shared';

// Errores de SQL Server por falta de permisos:
// 229/230 permiso denegado en objeto/columna, 262 en la base de datos,
// 297 usuario sin permiso, 300 permiso de servidor, 916 sin acceso a la base de datos
const PERMISSION_ERROR_NUMBERS = new Set([229, 230, 262, 297, 300, 916]);

const MESSAGE =
  'El usuario de la fuente no tiene permisos para leer el catálogo o la tabla. Puedes continuar con el mapeo manual.';

/**
 * Error 403 cuando el login de la fuente externa no tiene permisos (introspección).
 * Lleva code para distinguirlo del 403 por rol de Excepio.
 */
export class DataSourcePermissionError extends ForbiddenException {
  constructor(dataSourceName: string | null) {
    const body: DataSourcePermissionDeniedErrorDto = {
      statusCode: 403,
      error: 'Forbidden',
      code: DATA_SOURCE_PERMISSION_DENIED,
      dataSourceName,
      message: MESSAGE,
    };
    super(body);
  }

  static isPermissionError(error: unknown): boolean {
    return (
      error instanceof sql.RequestError &&
      typeof error.number === 'number' &&
      PERMISSION_ERROR_NUMBERS.has(error.number)
    );
  }
}
