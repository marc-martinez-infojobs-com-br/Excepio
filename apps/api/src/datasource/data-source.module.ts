import { Module } from '@nestjs/common';
import { PlatformModule } from '@platform/platform.module';
import { DataSourceController } from '@datasource/data-source.controller';
import { DataSourceService } from '@datasource/data-source.service';
import { CredentialCipherService } from '@datasource/crypto/credential-cipher.service';
import { DATA_SOURCE_REPOSITORY, DataSourcePrismaRepository } from '@datasource/repository';
import {
  MSSQL_DRIVER,
  MssqlConnectionFactory,
  mssqlDriver,
} from '@datasource/connection/mssql-connection.factory';
import { SqlServerIntrospectionService } from '@datasource/sqlserver/sqlserver-introspection.service';
import { DataSourceValidator } from '@datasource/validation/data-source.validator';

@Module({
  // PlatformModule exporta PLATFORM_REPOSITORY: se valida que los platformId existen
  imports: [PlatformModule],
  controllers: [DataSourceController],
  providers: [
    DataSourceService,
    CredentialCipherService,
    MssqlConnectionFactory,
    SqlServerIntrospectionService,
    DataSourceValidator,
    {
      provide: MSSQL_DRIVER,
      useValue: mssqlDriver,
    },
    {
      provide: DATA_SOURCE_REPOSITORY,
      useClass: DataSourcePrismaRepository,
    },
  ],
  exports: [DataSourceService, MssqlConnectionFactory],
})
export class DataSourceModule {}
