import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { STATUS_ID } from '@excepio/shared';
import type {
  CreateDataSourceData,
  DataSourceCheck,
  DataSourceRecord,
  DataSourceRepository,
  UpdateDataSourceData,
} from '@datasource/repository/data-source.repository.interface';

/**
 * Implementación In-Memory del repositorio de DataSource.
 * Útil para tests unitarios y de integración sin base de datos.
 */
@Injectable()
export class DataSourceMemoryRepository implements DataSourceRepository {
  private dataSources: Map<string, DataSourceRecord> = new Map();

  /**
   * Limpia todos los datos del repositorio.
   */
  clear(): void {
    this.dataSources.clear();
  }

  /**
   * Permite cargar datos de prueba.
   */
  seed(data: DataSourceRecord[]): void {
    this.clear();
    data.forEach((record) => this.dataSources.set(record.id, structuredClone(record)));
  }

  async findAll(): Promise<DataSourceRecord[]> {
    return Array.from(this.dataSources.values()).map((record) => structuredClone(record));
  }

  async findById(id: string): Promise<DataSourceRecord | null> {
    const record = this.dataSources.get(id);
    if (!record || record.statusId === STATUS_ID.DELETED) return null;
    return structuredClone(record);
  }

  async create(data: CreateDataSourceData): Promise<DataSourceRecord> {
    const now = new Date().toISOString();
    const record: DataSourceRecord = {
      ...structuredClone(data),
      id: randomUUID(),
      statusId: STATUS_ID.ACTIVE,
      lastCheckAt: null,
      lastCheckOk: null,
      lastCheckError: null,
      createdAt: now,
      updatedAt: now,
    };
    this.dataSources.set(record.id, record);
    return structuredClone(record);
  }

  async update(id: string, data: UpdateDataSourceData): Promise<DataSourceRecord | null> {
    const record = this.dataSources.get(id);
    if (!record) return null;

    const { passwordEncrypted, ...rest } = structuredClone(data);
    const updated: DataSourceRecord = {
      ...record,
      ...rest,
      ...(passwordEncrypted !== undefined && { passwordEncrypted }),
      updatedAt: new Date().toISOString(),
    };
    this.dataSources.set(id, updated);
    return structuredClone(updated);
  }

  async delete(id: string): Promise<DataSourceRecord | null> {
    return this.setStatus(id, STATUS_ID.DELETED);
  }

  async activate(id: string): Promise<DataSourceRecord | null> {
    return this.setStatus(id, STATUS_ID.ACTIVE);
  }

  async updateLastCheck(id: string, check: DataSourceCheck): Promise<void> {
    const record = this.dataSources.get(id);
    if (!record) return;
    this.dataSources.set(id, { ...record, ...check });
  }

  private setStatus(id: string, statusId: number): DataSourceRecord | null {
    const record = this.dataSources.get(id);
    if (!record) return null;

    const updated: DataSourceRecord = { ...record, statusId, updatedAt: new Date().toISOString() };
    this.dataSources.set(id, updated);
    return structuredClone(updated);
  }
}
