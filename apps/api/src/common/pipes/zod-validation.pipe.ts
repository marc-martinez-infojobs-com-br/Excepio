import { PipeTransform } from '@nestjs/common';
import type { z } from '@excepio/shared';
import { fieldErrorsException } from '@app/common/errors/field-errors';
import type { FieldError } from '@app/common/errors/field-errors';

export type { FieldError };

/**
 * Valida el valor con un schema de @excepio/shared.
 * Devuelve el valor parseado (sin claves desconocidas) o lanza 400 con un
 * error por campo. Los mensajes nunca incluyen los valores recibidos.
 *
 * Uso: @Body(new ZodValidationPipe(CreateDataSourceSchema)) dto: CreateDataSourceDto
 */
export class ZodValidationPipe<T extends z.ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.output<T> {
    const result = this.schema.safeParse(value);
    if (result.success) {
      return result.data;
    }

    throw fieldErrorsException(
      result.error.issues.map((issue) => ({
        field: issue.path.map(String).join('.'),
        message: issue.message,
      })),
    );
  }
}
