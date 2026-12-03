import type { ColumnRef, FieldMapping } from '@excepio/shared';
import { quoteIdentifier, quoteTable } from '@datasource/sqlserver/sql-identifier';

/** Parámetro de una consulta, con el tipo exacto de su columna. */
export interface SqlParam {
  name: string;
  sqlType: string;
  maxLength: number | null;
  value: unknown;
}

/** Consulta generada: texto SQL y parámetros. */
export interface SqlQuery {
  text: string;
  params: SqlParam[];
}

export interface TableRef {
  tableSchema: string;
  tableName: string;
}

const PREVIEW_ROWS = 5;

/**
 * Columnas mapeadas en orden fijo, sin repetir (SQL Server no distingue mayúsculas).
 */
export function mappedColumns(mapping: FieldMapping): string[] {
  const refs: (ColumnRef | undefined)[] = [
    mapping.id,
    mapping.message,
    mapping.createdAt,
    mapping.level,
    mapping.platform,
    mapping.stackTrace,
    mapping.userId,
    mapping.url,
    mapping.userAgent,
    mapping.appVersion,
    ...(mapping.metadata ?? []),
  ];

  const seen = new Set<string>();
  const columns: string[] = [];
  for (const ref of refs) {
    if (!ref) continue;
    const key = ref.column.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    columns.push(ref.column);
  }
  return columns;
}

/**
 * Generación de SQL para SQL Server, compatible con nivel 100 (spec §5.5).
 * Funciones puras: los identificadores deben venir ya validados contra la
 * introspección (resolveFieldMapping) y se escapan como [x].
 */
export const SqlServerQueryBuilder = {
  /**
   * Las 5 filas más recientes con las columnas mapeadas.
   */
  preview(table: TableRef, mapping: FieldMapping): SqlQuery {
    const select = mappedColumns(mapping).map(quoteIdentifier).join(', ');
    const createdAt = quoteIdentifier(mapping.createdAt.column);
    const id = quoteIdentifier(mapping.id.column);

    return {
      text:
        `SELECT TOP ${PREVIEW_ROWS} ${select} ` +
        `FROM ${quoteTable(table.tableSchema, table.tableName)} ` +
        `ORDER BY ${createdAt} DESC, ${id} DESC`,
      params: [],
    };
  },
};
