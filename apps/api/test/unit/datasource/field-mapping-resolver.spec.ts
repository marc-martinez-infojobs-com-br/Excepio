import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import type { ColumnInfo, FieldMapping } from '@excepio/shared';
import { resolveFieldMapping } from '@datasource/sqlserver/field-mapping-resolver';

const columns: ColumnInfo[] = [
  { name: 'Pk_id', sqlType: 'int', maxLength: null, nullable: false },
  { name: 'MessageException', sqlType: 'varchar', maxLength: 500, nullable: false },
  { name: 'PublicationDate', sqlType: 'smalldatetime', maxLength: null, nullable: false },
  { name: 'Fk_TypeId', sqlType: 'tinyint', maxLength: null, nullable: false },
  { name: 'ClassName', sqlType: 'varchar', maxLength: 255, nullable: false },
];

const ref = (column: string) => ({ column, sqlType: 'varchar', maxLength: 10 });

const mapping: FieldMapping = {
  id: ref('pk_id'),
  message: ref('MessageException'),
  createdAt: ref('PublicationDate'),
  level: ref('FK_TYPEID'),
  metadata: [ref('ClassName')],
};

function fields(fn: () => unknown): string[] {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    const body = (error as BadRequestException).getResponse() as { errors: { field: string }[] };
    return body.errors.map((e) => e.field);
  }
  throw new Error('Expected an error');
}

describe('resolveFieldMapping', () => {
  it('should use the catalog name, type and length of each column', () => {
    const result = resolveFieldMapping(mapping, columns);

    expect(result.id).toEqual({ column: 'Pk_id', sqlType: 'int', maxLength: null });
    expect(result.level).toEqual({ column: 'Fk_TypeId', sqlType: 'tinyint', maxLength: null });
    expect(result.message).toEqual({ column: 'MessageException', sqlType: 'varchar', maxLength: 500 });
    expect(result.metadata).toEqual([{ column: 'ClassName', sqlType: 'varchar', maxLength: 255 }]);
  });

  it('should keep unmapped optional fields undefined', () => {
    const result = resolveFieldMapping(mapping, columns);
    expect(result.platform).toBeUndefined();
    expect(result.url).toBeUndefined();
  });

  it('should report every column that does not exist, with its path', () => {
    expect(
      fields(() =>
        resolveFieldMapping(
          { ...mapping, message: ref('Nope'), url: ref('AlsoNope'), metadata: [ref('ClassName'), ref('X')] },
          columns,
        ),
      ),
    ).toEqual(['fieldMapping.message.column', 'fieldMapping.url.column', 'fieldMapping.metadata.1.column']);
  });
});
