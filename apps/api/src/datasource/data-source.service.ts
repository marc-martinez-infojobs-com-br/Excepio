import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  ColumnInfo,
  ConnectionConfig,
  ConnectionTestRequestDto,
  ConnectionTestResponseDto,
  CreateDataSourceDto,
  DataSourceDto,
  DataSourceUnavailableReason,
  DistinctValue,
  DistinctValuesRequestDto,
  IntrospectColumnsRequestDto,
  IntrospectTablesRequestDto,
  PreviewRequestDto,
  PreviewResponseDto,
  TableInfo,
  UpdateDataSourceDto,
} from '@excepio/shared';
import { DATA_SOURCE_REPOSITORY } from '@datasource/repository';
import { resolveFieldMapping } from '@datasource/sqlserver/field-mapping-resolver';
import { SqlServerQueryBuilder } from '@datasource/sqlserver/sqlserver-query-builder';
import { SqlServerRowMapper } from '@datasource/sqlserver/sqlserver-row-mapper';
import type { DataSourceRecord, DataSourceRepository } from '@datasource/repository';
import { CredentialCipherService } from '@datasource/crypto/credential-cipher.service';
import {
  MssqlConnectionFactory,
  type MssqlPool,
  type SavedConnection,
} from '@datasource/connection/mssql-connection.factory';
import { DataSourceUnavailableError } from '@datasource/connection/data-source-unavailable.error';
import { probeConnection } from '@datasource/connection/connection-probe';
import { SqlServerIntrospectionService } from '@datasource/sqlserver/sqlserver-introspection.service';
import { DataSourcePermissionError } from '@datasource/sqlserver/data-source-permission.error';
import {
  DataSourceValidator,
  type ValidatedMapping,
} from '@datasource/validation/data-source.validator';
import { fieldErrorsException } from '@app/common/errors/field-errors';

/** Configuración sin guardar: con dataSourceId la contraseña puede faltar. */
type UnsavedConnection = Omit<ConnectionConfig, 'password'> & {
  password?: string;
  dataSourceId?: string;
};

type CreateDataSourceDtoMapping = Pick<
  CreateDataSourceDto,
  'tableSchema' | 'tableName' | 'fieldMapping' | 'levelValueMap' | 'platformValueMap'
>;

// Campo del formulario al que se asigna un error de conexión al guardar
const CONNECTION_ERROR_FIELD: Record<DataSourceUnavailableReason, string> = {
  LOGIN_FAILED: 'password',
  TIMEOUT: 'host',
  UNREACHABLE: 'host',
  CERTIFICATE: 'trustServerCertificate',
  UNKNOWN: 'host',
};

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
    @Inject(SqlServerIntrospectionService)
    private readonly introspection: SqlServerIntrospectionService,
    @Inject(DataSourceValidator)
    private readonly validator: DataSourceValidator,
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
   * Crea una fuente con la contraseña cifrada, tras validarla contra la fuente (§5.6).
   * @throws BadRequestException con los errores por campo si no es válida
   */
  async create(dto: CreateDataSourceDto): Promise<DataSourceDto> {
    const validated = await this.validateForSave(dto);

    const { password, ...data } = dto;
    const record = await this.dataSourceRepository.create({
      ...data,
      ...validated,
      passwordEncrypted: this.cipher.encrypt(password),
    });
    return toDto(record);
  }

  /**
   * Actualiza una fuente tras validarla contra la fuente (§5.6).
   * Sin contraseña se conserva (y se valida con) la guardada.
   * Cierra el pool de conexiones de la fuente.
   * @throws NotFoundException si no existe o está eliminada
   * @throws BadRequestException con los errores por campo si no es válida
   */
  async update(id: string, dto: UpdateDataSourceDto): Promise<DataSourceDto> {
    await this.findRecord(id);
    const validated = await this.validateForSave({ ...dto, dataSourceId: id });

    const { password, ...data } = dto;
    const record = await this.dataSourceRepository.update(id, {
      ...data,
      ...validated,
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
    return this.withUnsavedConnection(dto, probeConnection);
  }

  /**
   * Tablas y vistas de una configuración sin guardar.
   * @throws DataSourcePermissionError (403) si el login no puede leer el catálogo
   */
  async introspectTables(dto: IntrospectTablesRequestDto): Promise<TableInfo[]> {
    return this.withUnsavedConnection(dto, (pool) => this.introspection.listTables(pool));
  }

  /**
   * Columnas de una tabla con tipo, longitud y nulabilidad.
   * @throws BadRequestException (tableName) si la tabla no existe
   */
  async introspectColumns(dto: IntrospectColumnsRequestDto): Promise<ColumnInfo[]> {
    return this.withUnsavedConnection(dto, (pool) =>
      this.introspection.listColumns(pool, dto.tableSchema, dto.tableName),
    );
  }

  /**
   * Los 50 valores más frecuentes de una columna, con su número de filas.
   * @throws BadRequestException (tableName | column) si no existen
   */
  async introspectDistinctValues(dto: DistinctValuesRequestDto): Promise<DistinctValue[]> {
    return this.withUnsavedConnection(dto, (pool) =>
      this.introspection.listDistinctValues(pool, dto.tableSchema, dto.tableName, dto.column),
    );
  }

  /**
   * Vista previa: las 5 filas más recientes ya mapeadas a ExceptionDto.
   * Las columnas se validan contra la introspección antes de consultar la tabla.
   * @throws BadRequestException (tableName | fieldMapping.*.column) si no existen
   */
  async preview(dto: PreviewRequestDto): Promise<PreviewResponseDto> {
    return this.withUnsavedConnection(dto, async (pool) => {
      const columns = await this.introspection.listColumns(pool, dto.tableSchema, dto.tableName);
      const fieldMapping = resolveFieldMapping(dto.fieldMapping, columns);

      const query = SqlServerQueryBuilder.preview(dto, fieldMapping);
      const result = await pool.request().query(query.text);

      const config = { ...dto, fieldMapping };
      const rows = (result.recordset as Record<string, unknown>[]).map((row) =>
        SqlServerRowMapper.map(row, config),
      );
      return { rows };
    });
  }

  /**
   * Valida la configuración contra la fuente con una conexión temporal.
   * Si no se puede conectar, el error se devuelve como 400 en el campo afectado
   * (password, host o trustServerCertificate) para que la web lo muestre en su paso.
   */
  private async validateForSave(
    dto: UnsavedConnection & CreateDataSourceDtoMapping,
  ): Promise<ValidatedMapping> {
    try {
      return await this.withUnsavedConnection(dto, async (pool) => {
        const columns = await this.introspection.listColumns(pool, dto.tableSchema, dto.tableName);
        return this.validator.validate(dto, columns);
      });
    } catch (error) {
      if (error instanceof DataSourceUnavailableError) {
        throw fieldErrorsException([
          { field: CONNECTION_ERROR_FIELD[error.reason], message: error.message },
        ]);
      }
      if (error instanceof DataSourcePermissionError) {
        throw fieldErrorsException([{ field: 'tableName', message: error.message }]);
      }
      throw error;
    }
  }

  /**
   * Ejecuta fn con una conexión temporal a partir de una configuración sin guardar.
   * Con dataSourceId y sin contraseña se usa la contraseña guardada.
   * @throws NotFoundException si dataSourceId no existe o está eliminada
   */
  private async withUnsavedConnection<T>(
    dto: UnsavedConnection,
    fn: (pool: MssqlPool) => Promise<T>,
  ): Promise<T> {
    let password = dto.password;
    let dataSourceName: string | null = null;
    if (dto.dataSourceId) {
      const record = await this.findRecord(dto.dataSourceId);
      dataSourceName = record.name;
      password ??= this.cipher.decrypt(record.passwordEncrypted);
    }

    const connection: ConnectionConfig = {
      host: dto.host,
      port: dto.port,
      database: dto.database,
      username: dto.username,
      // Los schemas garantizan la contraseña cuando no hay dataSourceId
      password: password ?? '',
      encrypt: dto.encrypt,
      trustServerCertificate: dto.trustServerCertificate,
    };

    try {
      return await this.connections.withTemporaryPool(connection, fn, dataSourceName);
    } catch (error) {
      if (error instanceof DataSourcePermissionError && dataSourceName) {
        throw new DataSourcePermissionError(dataSourceName);
      }
      throw error;
    }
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
