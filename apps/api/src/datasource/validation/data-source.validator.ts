import { Inject, Injectable } from '@nestjs/common';
import type {
  ColumnInfo,
  ColumnRef,
  CreateDataSourceDto,
  FieldMapping,
  LevelValueMapEntry,
  PlatformValueMapEntry,
} from '@excepio/shared';
import { PLATFORM_REPOSITORY } from '@platform/repository';
import type { PlatformRepository } from '@platform/repository';
import { fieldErrorsException, type FieldError } from '@app/common/errors/field-errors';
import { checkFieldMapping } from '@datasource/sqlserver/field-mapping-resolver';
import {
  checkValueForColumn,
  supportsValueMapping,
} from '@datasource/validation/value-compatibility';

const DATE_TYPES = new Set(['date', 'datetime', 'datetime2', 'smalldatetime', 'datetimeoffset']);

type MappingInput = Pick<CreateDataSourceDto, 'fieldMapping' | 'levelValueMap' | 'platformValueMap'>;

export interface ValidatedMapping {
  fieldMapping: FieldMapping;
  levelValueMap: LevelValueMapEntry[];
  platformValueMap: PlatformValueMapEntry[];
}

/**
 * Validación al guardar una fuente (spec §5.6), con las columnas reales de la tabla.
 * Los campos obligatorios, el rango de levelId y los duplicados literales ya los
 * comprueba el schema compartido. Aquí se comprueba lo que depende de la fuente:
 * - las columnas existen (y se toma su tipo del catálogo),
 * - createdAt es una columna de fecha,
 * - cada valor de nivel y plataforma es compatible con el tipo de su columna y no
 *   hay dos valores que SQL Server considere iguales,
 * - cada platformId existe en las plataformas locales (0 = Desconocida).
 * Devuelve el mapeo normalizado o lanza 400 con todos los errores por campo.
 */
@Injectable()
export class DataSourceValidator {
  constructor(
    @Inject(PLATFORM_REPOSITORY)
    private readonly platformRepository: PlatformRepository,
  ) {}

  async validate(input: MappingInput, columns: ColumnInfo[]): Promise<ValidatedMapping> {
    const { mapping: fieldMapping, errors } = checkFieldMapping(input.fieldMapping, columns);
    const known = new Set(columns.map((column) => column.name));
    const isKnown = (ref: ColumnRef | undefined) => !!ref && known.has(ref.column);

    if (isKnown(fieldMapping.createdAt) && !DATE_TYPES.has(fieldMapping.createdAt.sqlType)) {
      errors.push({
        field: 'fieldMapping.createdAt.column',
        message: `Debe ser una columna de fecha (es ${fieldMapping.createdAt.sqlType})`,
      });
    }

    const levelValueMap = this.checkValues(
      input.levelValueMap,
      isKnown(fieldMapping.level) ? fieldMapping.level : undefined,
      'level',
      'levelValueMap',
      errors,
    );

    let platformValueMap = input.platformValueMap;
    if (!fieldMapping.platform) {
      if (input.platformValueMap.length > 0) {
        errors.push({
          field: 'platformValueMap',
          message: 'Hay valores de plataforma pero no se ha mapeado la columna de plataforma',
        });
      }
    } else {
      platformValueMap = this.checkValues(
        input.platformValueMap,
        isKnown(fieldMapping.platform) ? fieldMapping.platform : undefined,
        'platform',
        'platformValueMap',
        errors,
      );
    }

    await this.checkPlatforms(input.platformValueMap, errors);

    if (errors.length > 0) {
      throw fieldErrorsException(errors);
    }
    return { fieldMapping, levelValueMap, platformValueMap };
  }

  /**
   * Comprueba cada valor contra el tipo de la columna y devuelve los valores en
   * forma canónica. Sin columna válida (no existe) no se comprueban los valores.
   */
  private checkValues<T extends { value: string }>(
    entries: T[],
    column: ColumnRef | undefined,
    field: 'level' | 'platform',
    path: string,
    errors: FieldError[],
  ): T[] {
    if (!column) return entries;

    if (!supportsValueMapping(column.sqlType)) {
      errors.push({
        field: `fieldMapping.${field}.column`,
        message: `Las columnas ${column.sqlType} no admiten mapeo de valores`,
      });
      return entries;
    }

    const seen = new Set<string>();
    return entries.map((entry, index) => {
      const check = checkValueForColumn(entry.value, column);
      if (!check.ok) {
        errors.push({ field: `${path}.${index}.value`, message: check.message });
        return entry;
      }

      // Igual que SQL Server con CI_AS: sin mayúsculas ni espacios finales
      const key = check.canonical.trimEnd().toLowerCase();
      if (seen.has(key)) {
        errors.push({ field: `${path}.${index}.value`, message: 'Valor duplicado' });
      }
      seen.add(key);
      return { ...entry, value: check.canonical };
    });
  }

  private async checkPlatforms(entries: PlatformValueMapEntry[], errors: FieldError[]) {
    const ids = [...new Set(entries.map((entry) => entry.platformId).filter((id) => id !== 0))];
    // findById no devuelve las plataformas eliminadas
    const found = await Promise.all(ids.map((id) => this.platformRepository.findById(id)));
    const existing = new Set(ids.filter((_, index) => found[index] !== null));

    entries.forEach((entry, index) => {
      if (entry.platformId !== 0 && !existing.has(entry.platformId)) {
        errors.push({
          field: `platformValueMap.${index}.platformId`,
          message: `La plataforma ${entry.platformId} no existe`,
        });
      }
    });
  }
}
