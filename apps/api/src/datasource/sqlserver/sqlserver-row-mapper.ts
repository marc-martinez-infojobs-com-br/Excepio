import type {
  ColumnRef,
  ExceptionDto,
  FieldMapping,
  LevelValueMapEntry,
  PlatformValueMapEntry,
} from '@excepio/shared';
import { localTimeToUtc } from '@datasource/mapping/timezone';

// Valores sin mapear (spec §3.5)
export const DEFAULT_LEVEL_ID = 2; // INFO
export const DEFAULT_PLATFORM_ID = 0; // Desconocida

export interface RowMappingConfig {
  fieldMapping: FieldMapping;
  timezone: string;
  emptyValues: string[];
  levelValueMap: LevelValueMapEntry[];
  platformValueMap: PlatformValueMapEntry[];
}

type Row = Record<string, unknown>;

/**
 * Clave de comparación como en SQL Server con collation CI_AS:
 * sin distinguir mayúsculas e ignorando espacios finales (sí distingue acentos).
 */
function compareKey(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = value instanceof Date ? value.toISOString() : String(value);
  return text.trimEnd().toLowerCase();
}

function isEmpty(value: unknown, emptyKeys: Set<string>): boolean {
  if (value === null || value === undefined) return true;
  if (Buffer.isBuffer(value)) return true;
  const key = compareKey(value);
  return key !== null && emptyKeys.has(key);
}

function lookup<T extends { value: string }>(entries: T[], value: unknown): T | undefined {
  const key = compareKey(value);
  if (key === null) return undefined;
  return entries.find((entry) => compareKey(entry.value) === key);
}

/**
 * Convierte filas de una tabla externa en ExceptionDto (spec §3.4 y §3.5).
 */
export const SqlServerRowMapper = {
  map(row: Row, config: RowMappingConfig): ExceptionDto {
    const { fieldMapping: mapping } = config;
    const emptyKeys = new Set(config.emptyValues.map((value) => compareKey(value) ?? ''));

    const toDate = (ref: ColumnRef, value: Date): string =>
      // datetimeoffset ya es un instante absoluto; el resto es hora local de la fuente
      (ref.sqlType === 'datetimeoffset' ? value : localTimeToUtc(value, config.timezone)).toISOString();

    const text = (ref: ColumnRef | undefined): string | null => {
      if (!ref) return null;
      const value = row[ref.column];
      if (isEmpty(value, emptyKeys)) return null;
      return value instanceof Date ? toDate(ref, value) : String(value);
    };

    const createdAt = row[mapping.createdAt.column];
    if (!(createdAt instanceof Date)) {
      throw new Error(`createdAt: la columna ${mapping.createdAt.column} no contiene una fecha`);
    }

    const level = lookup(config.levelValueMap, row[mapping.level.column]);
    const platform = mapping.platform
      ? lookup(config.platformValueMap, row[mapping.platform.column])
      : undefined;

    const metadata: Record<string, unknown> = {};
    for (const ref of mapping.metadata ?? []) {
      const value = row[ref.column];
      if (isEmpty(value, emptyKeys)) continue;
      metadata[ref.column] = value instanceof Date ? toDate(ref, value) : value;
    }

    const message = row[mapping.message.column];

    return {
      id: String(row[mapping.id.column]),
      message: message === null || message === undefined ? '' : String(message),
      createdAt: toDate(mapping.createdAt, createdAt),
      levelId: level?.levelId ?? DEFAULT_LEVEL_ID,
      platformId: platform?.platformId ?? DEFAULT_PLATFORM_ID,
      stackTrace: text(mapping.stackTrace),
      userId: text(mapping.userId),
      url: text(mapping.url),
      userAgent: text(mapping.userAgent),
      appVersion: text(mapping.appVersion),
      metadata: Object.keys(metadata).length > 0 ? metadata : null,
    };
  },
};
