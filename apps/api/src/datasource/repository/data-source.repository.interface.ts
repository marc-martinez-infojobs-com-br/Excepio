import type { CreateDataSourceDto, DataSourceDto } from '@excepio/shared';

/**
 * Fuente de datos tal como se guarda. Uso interno de la API:
 * nunca se devuelve tal cual (ver DataSourceService).
 */
export type DataSourceRecord = Omit<DataSourceDto, 'hasPassword'> & {
  passwordEncrypted: string;
};

/** Datos para crear una fuente, con la contraseña ya cifrada. */
export type CreateDataSourceData = Omit<CreateDataSourceDto, 'password'> & {
  passwordEncrypted: string;
};

/** Datos para actualizar una fuente. Sin passwordEncrypted se conserva la guardada. */
export type UpdateDataSourceData = Omit<CreateDataSourceDto, 'password'> & {
  passwordEncrypted?: string;
};

/** Resultado de la última prueba de conexión. */
export type DataSourceCheck = {
  lastCheckAt: string;
  lastCheckOk: boolean;
  lastCheckError: string | null;
};

/**
 * Interfaz del repositorio de DataSource.
 */
export interface DataSourceRepository {
  /**
   * Obtiene todas las fuentes, incluidas las DELETED (la página de
   * administración permite reactivarlas).
   */
  findAll(): Promise<DataSourceRecord[]>;

  /**
   * Busca una fuente por su ID.
   * @returns La fuente o null si no existe o está DELETED
   */
  findById(id: string): Promise<DataSourceRecord | null>;

  /**
   * Crea una fuente ACTIVE.
   */
  create(data: CreateDataSourceData): Promise<DataSourceRecord>;

  /**
   * Actualiza una fuente existente.
   * @returns La fuente actualizada o null si no existe
   */
  update(id: string, data: UpdateDataSourceData): Promise<DataSourceRecord | null>;

  /**
   * Borrado lógico (statusId = 4).
   * @returns La fuente eliminada o null si no existe
   */
  delete(id: string): Promise<DataSourceRecord | null>;

  /**
   * Activa una fuente (statusId = 2).
   * @returns La fuente activada o null si no existe
   */
  activate(id: string): Promise<DataSourceRecord | null>;

  /**
   * Guarda el resultado de la última prueba de conexión.
   * No modifica updatedAt: forma parte de la clave del pool de conexiones y
   * solo debe cambiar cuando cambia la configuración.
   */
  updateLastCheck(id: string, check: DataSourceCheck): Promise<void>;
}

/**
 * Token de inyección para el repositorio de DataSource.
 */
export const DATA_SOURCE_REPOSITORY = 'DATA_SOURCE_REPOSITORY';
