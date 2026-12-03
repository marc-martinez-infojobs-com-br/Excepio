import type { ConnectionConfig } from '@excepio/shared';

/**
 * Lee MSSQL_TEST_URL (ver apps/api/.env.example) y la convierte en ConnectionConfig.
 * Formato: mssql://user:password@host:port/database?encrypt=true&trustServerCertificate=true
 * Devuelve null si la variable no está definida: los tests contra SQL Server se saltan.
 */
export function mssqlTestConnection(): ConnectionConfig | null {
  const value = process.env.MSSQL_TEST_URL;
  if (!value) return null;

  const url = new URL(value);
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : 1433,
    database: decodeURIComponent(url.pathname.replace(/^\//, '')),
    username: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    encrypt: url.searchParams.get('encrypt') !== 'false',
    trustServerCertificate: url.searchParams.get('trustServerCertificate') === 'true',
  };
}
