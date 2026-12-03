import { describe, it, expect, beforeEach } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import type { ColumnInfo, CreateDataSourceDto } from '@excepio/shared';
import { PlatformMemoryRepository } from '@platform/repository';
import { DataSourceValidator } from '@datasource/validation/data-source.validator';
import { seedPlatforms } from '@test/helpers/data-source-test-context';

const columns: ColumnInfo[] = [
  { name: 'Pk_id', sqlType: 'int', maxLength: null, nullable: false },
  { name: 'MessageException', sqlType: 'varchar', maxLength: 500, nullable: false },
  { name: 'PublicationDate', sqlType: 'smalldatetime', maxLength: null, nullable: false },
  { name: 'Fk_TypeId', sqlType: 'tinyint', maxLength: null, nullable: false },
  { name: 'Fk_PortalId', sqlType: 'int', maxLength: null, nullable: false },
  { name: 'USERNAME', sqlType: 'nvarchar', maxLength: 200, nullable: false },
  { name: 'Application', sqlType: 'varchar', maxLength: 10, nullable: false },
];

// El tipo y la longitud que envía la web no importan: los fija el catálogo
const ref = (column: string) => ({ column, sqlType: 'nvarchar', maxLength: -1 });

type Mapping = Pick<
  CreateDataSourceDto,
  'fieldMapping' | 'levelValueMap' | 'platformValueMap' | 'emptyValues'
>;

const valid: Mapping = {
  fieldMapping: {
    id: ref('Pk_id'),
    message: ref('MessageException'),
    createdAt: ref('PublicationDate'),
    level: ref('Fk_TypeId'),
    platform: ref('Fk_PortalId'),
    userId: ref('USERNAME'),
  },
  emptyValues: ['', '0'],
  levelValueMap: [
    { value: '3', levelId: 3 },
    { value: '5', levelId: 4 },
  ],
  platformValueMap: [
    { value: '29', label: 'Portal 29', platformId: 1 },
    { value: '40', platformId: 0 },
  ],
};

async function fieldsOf(promise: Promise<unknown>): Promise<string[]> {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(BadRequestException);
  const body = (error as BadRequestException).getResponse() as { errors: { field: string }[] };
  return body.errors.map((e) => e.field);
}

describe('DataSourceValidator', () => {
  let platforms: PlatformMemoryRepository;
  let validator: DataSourceValidator;

  beforeEach(() => {
    platforms = new PlatformMemoryRepository();
    seedPlatforms(platforms);
    validator = new DataSourceValidator(platforms);
  });

  it('should accept a valid mapping', async () => {
    await expect(validator.validate(valid, columns)).resolves.toBeDefined();
  });

  it('should overwrite sqlType and maxLength with the catalog', async () => {
    const result = await validator.validate(valid, columns);

    expect(result.fieldMapping.level).toEqual({ column: 'Fk_TypeId', sqlType: 'tinyint', maxLength: null });
    expect(result.fieldMapping.userId).toEqual({ column: 'USERNAME', sqlType: 'nvarchar', maxLength: 200 });
  });

  it('should store values in their canonical form for the column type', async () => {
    const result = await validator.validate(
      { ...valid, levelValueMap: [{ value: '05', levelId: 4 }] },
      columns,
    );
    expect(result.levelValueMap).toEqual([{ value: '5', levelId: 4 }]);
  });

  it('should keep labels', async () => {
    const result = await validator.validate(valid, columns);
    expect(result.platformValueMap[0]).toEqual({ value: '29', label: 'Portal 29', platformId: 1 });
  });

  describe('columns', () => {
    it('should reject columns that do not exist', async () => {
      const fields = await fieldsOf(
        validator.validate(
          {
            ...valid,
            fieldMapping: { ...valid.fieldMapping, message: ref('Inventada'), metadata: [ref('Otra')] },
          },
          columns,
        ),
      );
      expect(fields).toEqual(['fieldMapping.message.column', 'fieldMapping.metadata.0.column']);
    });

    it('should reject a createdAt column that is not a date', async () => {
      const fields = await fieldsOf(
        validator.validate(
          { ...valid, fieldMapping: { ...valid.fieldMapping, createdAt: ref('USERNAME') } },
          columns,
        ),
      );
      expect(fields).toEqual(['fieldMapping.createdAt.column']);
    });

    it('should reject a level column whose type cannot be mapped', async () => {
      const fields = await fieldsOf(
        validator.validate(
          { ...valid, fieldMapping: { ...valid.fieldMapping, level: ref('PublicationDate') } },
          columns,
        ),
      );
      expect(fields).toContain('fieldMapping.level.column');
    });
  });

  describe('value maps', () => {
    it('should reject level values that do not fit the column type', async () => {
      const fields = await fieldsOf(
        validator.validate(
          {
            ...valid,
            levelValueMap: [
              { value: '3', levelId: 3 },
              { value: '300', levelId: 4 },
              { value: 'Error', levelId: 4 },
            ],
          },
          columns,
        ),
      );
      expect(fields).toEqual(['levelValueMap.1.value', 'levelValueMap.2.value']);
    });

    it('should reject platform values longer than a text column', async () => {
      const fields = await fieldsOf(
        validator.validate(
          {
            ...valid,
            fieldMapping: { ...valid.fieldMapping, platform: ref('Application') },
            platformValueMap: [{ value: 'Demasiado largo', platformId: 1 }],
          },
          columns,
        ),
      );
      expect(fields).toEqual(['platformValueMap.0.value']);
    });

    it('should reject values that are equal for the column type ("5" and "05")', async () => {
      const fields = await fieldsOf(
        validator.validate(
          {
            ...valid,
            levelValueMap: [
              { value: '5', levelId: 4 },
              { value: '05', levelId: 5 },
            ],
          },
          columns,
        ),
      );
      expect(fields).toEqual(['levelValueMap.1.value']);
    });

    it('should reject text values that SQL Server considers equal (case and trailing spaces)', async () => {
      const fields = await fieldsOf(
        validator.validate(
          {
            ...valid,
            fieldMapping: { ...valid.fieldMapping, platform: ref('USERNAME') },
            platformValueMap: [
              { value: 'Bra.Api', platformId: 1 },
              { value: 'BRA.API ', platformId: 2 },
            ],
          },
          columns,
        ),
      );
      expect(fields).toEqual(['platformValueMap.1.value']);
    });

    it('should reject a platform that does not exist locally', async () => {
      const fields = await fieldsOf(
        validator.validate(
          { ...valid, platformValueMap: [{ value: '29', platformId: 99 }] },
          columns,
        ),
      );
      expect(fields).toEqual(['platformValueMap.0.platformId']);
    });

    it('should reject a deleted platform', async () => {
      await platforms.delete(2);

      const fields = await fieldsOf(
        validator.validate(
          { ...valid, platformValueMap: [{ value: '29', platformId: 2 }] },
          columns,
        ),
      );
      expect(fields).toEqual(['platformValueMap.0.platformId']);
    });

    it('should accept platform 0 (Desconocida)', async () => {
      await expect(
        validator.validate({ ...valid, platformValueMap: [{ value: '29', platformId: 0 }] }, columns),
      ).resolves.toBeDefined();
    });

    it('should reject platform values when the platform column is not mapped', async () => {
      const { platform: _p, ...withoutPlatform } = valid.fieldMapping;

      const fields = await fieldsOf(
        validator.validate({ ...valid, fieldMapping: withoutPlatform }, columns),
      );
      expect(fields).toEqual(['platformValueMap']);
    });

    it('should accept an empty platform map without platform column', async () => {
      const { platform: _p, ...withoutPlatform } = valid.fieldMapping;

      await expect(
        validator.validate({ ...valid, fieldMapping: withoutPlatform, platformValueMap: [] }, columns),
      ).resolves.toBeDefined();
    });
  });

  it('should report every error at once', async () => {
    const fields = await fieldsOf(
      validator.validate(
        {
          ...valid,
          fieldMapping: { ...valid.fieldMapping, url: ref('Inventada') },
          levelValueMap: [{ value: 'x', levelId: 4 }],
          platformValueMap: [{ value: '29', platformId: 99 }],
        },
        columns,
      ),
    );
    expect(fields).toEqual([
      'fieldMapping.url.column',
      'levelValueMap.0.value',
      'platformValueMap.0.platformId',
    ]);
  });
});
