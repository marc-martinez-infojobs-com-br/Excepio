import type { ColumnInfo, ColumnRef, FieldMapping } from '@excepio/shared';
import { fieldErrorsException, type FieldError } from '@app/common/errors/field-errors';

/**
 * Comprueba el mapeo contra las columnas reales de la tabla (introspección).
 * Devuelve el mapeo con el nombre, tipo y longitud del catálogo, que es lo que se
 * usa para generar SQL: los identificadores nunca salen directamente de la petición.
 * Los errores llevan la ruta del campo (fieldMapping.<campo>.column o
 * fieldMapping.metadata.<i>.column). Las columnas inexistentes se devuelven tal cual.
 */
export function checkFieldMapping(
  mapping: FieldMapping,
  columns: ColumnInfo[],
): { mapping: FieldMapping; errors: FieldError[] } {
  // SQL Server no distingue mayúsculas en los nombres de columna
  const byName = new Map(columns.map((column) => [column.name.toLowerCase(), column]));
  const errors: FieldError[] = [];

  const resolve = (ref: ColumnRef, field: string): ColumnRef => {
    const column = byName.get(ref.column.toLowerCase());
    if (!column) {
      errors.push({ field: `fieldMapping.${field}.column`, message: 'La columna no existe en la tabla' });
      return ref;
    }
    return { column: column.name, sqlType: column.sqlType, maxLength: column.maxLength };
  };

  const optional = (ref: ColumnRef | undefined, field: string) =>
    ref ? resolve(ref, field) : undefined;

  const resolved: FieldMapping = {
    id: resolve(mapping.id, 'id'),
    message: resolve(mapping.message, 'message'),
    createdAt: resolve(mapping.createdAt, 'createdAt'),
    level: resolve(mapping.level, 'level'),
    platform: optional(mapping.platform, 'platform'),
    stackTrace: optional(mapping.stackTrace, 'stackTrace'),
    userId: optional(mapping.userId, 'userId'),
    url: optional(mapping.url, 'url'),
    userAgent: optional(mapping.userAgent, 'userAgent'),
    appVersion: optional(mapping.appVersion, 'appVersion'),
    metadata: mapping.metadata?.map((ref, index) => resolve(ref, `metadata.${index}`)),
  };

  return { mapping: resolved, errors };
}

/**
 * Como checkFieldMapping, pero lanza 400 si alguna columna no existe.
 * @throws BadRequestException con un error por columna inexistente
 */
export function resolveFieldMapping(mapping: FieldMapping, columns: ColumnInfo[]): FieldMapping {
  const result = checkFieldMapping(mapping, columns);
  if (result.errors.length > 0) {
    throw fieldErrorsException(result.errors);
  }
  return result.mapping;
}
