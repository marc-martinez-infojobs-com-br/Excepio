import { randomBytes } from 'crypto';
import { ConfigService } from '@nestjs/config';
import type { PlatformDto } from '@excepio/shared';
import { PlatformMemoryRepository } from '@platform/repository';
import { DataSourceService } from '@datasource/data-source.service';
import { DataSourceMemoryRepository } from '@datasource/repository';
import { CredentialCipherService } from '@datasource/crypto/credential-cipher.service';
import {
  MssqlConnectionFactory,
  type MssqlDriver,
} from '@datasource/connection/mssql-connection.factory';
import { SqlServerIntrospectionService } from '@datasource/sqlserver/sqlserver-introspection.service';
import { DataSourceValidator } from '@datasource/validation/data-source.validator';
import {
  FakeMssqlDriver,
  PROBE_RESULT,
  type QueryHandler,
} from '@test/helpers/fake-mssql-driver';

/** Fila de sys.columns tal como la devuelve SQL Server (max_length en bytes). */
export interface CatalogColumn {
  name: string;
  sqlType: string;
  maxLength: number;
  nullable: boolean;
}

// Columnas de docker/sqlserver/init.sql que usan los tests
export const EXCEPTION_MANAGER_COLUMNS: CatalogColumn[] = [
  { name: 'Pk_id', sqlType: 'int', maxLength: 4, nullable: false },
  { name: 'MessageException', sqlType: 'varchar', maxLength: 500, nullable: false },
  { name: 'PublicationDate', sqlType: 'smalldatetime', maxLength: 4, nullable: false },
  { name: 'Fk_TypeId', sqlType: 'tinyint', maxLength: 1, nullable: false },
  { name: 'Fk_PortalId', sqlType: 'int', maxLength: 4, nullable: false },
  { name: 'USERNAME', sqlType: 'nvarchar', maxLength: 400, nullable: false },
  { name: 'ClassName', sqlType: 'varchar', maxLength: 255, nullable: false },
];

export const LOGS_COLUMNS: CatalogColumn[] = [
  { name: 'Id', sqlType: 'int', maxLength: 4, nullable: false },
  { name: 'Message', sqlType: 'nvarchar', maxLength: -1, nullable: true },
  { name: 'Level', sqlType: 'nvarchar', maxLength: -1, nullable: true },
  { name: 'TimeStamp', sqlType: 'datetime', maxLength: 8, nullable: true },
  { name: 'ApplicationContext', sqlType: 'varchar', maxLength: 250, nullable: true },
];

export const DEFAULT_CATALOG: Record<string, CatalogColumn[]> = {
  'dbo.Exception_Manager': EXCEPTION_MANAGER_COLUMNS,
  'dbo.Logs': LOGS_COLUMNS,
};

/**
 * Simula el catálogo de SQL Server: sys.columns por tabla y sys.objects con todas.
 * El resto de consultas van a `rest` (por defecto, la consulta de prueba de conexión).
 */
export function catalogHandler(
  catalog: Record<string, CatalogColumn[]> = DEFAULT_CATALOG,
  rest: QueryHandler = () => [PROBE_RESULT],
): QueryHandler {
  return (text, inputs) => {
    if (text.includes('sys.columns')) {
      return catalog[`${inputs.tableSchema}.${inputs.tableName}`] ?? [];
    }
    if (text.includes('sys.objects')) {
      return Object.keys(catalog).map((key) => {
        const [schema, name] = key.split('.');
        return { schema, name, type: 'TABLE' };
      });
    }
    return rest(text, inputs);
  };
}

/** Plataformas locales del seed (1–5, activas). */
export function seedPlatforms(platforms: PlatformMemoryRepository): void {
  const now = new Date().toISOString();
  const data: PlatformDto[] = ['Web', 'WM', 'Android', 'iOS', 'API'].map((name, index) => ({
    id: index + 1,
    name,
    apiKey: `exc_test_${index + 1}`,
    statusId: 2,
    createdAt: now,
  }));
  platforms.seed(data);
}

export function testCipher(): CredentialCipherService {
  const key = randomBytes(32).toString('base64');
  return new CredentialCipherService({
    get: (name: string) => (name === 'DATASOURCE_ENCRYPTION_KEY' ? key : undefined),
  } as ConfigService);
}

/**
 * DataSourceService con repositorios en memoria. Por defecto usa un driver
 * simulado que responde al catálogo de DEFAULT_CATALOG.
 */
export function createDataSourceTestContext(options: { driver?: MssqlDriver } = {}) {
  const fake = new FakeMssqlDriver().onQuery(catalogHandler());
  const repository = new DataSourceMemoryRepository();
  const platforms = new PlatformMemoryRepository();
  seedPlatforms(platforms);
  const cipher = testCipher();
  const connections = new MssqlConnectionFactory(options.driver ?? fake.driver);
  const service = new DataSourceService(
    repository,
    cipher,
    connections,
    new SqlServerIntrospectionService(),
    new DataSourceValidator(platforms),
  );
  return { service, repository, platforms, cipher, fake, connections };
}
