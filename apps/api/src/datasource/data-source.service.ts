import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  ConnectionTestRequestDto,
  ConnectionTestResponseDto,
  CreateDataSourceDto,
  DataSourceDto,
  UpdateDataSourceDto,
} from '@excepio/shared';
import { DATA_SOURCE_REPOSITORY } from '@datasource/repository';
import type { DataSourceRecord, DataSourceRepository } from '@datasource/repository';
import { CredentialCipherService } from '@datasource/crypto/credential-cipher.service';
import {
  MssqlConnectionFactory,
  type SavedConnection,
} from '@datasource/connection/mssql-connection.factory';
import { DataSourceUnavailableError } from '@datasource/connection/data-source-unavailable.error';
import { probeConnection } from '@datasource/connection/connection-probe';

/**
 * Convierte el registro guardado en la respuesta de la API.
 * Es el único punto de salida: la contraseña (ni cifrada) nunca sale de aquí.
 */
function toDto(record: DataSourceRecord): DataSourceDto {
  const { passwordEncrypted, ...rest } = record;
  return { ...rest, hasPassword: passwordEncrypted.length > 0 };
}

/**
 * Servicio para gestionar fuentes de datos externas.
 */
@Injectable()
export class DataSourceService {
  constructor(
    @Inject(DATA_SOURCE_REPOSITORY)
    private readonly dataSourceRepository: DataSourceRepository,
    @Inject(CredentialCipherService)
    private readonly cipher: CredentialCipherService,
    @Inject(MssqlConnectionFactory)
    private readonly connections: MssqlConnectionFactory,
  ) {}

  /**
   * Obtiene todas las fuentes, incluidas las eliminadas.
   */
  async findAll(): Promise<DataSourceDto[]> {
    const records = await this.dataSourceRepository.findAll();
    return records.map(toDto);
  }

  /**
   * Busca una fuente por su ID.
   * @throws NotFoundException si no existe o está eliminada
   */
  async findById(id: string): Promise<DataSourceDto> {
    return toDto(await this.findRecord(id));
  }

  /**
   * Crea una fuente con la contraseña cifrada.
   */
  async create(dto: CreateDataSourceDto): Promise<DataSourceDto> {
    const { password, ...data } = dto;
    const record = await this.dataSourceRepository.create({
      ...data,
      passwordEncrypted: this.cipher.encrypt(password),
    });
    return toDto(record);
  }

  /**
   * Actualiza una fuente. Sin contraseña se conserva la guardada.
   * Cierra el pool de conexiones de la fuente.
   * @throws NotFoundException si no existe o está eliminada
   */
  async update(id: string, dto: UpdateDataSourceDto): Promise<DataSourceDto> {
    await this.findRecord(id);

    const { password, ...data } = dto;
    const record = await this.dataSourceRepository.update(id, {
      ...data,
      ...(password !== undefined && { passwordEncrypted: this.cipher.encrypt(password) }),
    });
    if (!record) {
      throw this.notFound(id);
    }
    await this.connections.release(id);
    return toDto(record);
  }

  /**
   * Elimina una fuente (borrado lógico) y cierra su pool de conexiones.
   * @throws NotFoundException si no existe
   */
  async delete(id: string): Promise<DataSourceDto> {
    const record = await this.dataSourceRepository.delete(id);
    if (!record) {
      throw this.notFound(id);
    }
    await this.connections.release(id);
    return toDto(record);
  }

  /**
   * Activa una fuente eliminada.
   * @throws NotFoundException si no existe
   */
  async activate(id: string): Promise<DataSourceDto> {
    const record = await this.dataSourceRepository.activate(id);
    if (!record) {
      throw this.notFound(id);
    }
    return toDto(record);
  }

  /**
   * Prueba una configuración sin guardar con una conexión temporal.
   * Con dataSourceId y sin contraseña se usa la contraseña guardada.
   * No modifica la fuente guardada.
   * @throws NotFoundException si dataSourceId no existe o está eliminada
   * @throws DataSourceUnavailableError (503) si no se puede conectar
   */
  async testConnection(dto: ConnectionTestRequestDto): Promise<ConnectionTestResponseDto> {
    const { dataSourceId, password, ...connection } = dto;

    let resolvedPassword = password;
    let dataSourceName: string | null = null;
    if (dataSourceId) {
      const record = await this.findRecord(dataSourceId);
      dataSourceName = record.name;
      resolvedPassword ??= this.cipher.decrypt(record.passwordEncrypted);
    }

    // ConnectionTestRequestSchema garantiza la contraseña cuando no hay dataSourceId
    return this.connections.withTemporaryPool(
      { ...connection, password: resolvedPassword ?? '' },
      probeConnection,
      dataSourceName,
    );
  }

  /**
   * Prueba una fuente guardada y guarda el resultado en lastCheck*.
   * @throws NotFoundException si no existe o está eliminada
   * @throws DataSourceUnavailableError (503) si no se puede conectar
   */
  async test(id: string): Promise<ConnectionTestResponseDto> {
    const record = await this.findRecord(id);

    try {
      const result = await this.connections.withPool(this.toSavedConnection(record), probeConnection);
      await this.dataSourceRepository.updateLastCheck(id, {
        lastCheckAt: new Date().toISOString(),
        lastCheckOk: true,
        lastCheckError: null,
      });
      return result;
    } catch (error) {
      if (error instanceof DataSourceUnavailableError) {
        await this.dataSourceRepository.updateLastCheck(id, {
          lastCheckAt: new Date().toISOString(),
          lastCheckOk: false,
          lastCheckError: error.message,
        });
      }
      throw error;
    }
  }

  private toSavedConnection(record: DataSourceRecord): SavedConnection {
    return {
      id: record.id,
      name: record.name,
      updatedAt: record.updatedAt,
      host: record.host,
      port: record.port,
      database: record.database,
      username: record.username,
      password: this.cipher.decrypt(record.passwordEncrypted),
      encrypt: record.encrypt,
      trustServerCertificate: record.trustServerCertificate,
    };
  }

  private async findRecord(id: string): Promise<DataSourceRecord> {
    const record = await this.dataSourceRepository.findById(id);
    if (!record) {
      throw this.notFound(id);
    }
    return record;
  }

  private notFound(id: string): NotFoundException {
    return new NotFoundException(`Data source with id ${id} not found`);
  }
}
