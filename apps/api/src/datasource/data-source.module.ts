import { Module } from '@nestjs/common';
import { DataSourceController } from '@datasource/data-source.controller';
import { DataSourceService } from '@datasource/data-source.service';
import { CredentialCipherService } from '@datasource/crypto/credential-cipher.service';
import { DATA_SOURCE_REPOSITORY, DataSourcePrismaRepository } from '@datasource/repository';
import {
  MSSQL_DRIVER,
  MssqlConnectionFactory,
  mssqlDriver,
} from '@datasource/connection/mssql-connection.factory';

@Module({
  controllers: [DataSourceController],
  providers: [
    DataSourceService,
    CredentialCipherService,
    MssqlConnectionFactory,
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
