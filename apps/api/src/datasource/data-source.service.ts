import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  CreateDataSourceDto,
  DataSourceDto,
  UpdateDataSourceDto,
} from '@excepio/shared';
import { DATA_SOURCE_REPOSITORY } from '@datasource/repository';
import type { DataSourceRecord, DataSourceRepository } from '@datasource/repository';
import { CredentialCipherService } from '@datasource/crypto/credential-cipher.service';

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
    return toDto(record);
  }

  /**
   * Elimina una fuente (borrado lógico).
   * @throws NotFoundException si no existe
   */
  async delete(id: string): Promise<DataSourceDto> {
    const record = await this.dataSourceRepository.delete(id);
    if (!record) {
      throw this.notFound(id);
    }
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
