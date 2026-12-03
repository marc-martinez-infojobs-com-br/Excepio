import { Injectable } from '@nestjs/common';
import { DataSource as PrismaDataSource, Prisma } from '@prisma/client';
import { STATUS_ID } from '@excepio/shared';
import type {
  FieldMapping,
  LevelValueMapEntry,
  PlatformValueMapEntry,
} from '@excepio/shared';
import { PrismaService } from '@app/prisma/prisma.service';
import type {
  CreateDataSourceData,
  DataSourceCheck,
  DataSourceRecord,
  DataSourceRepository,
  UpdateDataSourceData,
} from '@datasource/repository/data-source.repository.interface';

/**
 * Implementación del repositorio de DataSource usando Prisma.
 */
@Injectable()
export class DataSourcePrismaRepository implements DataSourceRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Mapea un DataSource de Prisma a DataSourceRecord.
   * Los campos Json se guardan siempre con la forma de los schemas compartidos.
   */
  private mapToRecord(row: PrismaDataSource): DataSourceRecord {
    return {
      id: row.id,
      name: row.name,
      type: row.type,
      host: row.host,
      port: row.port,
      database: row.database,
      username: row.username,
      passwordEncrypted: row.passwordEncrypted,
      encrypt: row.encrypt,
      trustServerCertificate: row.trustServerCertificate,
      tableSchema: row.tableSchema,
      tableName: row.tableName,
      timezone: row.timezone,
      fieldMapping: row.fieldMapping as unknown as FieldMapping,
      emptyValues: row.emptyValues as unknown as string[],
      levelValueMap: row.levelValueMap as unknown as LevelValueMapEntry[],
      platformValueMap: row.platformValueMap as unknown as PlatformValueMapEntry[],
      statusId: row.statusId,
      lastCheckAt: row.lastCheckAt?.toISOString() ?? null,
      lastCheckOk: row.lastCheckOk,
      lastCheckError: row.lastCheckError,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toJsonFields(data: UpdateDataSourceData) {
    return {
      fieldMapping: data.fieldMapping as unknown as Prisma.InputJsonValue,
      emptyValues: data.emptyValues as Prisma.InputJsonValue,
      levelValueMap: data.levelValueMap as unknown as Prisma.InputJsonValue,
      platformValueMap: data.platformValueMap as unknown as Prisma.InputJsonValue,
    };
  }

  /**
   * Ejecuta una actualización y devuelve null si el registro no existe (P2025).
   */
  private async updateOrNull(
    id: string,
    data: Prisma.DataSourceUpdateInput,
  ): Promise<DataSourceRecord | null> {
    try {
      const row = await this.prisma.dataSource.update({ where: { id }, data });
      return this.mapToRecord(row);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        return null;
      }
      throw error;
    }
  }

  async findAll(): Promise<DataSourceRecord[]> {
    const rows = await this.prisma.dataSource.findMany({ orderBy: { createdAt: 'asc' } });
    return rows.map((row) => this.mapToRecord(row));
  }

  async findById(id: string): Promise<DataSourceRecord | null> {
    const row = await this.prisma.dataSource.findUnique({ where: { id } });
    if (!row || row.statusId === STATUS_ID.DELETED) return null;
    return this.mapToRecord(row);
  }

  async create(data: CreateDataSourceData): Promise<DataSourceRecord> {
    const row = await this.prisma.dataSource.create({
      data: {
        name: data.name,
        type: data.type,
        host: data.host,
        port: data.port,
        database: data.database,
        username: data.username,
        passwordEncrypted: data.passwordEncrypted,
        encrypt: data.encrypt,
        trustServerCertificate: data.trustServerCertificate,
        tableSchema: data.tableSchema,
        tableName: data.tableName,
        timezone: data.timezone,
        ...this.toJsonFields(data),
        status: { connect: { id: STATUS_ID.ACTIVE } },
      },
    });
    return this.mapToRecord(row);
  }

  async update(id: string, data: UpdateDataSourceData): Promise<DataSourceRecord | null> {
    return this.updateOrNull(id, {
      name: data.name,
      type: data.type,
      host: data.host,
      port: data.port,
      database: data.database,
      username: data.username,
      ...(data.passwordEncrypted !== undefined && { passwordEncrypted: data.passwordEncrypted }),
      encrypt: data.encrypt,
      trustServerCertificate: data.trustServerCertificate,
      tableSchema: data.tableSchema,
      tableName: data.tableName,
      timezone: data.timezone,
      ...this.toJsonFields(data),
    });
  }

  async delete(id: string): Promise<DataSourceRecord | null> {
    return this.updateOrNull(id, { status: { connect: { id: STATUS_ID.DELETED } } });
  }

  async activate(id: string): Promise<DataSourceRecord | null> {
    return this.updateOrNull(id, { status: { connect: { id: STATUS_ID.ACTIVE } } });
  }

  async updateLastCheck(id: string, check: DataSourceCheck): Promise<void> {
    const current = await this.prisma.dataSource.findUnique({
      where: { id },
      select: { updatedAt: true },
    });
    if (!current) return;

    // Prisma respeta un updatedAt explícito: se conserva el actual para no
    // invalidar el pool de conexiones de la fuente
    await this.prisma.dataSource.update({
      where: { id },
      data: {
        lastCheckAt: new Date(check.lastCheckAt),
        lastCheckOk: check.lastCheckOk,
        lastCheckError: check.lastCheckError,
        updatedAt: current.updatedAt,
      },
    });
  }
}
