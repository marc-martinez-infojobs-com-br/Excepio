import type { ConnectionTestResponseDto } from '@excepio/shared';
import type { MssqlPool } from '@datasource/connection/mssql-connection.factory';

// Compatible con nivel 100. sys.databases siempre muestra la base de datos conectada,
// también para un login con solo db_datareader.
export const CONNECTION_PROBE_QUERY = `SELECT
  CAST(compatibility_level AS int) AS compatibilityLevel,
  CAST(SERVERPROPERTY('ProductVersion') AS nvarchar(128)) AS productVersion
FROM sys.databases
WHERE name = DB_NAME()`;

/**
 * Comprueba la conexión y devuelve el nivel de compatibilidad de la base de datos.
 */
export async function probeConnection(pool: MssqlPool): Promise<ConnectionTestResponseDto> {
  const result = await pool.request().query(CONNECTION_PROBE_QUERY);
  const row = result.recordset[0] as { compatibilityLevel: number; productVersion: string };
  return {
    compatibilityLevel: Number(row.compatibilityLevel),
    productVersion: String(row.productVersion),
  };
}
