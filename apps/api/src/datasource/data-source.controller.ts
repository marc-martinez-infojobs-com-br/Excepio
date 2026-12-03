import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  ColumnInfoSchema,
  ConnectionTestRequestSchema,
  ConnectionTestResponseSchema,
  CreateDataSourceSchema,
  DataSourcePermissionDeniedErrorSchema,
  DataSourceSchema,
  DataSourceUnavailableErrorSchema,
  DistinctValueSchema,
  DistinctValuesRequestSchema,
  IntrospectColumnsRequestSchema,
  IntrospectTablesRequestSchema,
  PreviewRequestSchema,
  PreviewResponseSchema,
  TableInfoSchema,
  UpdateDataSourceSchema,
  UserRole,
  z,
} from '@excepio/shared';
import type {
  ColumnInfo,
  ConnectionTestRequestDto,
  ConnectionTestResponseDto,
  CreateDataSourceDto,
  DataSourceDto,
  DistinctValue,
  DistinctValuesRequestDto,
  IntrospectColumnsRequestDto,
  IntrospectTablesRequestDto,
  PreviewRequestDto,
  PreviewResponseDto,
  TableInfo,
  UpdateDataSourceDto,
} from '@excepio/shared';
import { JwtAuthGuard } from '@auth/guards/jwt-auth.guard';
import { RolesGuard } from '@auth/guards/roles.guard';
import { Roles } from '@auth/decorators/roles.decorator';
import { ZodValidationPipe } from '@app/common/pipes/zod-validation.pipe';
import { toOpenApiSchema } from '@app/common/swagger/zod-openapi';
import { DataSourceService } from '@datasource/data-source.service';

const DATA_SOURCE_RESPONSE = toOpenApiSchema(DataSourceSchema, 'output');
const DATA_SOURCE_LIST_RESPONSE = toOpenApiSchema(z.array(DataSourceSchema), 'output');
const CONNECTION_TEST_RESPONSE = toOpenApiSchema(ConnectionTestResponseSchema, 'output');
const UNAVAILABLE_RESPONSE = toOpenApiSchema(DataSourceUnavailableErrorSchema, 'output');
const PERMISSION_RESPONSE = toOpenApiSchema(DataSourcePermissionDeniedErrorSchema, 'output');
const TABLES_RESPONSE = toOpenApiSchema(z.array(TableInfoSchema), 'output');
const COLUMNS_RESPONSE = toOpenApiSchema(z.array(ColumnInfoSchema), 'output');
const DISTINCT_VALUES_RESPONSE = toOpenApiSchema(z.array(DistinctValueSchema), 'output');
const PREVIEW_RESPONSE = toOpenApiSchema(PreviewResponseSchema, 'output');

const ID_PARAM = { name: 'id', type: 'string', format: 'uuid', description: 'ID de la fuente' };

/**
 * Gestión de fuentes de datos externas. Solo ADMINISTRADOR.
 * Los cuerpos se validan con los schemas de @excepio/shared (ZodValidationPipe).
 * Ninguna respuesta incluye la contraseña: solo `hasPassword`.
 */
@ApiTags('Data Sources')
@Controller('data-sources')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMINISTRADOR)
@ApiBearerAuth('JWT-auth')
@ApiResponse({ status: 401, description: 'No autenticado' })
@ApiResponse({ status: 403, description: 'Acceso denegado - Solo ADMINISTRADOR' })
export class DataSourceController {
  constructor(
    @Inject(DataSourceService)
    private readonly dataSourceService: DataSourceService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Obtener todas las fuentes de datos (incluidas las eliminadas)' })
  @ApiResponse({ status: 200, description: 'Lista de fuentes', schema: DATA_SOURCE_LIST_RESPONSE })
  async findAll(): Promise<DataSourceDto[]> {
    return this.dataSourceService.findAll();
  }

  @Post('test-connection')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Probar una configuración sin guardar',
    description:
      'Usa una conexión temporal. Con dataSourceId y sin contraseña se usa la contraseña guardada. No modifica la fuente.',
  })
  @ApiBody({ schema: toOpenApiSchema(ConnectionTestRequestSchema, 'input') })
  @ApiResponse({ status: 200, description: 'Conexión correcta', schema: CONNECTION_TEST_RESPONSE })
  @ApiResponse({ status: 400, description: 'Datos no válidos (errores por campo)' })
  @ApiResponse({ status: 404, description: 'dataSourceId no encontrado o eliminado' })
  @ApiResponse({ status: 503, description: 'No se puede conectar', schema: UNAVAILABLE_RESPONSE })
  async testConnection(
    @Body(new ZodValidationPipe(ConnectionTestRequestSchema)) dto: ConnectionTestRequestDto,
  ): Promise<ConnectionTestResponseDto> {
    return this.dataSourceService.testConnection(dto);
  }

  @Post('introspect/tables')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Tablas y vistas de una configuración sin guardar',
    description: 'Con dataSourceId y sin contraseña se usa la contraseña guardada.',
  })
  @ApiBody({ schema: toOpenApiSchema(IntrospectTablesRequestSchema, 'input') })
  @ApiResponse({ status: 200, description: 'Tablas y vistas', schema: TABLES_RESPONSE })
  @ApiResponse({ status: 400, description: 'Datos no válidos (errores por campo)' })
  @ApiResponse({ status: 403, description: 'Sin rol ADMINISTRADOR, o el login de la fuente no tiene permisos (code DATA_SOURCE_PERMISSION_DENIED)', schema: PERMISSION_RESPONSE })
  @ApiResponse({ status: 503, description: 'No se puede conectar', schema: UNAVAILABLE_RESPONSE })
  async introspectTables(
    @Body(new ZodValidationPipe(IntrospectTablesRequestSchema)) dto: IntrospectTablesRequestDto,
  ): Promise<TableInfo[]> {
    return this.dataSourceService.introspectTables(dto);
  }

  @Post('introspect/columns')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Columnas de una tabla con tipo, longitud y nulabilidad' })
  @ApiBody({ schema: toOpenApiSchema(IntrospectColumnsRequestSchema, 'input') })
  @ApiResponse({ status: 200, description: 'Columnas', schema: COLUMNS_RESPONSE })
  @ApiResponse({ status: 400, description: 'Datos no válidos o la tabla no existe (tableName)' })
  @ApiResponse({ status: 403, description: 'Sin rol ADMINISTRADOR, o el login de la fuente no tiene permisos', schema: PERMISSION_RESPONSE })
  @ApiResponse({ status: 503, description: 'No se puede conectar', schema: UNAVAILABLE_RESPONSE })
  async introspectColumns(
    @Body(new ZodValidationPipe(IntrospectColumnsRequestSchema)) dto: IntrospectColumnsRequestDto,
  ): Promise<ColumnInfo[]> {
    return this.dataSourceService.introspectColumns(dto);
  }

  @Post('introspect/distinct-values')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Los 50 valores más frecuentes de una columna, con su número de filas' })
  @ApiBody({ schema: toOpenApiSchema(DistinctValuesRequestSchema, 'input') })
  @ApiResponse({ status: 200, description: 'Valores con recuento', schema: DISTINCT_VALUES_RESPONSE })
  @ApiResponse({ status: 400, description: 'Datos no válidos, o la tabla o la columna no existen' })
  @ApiResponse({ status: 403, description: 'Sin rol ADMINISTRADOR, o el login de la fuente no tiene permisos', schema: PERMISSION_RESPONSE })
  @ApiResponse({ status: 503, description: 'No se puede conectar', schema: UNAVAILABLE_RESPONSE })
  async introspectDistinctValues(
    @Body(new ZodValidationPipe(DistinctValuesRequestSchema)) dto: DistinctValuesRequestDto,
  ): Promise<DistinctValue[]> {
    return this.dataSourceService.introspectDistinctValues(dto);
  }

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Vista previa: las 5 filas más recientes ya mapeadas',
    description:
      'Acepta una configuración sin guardar. Con dataSourceId y sin contraseña se usa la contraseña guardada.',
  })
  @ApiBody({ schema: toOpenApiSchema(PreviewRequestSchema, 'input') })
  @ApiResponse({ status: 200, description: 'Filas mapeadas a ExceptionDto', schema: PREVIEW_RESPONSE })
  @ApiResponse({ status: 400, description: 'Datos no válidos, o la tabla o alguna columna no existen' })
  @ApiResponse({ status: 403, description: 'Sin rol ADMINISTRADOR, o el login de la fuente no tiene permisos', schema: PERMISSION_RESPONSE })
  @ApiResponse({ status: 503, description: 'No se puede conectar', schema: UNAVAILABLE_RESPONSE })
  async preview(
    @Body(new ZodValidationPipe(PreviewRequestSchema)) dto: PreviewRequestDto,
  ): Promise<PreviewResponseDto> {
    return this.dataSourceService.preview(dto);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Obtener una fuente de datos por ID' })
  @ApiParam(ID_PARAM)
  @ApiResponse({ status: 200, description: 'Fuente encontrada', schema: DATA_SOURCE_RESPONSE })
  @ApiResponse({ status: 400, description: 'ID no válido' })
  @ApiResponse({ status: 404, description: 'Fuente no encontrada o eliminada' })
  async findById(@Param('id', ParseUUIDPipe) id: string): Promise<DataSourceDto> {
    return this.dataSourceService.findById(id);
  }

  @Post()
  @ApiOperation({ summary: 'Crear una fuente de datos (la contraseña se guarda cifrada)' })
  @ApiBody({ schema: toOpenApiSchema(CreateDataSourceSchema, 'input') })
  @ApiResponse({ status: 201, description: 'Fuente creada', schema: DATA_SOURCE_RESPONSE })
  @ApiResponse({ status: 400, description: 'Datos no válidos (errores por campo)' })
  async create(
    @Body(new ZodValidationPipe(CreateDataSourceSchema)) dto: CreateDataSourceDto,
  ): Promise<DataSourceDto> {
    return this.dataSourceService.create(dto);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Actualizar una fuente de datos (sin contraseña se conserva la guardada)',
  })
  @ApiParam(ID_PARAM)
  @ApiBody({ schema: toOpenApiSchema(UpdateDataSourceSchema, 'input') })
  @ApiResponse({ status: 200, description: 'Fuente actualizada', schema: DATA_SOURCE_RESPONSE })
  @ApiResponse({ status: 400, description: 'Datos no válidos (errores por campo)' })
  @ApiResponse({ status: 404, description: 'Fuente no encontrada o eliminada' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(UpdateDataSourceSchema)) dto: UpdateDataSourceDto,
  ): Promise<DataSourceDto> {
    return this.dataSourceService.update(id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Eliminar una fuente de datos (borrado lógico)' })
  @ApiParam(ID_PARAM)
  @ApiResponse({ status: 200, description: 'Fuente eliminada', schema: DATA_SOURCE_RESPONSE })
  @ApiResponse({ status: 404, description: 'Fuente no encontrada' })
  async delete(@Param('id', ParseUUIDPipe) id: string): Promise<DataSourceDto> {
    return this.dataSourceService.delete(id);
  }

  @Post(':id/activate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Activar una fuente de datos eliminada' })
  @ApiParam(ID_PARAM)
  @ApiResponse({ status: 200, description: 'Fuente activada', schema: DATA_SOURCE_RESPONSE })
  @ApiResponse({ status: 404, description: 'Fuente no encontrada' })
  async activate(@Param('id', ParseUUIDPipe) id: string): Promise<DataSourceDto> {
    return this.dataSourceService.activate(id);
  }

  @Post(':id/test')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Probar una fuente guardada',
    description: 'Guarda el resultado en lastCheckAt, lastCheckOk y lastCheckError.',
  })
  @ApiParam(ID_PARAM)
  @ApiResponse({ status: 200, description: 'Conexión correcta', schema: CONNECTION_TEST_RESPONSE })
  @ApiResponse({ status: 404, description: 'Fuente no encontrada o eliminada' })
  @ApiResponse({ status: 503, description: 'No se puede conectar', schema: UNAVAILABLE_RESPONSE })
  async test(@Param('id', ParseUUIDPipe) id: string): Promise<ConnectionTestResponseDto> {
    return this.dataSourceService.test(id);
  }
}
