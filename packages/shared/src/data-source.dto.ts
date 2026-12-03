import { z } from 'zod';
import { ExceptionSchema } from './exception.dto';

// ============================================
// Fuentes de datos externas (SQL Server)
// Ver docs/plans/data-sources/spec.md §5.2 y §5.3
// ============================================

export const DataSourceTypeSchema = z.enum(['SQLSERVER']);

export type DataSourceType = z.infer<typeof DataSourceTypeSchema>;

// Intl.supportedValuesOf no incluye 'UTC' en todos los entornos (p. ej. V8)
const TIME_ZONES = new Set<string>(['UTC', ...Intl.supportedValuesOf('timeZone')]);

const TimezoneSchema = z
  .string()
  .refine((value) => TIME_ZONES.has(value), { message: 'Zona horaria no válida' });

// Identificador SQL Server (sysname: hasta 128 caracteres)
const SqlIdentifierSchema = z.string().min(1).max(128);

// Rechaza valores repetidos en una lista, marcando cada repetición
function uniqueBy<T>(getKey: (item: T) => string, path: (index: number) => PropertyKey[]) {
  return (items: T[], ctx: z.RefinementCtx) => {
    const seen = new Set<string>();
    items.forEach((item, index) => {
      const key = getKey(item);
      if (seen.has(key)) {
        ctx.addIssue({ code: 'custom', message: 'Valor duplicado', path: path(index) });
      }
      seen.add(key);
    });
  };
}

// ============================================
// Conexión
// ============================================

export const ConnectionConfigSchema = z.object({
  host: z.string().min(1).max(255),
  port: z.number().int().min(1).max(65535),
  database: SqlIdentifierSchema,
  username: z.string().min(1).max(128),
  password: z.string().min(1).max(128),
  encrypt: z.boolean(),
  trustServerCertificate: z.boolean(),
});

export type ConnectionConfig = z.infer<typeof ConnectionConfigSchema>;

// ============================================
// Mapeo de campos
// ============================================

// Columna de la tabla externa. El servidor sobrescribe sqlType y maxLength
// con los valores de la introspección al guardar.
export const ColumnRefSchema = z.object({
  column: SqlIdentifierSchema,
  sqlType: z.string().min(1),
  // Longitud en caracteres; -1 = max; null en tipos sin longitud
  maxLength: z.number().int().min(-1).nullable(),
});

export type ColumnRef = z.infer<typeof ColumnRefSchema>;

export const FieldMappingSchema = z.object({
  id: ColumnRefSchema,
  message: ColumnRefSchema,
  createdAt: ColumnRefSchema,
  level: ColumnRefSchema,
  platform: ColumnRefSchema.optional(),
  stackTrace: ColumnRefSchema.optional(),
  userId: ColumnRefSchema.optional(),
  url: ColumnRefSchema.optional(),
  userAgent: ColumnRefSchema.optional(),
  appVersion: ColumnRefSchema.optional(),
  metadata: z.array(ColumnRefSchema).optional(),
});

export type FieldMapping = z.infer<typeof FieldMappingSchema>;

// ============================================
// Mapeo de valores (nivel y plataforma)
// Los valores se guardan siempre como string.
// ============================================

const ValueMapEntryBaseSchema = z.object({
  value: z.string().max(200),
  label: z.string().max(100).optional(),
});

export const LevelValueMapEntrySchema = ValueMapEntryBaseSchema.extend({
  levelId: z.number().int().min(1).max(5),
});

export type LevelValueMapEntry = z.infer<typeof LevelValueMapEntrySchema>;

export const PlatformValueMapEntrySchema = ValueMapEntryBaseSchema.extend({
  platformId: z.number().int().min(0),
});

export type PlatformValueMapEntry = z.infer<typeof PlatformValueMapEntrySchema>;

export type ValueMapEntry = LevelValueMapEntry | PlatformValueMapEntry;

const LevelValueMapSchema = z
  .array(LevelValueMapEntrySchema)
  .superRefine(uniqueBy((entry) => entry.value, (index) => [index, 'value']));

const PlatformValueMapSchema = z
  .array(PlatformValueMapEntrySchema)
  .superRefine(uniqueBy((entry) => entry.value, (index) => [index, 'value']));

// Valores que se tratan como vacíos (null) en todas las columnas, p. ej. '' y '0'
const EmptyValuesSchema = z
  .array(z.string().max(200))
  .superRefine(uniqueBy((value) => value, (index) => [index]));

// ============================================
// Tabla y mapeo (común a alta, edición y vista previa)
// ============================================

const TableMappingSchema = z.object({
  tableSchema: SqlIdentifierSchema,
  tableName: SqlIdentifierSchema,
  timezone: TimezoneSchema,
  fieldMapping: FieldMappingSchema,
  emptyValues: EmptyValuesSchema,
  levelValueMap: LevelValueMapSchema,
  platformValueMap: PlatformValueMapSchema,
});

// ============================================
// Alta y edición
// ============================================

export const CreateDataSourceSchema = z.object({
  name: z.string().min(1).max(100),
  type: DataSourceTypeSchema,
  ...ConnectionConfigSchema.shape,
  ...TableMappingSchema.shape,
});

export type CreateDataSourceDto = z.infer<typeof CreateDataSourceSchema>;

// Edición completa. Sin contraseña se conserva la guardada.
export const UpdateDataSourceSchema = CreateDataSourceSchema.extend({
  password: ConnectionConfigSchema.shape.password.optional(),
});

export type UpdateDataSourceDto = z.infer<typeof UpdateDataSourceSchema>;

// ============================================
// Respuestas (nunca incluyen la contraseña)
// ============================================

const { password: _password, ...ConnectionWithoutPasswordShape } = ConnectionConfigSchema.shape;

export const DataSourceSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  type: DataSourceTypeSchema,
  ...ConnectionWithoutPasswordShape,
  hasPassword: z.boolean(),
  ...TableMappingSchema.shape,
  statusId: z.number().int(),
  lastCheckAt: z.string().datetime().nullable(),
  lastCheckOk: z.boolean().nullable(),
  lastCheckError: z.string().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type DataSourceDto = z.infer<typeof DataSourceSchema>;

// Fuentes disponibles para el selector (incluye la local con id 'local')
export const DataSourceSummarySchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  isLocal: z.boolean(),
});

export type DataSourceSummaryDto = z.infer<typeof DataSourceSummarySchema>;

// ============================================
// Introspección
// ============================================

export const TableInfoSchema = z.object({
  schema: z.string(),
  name: z.string(),
  type: z.enum(['TABLE', 'VIEW']),
});

export type TableInfo = z.infer<typeof TableInfoSchema>;

export const ColumnInfoSchema = z.object({
  name: z.string(),
  sqlType: z.string(),
  maxLength: z.number().int().min(-1).nullable(),
  nullable: z.boolean(),
});

export type ColumnInfo = z.infer<typeof ColumnInfoSchema>;

export const DistinctValueSchema = z.object({
  value: z.string().nullable(),
  count: z.number().int().min(0),
});

export type DistinctValue = z.infer<typeof DistinctValueSchema>;

// ============================================
// Configuración sin guardar (prueba de conexión, introspección, vista previa)
// Con dataSourceId y sin contraseña se usa la contraseña guardada.
// ============================================

const UnsavedConnectionShape = {
  dataSourceId: z.string().uuid().optional(),
  ...ConnectionConfigSchema.shape,
  password: ConnectionConfigSchema.shape.password.optional(),
};

function requirePasswordWithoutDataSourceId(
  data: { dataSourceId?: string; password?: string },
  ctx: z.RefinementCtx,
) {
  if (!data.dataSourceId && data.password === undefined) {
    ctx.addIssue({ code: 'custom', message: 'Contraseña obligatoria', path: ['password'] });
  }
}

// ============================================
// Prueba de conexión
// ============================================

export const ConnectionTestRequestSchema = z
  .object(UnsavedConnectionShape)
  .superRefine(requirePasswordWithoutDataSourceId);

export type ConnectionTestRequestDto = z.infer<typeof ConnectionTestRequestSchema>;

export const ConnectionTestResponseSchema = z.object({
  compatibilityLevel: z.number().int(),
  productVersion: z.string(),
});

export type ConnectionTestResponseDto = z.infer<typeof ConnectionTestResponseSchema>;

// ============================================
// Error 503: fuente inaccesible
// ============================================

export const DATA_SOURCE_UNAVAILABLE = 'DATA_SOURCE_UNAVAILABLE';

// Motivo normalizado, para que la web muestre el aviso traducido
export const DataSourceUnavailableReasonSchema = z.enum([
  'LOGIN_FAILED',
  'TIMEOUT',
  'UNREACHABLE',
  'CERTIFICATE',
  'UNKNOWN',
]);

export type DataSourceUnavailableReason = z.infer<typeof DataSourceUnavailableReasonSchema>;

export const DataSourceUnavailableErrorSchema = z.object({
  statusCode: z.literal(503),
  error: z.string(),
  code: z.literal(DATA_SOURCE_UNAVAILABLE),
  reason: DataSourceUnavailableReasonSchema,
  // null cuando se prueba una configuración sin guardar
  dataSourceName: z.string().nullable(),
  // Mensaje saneado: nunca incluye la contraseña ni el mensaje original del driver
  message: z.string(),
});

export type DataSourceUnavailableErrorDto = z.infer<typeof DataSourceUnavailableErrorSchema>;

// ============================================
// Error 403: el login de la fuente no tiene permisos (introspección)
// La web permite seguir con el mapeo manual.
// ============================================

export const DATA_SOURCE_PERMISSION_DENIED = 'DATA_SOURCE_PERMISSION_DENIED';

export const DataSourcePermissionDeniedErrorSchema = z.object({
  statusCode: z.literal(403),
  error: z.string(),
  code: z.literal(DATA_SOURCE_PERMISSION_DENIED),
  dataSourceName: z.string().nullable(),
  message: z.string(),
});

export type DataSourcePermissionDeniedErrorDto = z.infer<
  typeof DataSourcePermissionDeniedErrorSchema
>;

// ============================================
// Peticiones de introspección
// ============================================

const TableRefShape = {
  tableSchema: SqlIdentifierSchema,
  tableName: SqlIdentifierSchema,
};

export const IntrospectTablesRequestSchema = z
  .object(UnsavedConnectionShape)
  .superRefine(requirePasswordWithoutDataSourceId);

export type IntrospectTablesRequestDto = z.infer<typeof IntrospectTablesRequestSchema>;

export const IntrospectColumnsRequestSchema = z
  .object({ ...UnsavedConnectionShape, ...TableRefShape })
  .superRefine(requirePasswordWithoutDataSourceId);

export type IntrospectColumnsRequestDto = z.infer<typeof IntrospectColumnsRequestSchema>;

export const DistinctValuesRequestSchema = z
  .object({ ...UnsavedConnectionShape, ...TableRefShape, column: SqlIdentifierSchema })
  .superRefine(requirePasswordWithoutDataSourceId);

export type DistinctValuesRequestDto = z.infer<typeof DistinctValuesRequestSchema>;

// ============================================
// Vista previa
// ============================================

export const PreviewRequestSchema = z
  .object({
    ...UnsavedConnectionShape,
    ...TableMappingSchema.shape,
  })
  .superRefine(requirePasswordWithoutDataSourceId);

export type PreviewRequestDto = z.infer<typeof PreviewRequestSchema>;

export const PreviewResponseSchema = z.object({
  rows: z.array(ExceptionSchema),
});

export type PreviewResponseDto = z.infer<typeof PreviewResponseSchema>;
