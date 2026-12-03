import { Module } from '@nestjs/common';
import { DataSourceController } from '@datasource/data-source.controller';
import { DataSourceService } from '@datasource/data-source.service';
import { CredentialCipherService } from '@datasource/crypto/credential-cipher.service';
import { DATA_SOURCE_REPOSITORY, DataSourcePrismaRepository } from '@datasource/repository';

@Module({
  controllers: [DataSourceController],
  providers: [
    DataSourceService,
    CredentialCipherService,
    {
      provide: DATA_SOURCE_REPOSITORY,
      useClass: DataSourcePrismaRepository,
    },
  ],
  exports: [DataSourceService],
})
export class DataSourceModule {}
