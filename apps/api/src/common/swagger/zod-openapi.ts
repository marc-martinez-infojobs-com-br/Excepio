import { z } from '@excepio/shared';
import type { ApiResponseSchemaHost } from '@nestjs/swagger';

// @nestjs/swagger no exporta SchemaObject; este tipo vale para @ApiBody y @ApiResponse
export type OpenApiSchema = ApiResponseSchemaHost['schema'];

/**
 * Convierte un schema de @excepio/shared en un schema OpenAPI 3.0 para Swagger,
 * así la documentación sale del mismo contrato que valida las peticiones.
 * - 'input': cuerpo de la petición
 * - 'output': respuesta
 */
export function toOpenApiSchema(schema: z.ZodType, io: 'input' | 'output'): OpenApiSchema {
  return z.toJSONSchema(schema, {
    target: 'openapi-3.0',
    io,
    unrepresentable: 'any',
  }) as OpenApiSchema;
}
