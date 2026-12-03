import { describe, it, expect } from 'vitest';
import {
  ConnectionConfigSchema,
  ConnectionTestRequestSchema,
  ConnectionTestResponseSchema,
  CreateDataSourceSchema,
  DATA_SOURCE_UNAVAILABLE,
  DataSourceSchema,
  DataSourceSummarySchema,
  DataSourceUnavailableErrorSchema,
  DATA_SOURCE_PERMISSION_DENIED,
  DataSourcePermissionDeniedErrorSchema,
  DistinctValuesRequestSchema,
  IntrospectColumnsRequestSchema,
  IntrospectTablesRequestSchema,
  PreviewRequestSchema,
  UpdateDataSourceSchema,
} from '../data-source.dto';

const column = (name: string, sqlType = 'varchar', maxLength: number | null = 255) => ({
  column: name,
  sqlType,
  maxLength,
});

const validConnection = {
  host: 'localhost',
  port: 1433,
  database: 'EXCEPIO',
  username: 'sa',
  password: 'secret',
  encrypt: true,
  trustServerCertificate: true,
};

const validCreate = {
  name: 'BRA – Exception Manager',
  type: 'SQLSERVER',
  ...validConnection,
  tableSchema: 'dbo',
  tableName: 'Exception_Manager',
  timezone: 'UTC',
  fieldMapping: {
    id: column('Pk_id', 'int', null),
    message: column('MessageException', 'varchar', 500),
    createdAt: column('PublicationDate', 'smalldatetime', null),
    level: column('Fk_TypeId', 'tinyint', null),
    platform: column('Fk_PortalId', 'int', null),
    userId: column('USERNAME', 'nvarchar', 200),
    metadata: [column('ClassName'), column('MethodName')],
  },
  emptyValues: ['', '0'],
  levelValueMap: [
    { value: '3', label: 'Warning', levelId: 3 },
    { value: '5', levelId: 4 },
  ],
  platformValueMap: [
    { value: '29', label: 'Portal 29', platformId: 1 },
    { value: '40', platformId: 2 },
  ],
};

const { password: _password, ...withoutPassword } = validCreate;

const validDataSource = {
  ...withoutPassword,
  id: '550e8400-e29b-41d4-a716-446655440000',
  hasPassword: true,
  statusId: 2,
  lastCheckAt: '2026-12-03T10:00:00.000Z',
  lastCheckOk: true,
  lastCheckError: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-02T10:00:00.000Z',
};

const issuePaths = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  (result.error?.issues ?? []).map((issue) => issue.path.join('.'));

describe('ConnectionConfigSchema', () => {
  it('should accept a valid connection', () => {
    expect(ConnectionConfigSchema.safeParse(validConnection).success).toBe(true);
  });

  it.each(['host', 'port', 'database', 'username', 'password', 'encrypt', 'trustServerCertificate'])(
    'should reject a connection without %s',
    (field) => {
      const { [field as keyof typeof validConnection]: _omit, ...rest } = validConnection;
      const result = ConnectionConfigSchema.safeParse(rest);
      expect(result.success).toBe(false);
      expect(issuePaths(result)).toContain(field);
    },
  );

  it.each([0, 65536, 1433.5])('should reject port %s', (port) => {
    expect(ConnectionConfigSchema.safeParse({ ...validConnection, port }).success).toBe(false);
  });

  it('should reject an empty host', () => {
    expect(ConnectionConfigSchema.safeParse({ ...validConnection, host: '' }).success).toBe(false);
  });
});

describe('CreateDataSourceSchema', () => {
  it('should accept a valid data source', () => {
    const result = CreateDataSourceSchema.safeParse(validCreate);
    expect(result.success).toBe(true);
  });

  it('should accept a data source with only the required field mappings', () => {
    const result = CreateDataSourceSchema.safeParse({
      ...validCreate,
      fieldMapping: {
        id: column('Id', 'int', null),
        message: column('Message', 'nvarchar', -1),
        createdAt: column('TimeStamp', 'datetime', null),
        level: column('Level', 'nvarchar', -1),
      },
      emptyValues: [],
      levelValueMap: [],
      platformValueMap: [],
    });
    expect(result.success).toBe(true);
  });

  describe('required fields', () => {
    it.each(['name', 'type', 'tableSchema', 'tableName', 'timezone', 'fieldMapping'])(
      'should reject a data source without %s',
      (field) => {
        const { [field as keyof typeof validCreate]: _omit, ...rest } = validCreate;
        const result = CreateDataSourceSchema.safeParse(rest);
        expect(result.success).toBe(false);
        expect(issuePaths(result)).toContain(field);
      },
    );

    it.each(['id', 'message', 'createdAt', 'level'])(
      'should reject a field mapping without %s',
      (field) => {
        const { [field as keyof typeof validCreate.fieldMapping]: _omit, ...rest } =
          validCreate.fieldMapping;
        const result = CreateDataSourceSchema.safeParse({ ...validCreate, fieldMapping: rest });
        expect(result.success).toBe(false);
        expect(issuePaths(result)).toContain(`fieldMapping.${field}`);
      },
    );

    it('should reject a column reference without a column name', () => {
      const result = CreateDataSourceSchema.safeParse({
        ...validCreate,
        fieldMapping: { ...validCreate.fieldMapping, message: column('') },
      });
      expect(result.success).toBe(false);
      expect(issuePaths(result)).toContain('fieldMapping.message.column');
    });

    it('should reject an unsupported type', () => {
      expect(CreateDataSourceSchema.safeParse({ ...validCreate, type: 'MYSQL' }).success).toBe(
        false,
      );
    });
  });

  describe('timezone', () => {
    it.each(['UTC', 'Europe/Madrid', 'America/Sao_Paulo'])('should accept %s', (timezone) => {
      expect(CreateDataSourceSchema.safeParse({ ...validCreate, timezone }).success).toBe(true);
    });

    it.each(['Europe/Atlantis', 'GMT+2', 'madrid', ''])('should reject %s', (timezone) => {
      const result = CreateDataSourceSchema.safeParse({ ...validCreate, timezone });
      expect(result.success).toBe(false);
      expect(issuePaths(result)).toContain('timezone');
    });
  });

  describe('value maps', () => {
    it('should reject duplicated level values', () => {
      const result = CreateDataSourceSchema.safeParse({
        ...validCreate,
        levelValueMap: [
          { value: '3', levelId: 3 },
          { value: '3', levelId: 4 },
        ],
      });
      expect(result.success).toBe(false);
      expect(issuePaths(result)).toContain('levelValueMap.1.value');
    });

    it('should reject duplicated platform values', () => {
      const result = CreateDataSourceSchema.safeParse({
        ...validCreate,
        platformValueMap: [
          { value: 'Bra.Api', platformId: 5 },
          { value: 'Bra.Web', platformId: 1 },
          { value: 'Bra.Api', platformId: 1 },
        ],
      });
      expect(result.success).toBe(false);
      expect(issuePaths(result)).toContain('platformValueMap.2.value');
    });

    it('should accept the same value in the level and platform maps', () => {
      const result = CreateDataSourceSchema.safeParse({
        ...validCreate,
        levelValueMap: [{ value: '3', levelId: 3 }],
        platformValueMap: [{ value: '3', platformId: 1 }],
      });
      expect(result.success).toBe(true);
    });

    it.each([0, 6, 2.5])('should reject levelId %s', (levelId) => {
      const result = CreateDataSourceSchema.safeParse({
        ...validCreate,
        levelValueMap: [{ value: '3', levelId }],
      });
      expect(result.success).toBe(false);
      expect(issuePaths(result)).toContain('levelValueMap.0.levelId');
    });

    it('should reject a negative platformId', () => {
      const result = CreateDataSourceSchema.safeParse({
        ...validCreate,
        platformValueMap: [{ value: '29', platformId: -1 }],
      });
      expect(result.success).toBe(false);
    });
  });

  it('should reject duplicated empty values', () => {
    const result = CreateDataSourceSchema.safeParse({ ...validCreate, emptyValues: ['0', '0'] });
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContain('emptyValues.1');
  });
});

describe('UpdateDataSourceSchema', () => {
  it('should accept an update without password', () => {
    const result = UpdateDataSourceSchema.safeParse(withoutPassword);
    expect(result.success).toBe(true);
  });

  it('should accept an update with a new password', () => {
    const result = UpdateDataSourceSchema.safeParse({ ...withoutPassword, password: 'new-secret' });
    expect(result.success).toBe(true);
  });

  it('should reject an empty password', () => {
    const result = UpdateDataSourceSchema.safeParse({ ...withoutPassword, password: '' });
    expect(result.success).toBe(false);
  });
});

describe('DataSourceSchema', () => {
  it('should accept a valid data source response', () => {
    expect(DataSourceSchema.safeParse(validDataSource).success).toBe(true);
  });

  it('should not define any password field', () => {
    const keys = Object.keys(DataSourceSchema.shape);
    expect(keys).toContain('hasPassword');
    expect(keys.filter((key) => key.toLowerCase().includes('password'))).toEqual(['hasPassword']);
  });

  it('should strip the password from parsed data', () => {
    const parsed = DataSourceSchema.parse({
      ...validDataSource,
      password: 'secret',
      passwordEncrypted: 'v1:iv:tag:ciphertext',
    });
    expect(parsed).not.toHaveProperty('password');
    expect(parsed).not.toHaveProperty('passwordEncrypted');
  });
});

describe('DataSourceSummarySchema', () => {
  it('should accept the local data source', () => {
    const result = DataSourceSummarySchema.safeParse({
      id: 'local',
      name: 'Excepio (local)',
      isLocal: true,
    });
    expect(result.success).toBe(true);
  });
});

describe('PreviewRequestSchema', () => {
  const { name: _name, type: _type, ...previewRequest } = validCreate;

  it('should accept an unsaved configuration with password', () => {
    expect(PreviewRequestSchema.safeParse(previewRequest).success).toBe(true);
  });

  it('should accept a saved data source id without password', () => {
    const { password: _omit, ...rest } = previewRequest;
    const result = PreviewRequestSchema.safeParse({
      ...rest,
      dataSourceId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(result.success).toBe(true);
  });

  it('should require the password when there is no data source id', () => {
    const { password: _omit, ...rest } = previewRequest;
    const result = PreviewRequestSchema.safeParse(rest);
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContain('password');
  });
});

describe('ConnectionTestRequestSchema', () => {
  const { password: _omit, ...withoutPassword } = validConnection;

  it('should accept an unsaved connection with password', () => {
    expect(ConnectionTestRequestSchema.safeParse(validConnection).success).toBe(true);
  });

  it('should accept a saved data source id without password', () => {
    const result = ConnectionTestRequestSchema.safeParse({
      ...withoutPassword,
      dataSourceId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(result.success).toBe(true);
  });

  it('should require the password when there is no data source id', () => {
    const result = ConnectionTestRequestSchema.safeParse(withoutPassword);
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContain('password');
  });

  it('should reject an invalid data source id', () => {
    const result = ConnectionTestRequestSchema.safeParse({ ...validConnection, dataSourceId: '1' });
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toContain('dataSourceId');
  });
});

describe('ConnectionTestResponseSchema', () => {
  it('should accept the compatibility level and product version', () => {
    const result = ConnectionTestResponseSchema.safeParse({
      compatibilityLevel: 100,
      productVersion: '16.0.4325.4',
    });
    expect(result.success).toBe(true);
  });
});

describe('DataSourceUnavailableErrorSchema', () => {
  const error = {
    statusCode: 503,
    error: 'Service Unavailable',
    code: DATA_SOURCE_UNAVAILABLE,
    reason: 'LOGIN_FAILED',
    dataSourceName: 'BRA – Logs',
    message: 'Login failed',
  };

  it('should accept a 503 error with a known reason', () => {
    expect(DataSourceUnavailableErrorSchema.safeParse(error).success).toBe(true);
  });

  it('should accept an error without data source name (unsaved configuration)', () => {
    const result = DataSourceUnavailableErrorSchema.safeParse({ ...error, dataSourceName: null });
    expect(result.success).toBe(true);
  });

  it('should reject an unknown reason', () => {
    const result = DataSourceUnavailableErrorSchema.safeParse({ ...error, reason: 'BOOM' });
    expect(result.success).toBe(false);
  });
});

describe('Introspection requests', () => {
  const { password: _omit, ...withoutPassword } = validConnection;
  const savedId = { dataSourceId: '550e8400-e29b-41d4-a716-446655440000' };
  const table = { tableSchema: 'dbo', tableName: 'Logs' };

  describe('IntrospectTablesRequestSchema', () => {
    it('should accept a connection with password', () => {
      expect(IntrospectTablesRequestSchema.safeParse(validConnection).success).toBe(true);
    });

    it('should accept a saved data source id without password', () => {
      const result = IntrospectTablesRequestSchema.safeParse({ ...withoutPassword, ...savedId });
      expect(result.success).toBe(true);
    });

    it('should require the password without data source id', () => {
      const result = IntrospectTablesRequestSchema.safeParse(withoutPassword);
      expect(issuePaths(result)).toContain('password');
    });
  });

  describe('IntrospectColumnsRequestSchema', () => {
    it('should accept a connection and a table', () => {
      const result = IntrospectColumnsRequestSchema.safeParse({ ...validConnection, ...table });
      expect(result.success).toBe(true);
    });

    it.each(['tableSchema', 'tableName'])('should require %s', (field) => {
      const { [field as keyof typeof table]: _drop, ...rest } = table;
      const result = IntrospectColumnsRequestSchema.safeParse({ ...validConnection, ...rest });
      expect(issuePaths(result)).toContain(field);
    });

    it('should require the password without data source id', () => {
      const result = IntrospectColumnsRequestSchema.safeParse({ ...withoutPassword, ...table });
      expect(issuePaths(result)).toContain('password');
    });

    it('should reject a table name longer than 128 characters', () => {
      const result = IntrospectColumnsRequestSchema.safeParse({
        ...validConnection,
        ...table,
        tableName: 'x'.repeat(129),
      });
      expect(issuePaths(result)).toContain('tableName');
    });
  });

  describe('DistinctValuesRequestSchema', () => {
    it('should accept a connection, a table and a column', () => {
      const result = DistinctValuesRequestSchema.safeParse({
        ...withoutPassword,
        ...savedId,
        ...table,
        column: 'ApplicationContext',
      });
      expect(result.success).toBe(true);
    });

    it('should require the column', () => {
      const result = DistinctValuesRequestSchema.safeParse({ ...validConnection, ...table });
      expect(issuePaths(result)).toContain('column');
    });
  });
});

describe('DataSourcePermissionDeniedErrorSchema', () => {
  it('should accept a 403 permission error', () => {
    const result = DataSourcePermissionDeniedErrorSchema.safeParse({
      statusCode: 403,
      error: 'Forbidden',
      code: DATA_SOURCE_PERMISSION_DENIED,
      dataSourceName: null,
      message: 'Sin permisos',
    });
    expect(result.success).toBe(true);
  });
});
