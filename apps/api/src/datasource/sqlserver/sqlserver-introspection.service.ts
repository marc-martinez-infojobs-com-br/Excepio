import { Injectable } from '@nestjs/common';
import sql from 'mssql';
import type { ColumnInfo, DistinctValue, TableInfo } from '@excepio/shared';
import type { MssqlPool } from '@datasource/connection/mssql-connection.factory';
import { fieldErrorsException } from '@app/common/errors/field-errors';
import { quoteIdentifier, quoteTable } from '@datasource/sqlserver/sql-identifier';
import { DataSourcePermissionError } from '@datasource/sqlserver/data-source-permission.error';

// Consultas compatibles con nivel 100. Solo catálogo (sys.*) y parámetros.

const TABLES_QUERY = `SELECT
  s.name AS [schema],
  o.name AS name,
  CASE o.type WHEN 'V' THEN 'VIEW' ELSE 'TABLE' END AS type
FROM sys.objects o
INNER JOIN sys.schemas s ON s.schema_id = o.schema_id
WHERE o.type IN ('U', 'V') AND o.is_ms_shipped = 0
ORDER BY s.name, o.name`;

// t.user_type_id = c.system_type_id devuelve el tipo base (p. ej. nvarchar para sysname)
const COLUMNS_QUERY = `SELECT
  c.name AS name,
  t.name AS sqlType,
  c.max_length AS maxLength,
  c.is_nullable AS nullable
FROM sys.columns c
INNER JOIN sys.objects o ON o.object_id = c.object_id
INNER JOIN sys.schemas s ON s.schema_id = o.schema_id
INNER JOIN sys.types t ON t.user_type_id = c.system_type_id
WHERE o.type IN ('U', 'V') AND s.name = @tableSchema AND o.name = @tableName
ORDER BY c.column_id`;

const DISTINCT_VALUES_LIMIT = 50;

// Tipos con longitud; en nchar/nvarchar max_length viene en bytes (2 por carácter)
const LENGTH_TYPES = new Set(['char', 'varchar', 'nchar', 'nvarchar', 'binary', 'varbinary']);
const UNICODE_TYPES = new Set(['nchar', 'nvarchar']);

// Tipos que no tiene sentido agrupar como texto para sugerir valores
const UNSUPPORTED_DISTINCT_TYPES = new Set([
  'binary',
  'varbinary',
  'image',
  'xml',
  'geography',
  'geometry',
  'hierarchyid',
  'sql_variant',
  'timestamp',
]);

type ColumnRow = { name: string; sqlType: string; maxLength: number; nullable: boolean };

function toCharLength(sqlType: string, maxLengthBytes: number): number | null {
  if (!LENGTH_TYPES.has(sqlType)) return null;
  if (maxLengthBytes === -1) return -1;
  return UNICODE_TYPES.has(sqlType) ? maxLengthBytes / 2 : maxLengthBytes;
}

/**
 * Introspección de SQL Server para el asistente de configuración:
 * tablas, columnas y valores distintos de una columna.
 */
@Injectable()
export class SqlServerIntrospectionService {
  async listTables(pool: MssqlPool): Promise<TableInfo[]> {
    return this.run(async () => {
      const result = await pool.request().query(TABLES_QUERY);
      return result.recordset as TableInfo[];
    });
  }

  /**
   * @throws BadRequestException (tableName) si la tabla no existe o no es visible
   */
  async listColumns(pool: MssqlPool, tableSchema: string, tableName: string): Promise<ColumnInfo[]> {
    return this.run(async () => {
      const result = await pool
        .request()
        .input('tableSchema', sql.NVarChar(128), tableSchema)
        .input('tableName', sql.NVarChar(128), tableName)
        .query(COLUMNS_QUERY);

      const rows = result.recordset as ColumnRow[];
      if (rows.length === 0) {
        throw fieldErrorsException([
          { field: 'tableName', message: 'La tabla no existe o el usuario no puede verla' },
        ]);
      }

      return rows.map((row) => ({
        name: row.name,
        sqlType: row.sqlType,
        maxLength: toCharLength(row.sqlType, Number(row.maxLength)),
        nullable: Boolean(row.nullable),
      }));
    });
  }

  /**
   * Los 50 valores más frecuentes de una columna, con su número de filas.
   * La columna se valida contra la introspección antes de consultar la tabla.
   * @throws BadRequestException (tableName | column) si no existen o el tipo no se admite
   */
  async listDistinctValues(
    pool: MssqlPool,
    tableSchema: string,
    tableName: string,
    column: string,
  ): Promise<DistinctValue[]> {
    const columns = await this.listColumns(pool, tableSchema, tableName);

    // SQL Server compara los nombres sin distinguir mayúsculas
    const match = columns.find((c) => c.name.toLowerCase() === column.toLowerCase());
    if (!match) {
      throw fieldErrorsException([{ field: 'column', message: 'La columna no existe en la tabla' }]);
    }
    if (UNSUPPORTED_DISTINCT_TYPES.has(match.sqlType)) {
      throw fieldErrorsException([
        { field: 'column', message: `No se pueden obtener valores de una columna ${match.sqlType}` },
      ]);
    }

    // nvarchar(200) también vale para columnas (n)varchar(max) y text
    const value = `CAST(${quoteIdentifier(match.name)} AS nvarchar(200))`;
    const query = `SELECT TOP ${DISTINCT_VALUES_LIMIT} ${value} AS value, COUNT(*) AS [count]
FROM ${quoteTable(tableSchema, tableName)}
GROUP BY ${value}
ORDER BY COUNT(*) DESC, value`;

    return this.run(async () => {
      const result = await pool.request().query(query);
      return (result.recordset as { value: string | null; count: number | string }[]).map(
        (row) => ({ value: row.value, count: Number(row.count) }),
      );
    });
  }

  /**
   * Convierte los errores de permisos en DataSourcePermissionError (403).
   * El resto de errores del driver los convierte MssqlConnectionFactory en 503.
   */
  private async run<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (DataSourcePermissionError.isPermissionError(error)) {
        throw new DataSourcePermissionError(null);
      }
      throw error;
    }
  }
}
