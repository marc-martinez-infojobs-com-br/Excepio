import type { ColumnRef } from '@excepio/shared';

export type ValueCheck = { ok: true; canonical: string } | { ok: false; message: string };

const INTEGER_RANGES: Record<string, [bigint, bigint]> = {
  tinyint: [0n, 255n],
  smallint: [-32768n, 32767n],
  int: [-2147483648n, 2147483647n],
  bigint: [-9223372036854775808n, 9223372036854775807n],
};

const DECIMAL_TYPES = new Set(['decimal', 'numeric', 'float', 'real', 'money', 'smallmoney']);
const TEXT_TYPES = new Set(['char', 'varchar', 'nchar', 'nvarchar', 'text', 'ntext']);

const INTEGER_RE = /^-?\d+$/;
const DECIMAL_RE = /^-?\d+(\.\d+)?$/;
const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Indica si una columna de este tipo admite mapeo de valores (nivel y plataforma).
 */
export function supportsValueMapping(sqlType: string): boolean {
  return (
    sqlType in INTEGER_RANGES ||
    sqlType === 'bit' ||
    DECIMAL_TYPES.has(sqlType) ||
    TEXT_TYPES.has(sqlType) ||
    sqlType === 'uniqueidentifier'
  );
}

/**
 * Comprueba que un valor del mapeo es compatible con el tipo de su columna y
 * devuelve su forma canónica, la misma que produce el driver al leer la fila
 * (p. ej. '05' → '5' en int, '1' → 'true' en bit). Así el row mapper y los
 * filtros comparan siempre el mismo valor.
 */
export function checkValueForColumn(value: string, column: ColumnRef): ValueCheck {
  const { sqlType, maxLength } = column;

  const range = INTEGER_RANGES[sqlType];
  if (range) {
    if (!INTEGER_RE.test(value)) return { ok: false, message: `Debe ser un número entero (${sqlType})` };
    const number = BigInt(value);
    if (number < range[0] || number > range[1]) {
      return { ok: false, message: `Fuera del rango de ${sqlType} (${range[0]} a ${range[1]})` };
    }
    return { ok: true, canonical: number.toString() };
  }

  if (sqlType === 'bit') {
    const normalized = value.toLowerCase();
    if (normalized === '1' || normalized === 'true') return { ok: true, canonical: 'true' };
    if (normalized === '0' || normalized === 'false') return { ok: true, canonical: 'false' };
    return { ok: false, message: 'Debe ser 0 o 1 (bit)' };
  }

  if (DECIMAL_TYPES.has(sqlType)) {
    if (!DECIMAL_RE.test(value)) return { ok: false, message: `Debe ser un número (${sqlType})` };
    return { ok: true, canonical: String(Number(value)) };
  }

  if (TEXT_TYPES.has(sqlType)) {
    if (maxLength !== null && maxLength !== -1 && value.length > maxLength) {
      return { ok: false, message: `Supera la longitud de la columna (${maxLength} caracteres)` };
    }
    return { ok: true, canonical: value };
  }

  if (sqlType === 'uniqueidentifier') {
    if (!GUID_RE.test(value)) return { ok: false, message: 'Debe ser un GUID (uniqueidentifier)' };
    return { ok: true, canonical: value };
  }

  return { ok: false, message: `Las columnas ${sqlType} no admiten mapeo de valores` };
}
