import { BadRequestException } from '@nestjs/common';

export interface FieldError {
  field: string;
  message: string;
}

/**
 * 400 con un error por campo. Mismo formato en la validación de schemas y en
 * las comprobaciones contra la fuente de datos:
 * { statusCode, error, message: ['campo: mensaje'], errors: [{ field, message }] }
 */
export function fieldErrorsException(errors: FieldError[]): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    message: errors.map((error) => `${error.field}: ${error.message}`),
    errors,
  });
}
