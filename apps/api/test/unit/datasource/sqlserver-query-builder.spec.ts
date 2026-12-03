import { describe, it, expect } from 'vitest';
import type { FieldMapping } from '@excepio/shared';
import { SqlServerQueryBuilder } from '@datasource/sqlserver/sqlserver-query-builder';

const col = (column: string, sqlType = 'varchar', maxLength: number | null = 255) => ({
  column,
  sqlType,
  maxLength,
});

const exceptionManager: FieldMapping = {
  id: col('Pk_id', 'int', null),
  message: col('MessageException', 'varchar', 500),
  createdAt: col('PublicationDate', 'smalldatetime', null),
  level: col('Fk_TypeId', 'tinyint', null),
  platform: col('Fk_PortalId', 'int', null),
  userId: col('USERNAME', 'nvarchar', 200),
  metadata: [col('ClassName'), col('MethodName')],
};

const table = { tableSchema: 'dbo', tableName: 'Exception_Manager' };

describe('SqlServerQueryBuilder.preview', () => {
  it('should select the top 5 mapped columns ordered by date and id descending', () => {
    const query = SqlServerQueryBuilder.preview(table, exceptionManager);

    expect(query.text).toBe(
      'SELECT TOP 5 [Pk_id], [MessageException], [PublicationDate], [Fk_TypeId], [Fk_PortalId], [USERNAME], [ClassName], [MethodName] ' +
        'FROM [dbo].[Exception_Manager] ' +
        'ORDER BY [PublicationDate] DESC, [Pk_id] DESC',
    );
  });

  it('should not have parameters', () => {
    expect(SqlServerQueryBuilder.preview(table, exceptionManager).params).toEqual([]);
  });

  it('should select a column used by several fields only once', () => {
    const query = SqlServerQueryBuilder.preview(table, {
      ...exceptionManager,
      platform: undefined,
      userId: undefined,
      stackTrace: col('MessageException', 'varchar', 500),
      metadata: [col('messageexception', 'varchar', 500), col('ClassName')],
    });

    expect(query.text).toBe(
      'SELECT TOP 5 [Pk_id], [MessageException], [PublicationDate], [Fk_TypeId], [ClassName] ' +
        'FROM [dbo].[Exception_Manager] ORDER BY [PublicationDate] DESC, [Pk_id] DESC',
    );
  });

  it('should only select the required columns when nothing else is mapped', () => {
    const query = SqlServerQueryBuilder.preview(
      { tableSchema: 'dbo', tableName: 'Logs' },
      {
        id: col('Id', 'int', null),
        message: col('Message', 'nvarchar', -1),
        createdAt: col('TimeStamp', 'datetime', null),
        level: col('Level', 'nvarchar', -1),
      },
    );

    expect(query.text).toBe(
      'SELECT TOP 5 [Id], [Message], [TimeStamp], [Level] FROM [dbo].[Logs] ORDER BY [TimeStamp] DESC, [Id] DESC',
    );
  });

  it('should escape identifiers', () => {
    const query = SqlServerQueryBuilder.preview(
      { tableSchema: 'sch]ema', tableName: 'ta]ble' },
      { ...exceptionManager, metadata: [col('we]ird')] },
    );

    expect(query.text).toContain('FROM [sch]]ema].[ta]]ble]');
    expect(query.text).toContain('[we]]ird]');
  });

  it('should only use SQL compatible with level 100', () => {
    const { text } = SqlServerQueryBuilder.preview(table, exceptionManager);
    expect(text).not.toMatch(/OFFSET|FETCH|TRY_CAST|TRY_CONVERT|STRING_AGG|FORMAT\(|JSON_/i);
  });
});
