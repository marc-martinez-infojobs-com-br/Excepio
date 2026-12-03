# Especificación: Fuentes de datos externas

> Rama: `feature/external-data-sources`
> Planes por fase: [fase 1](./fase-1-plan.md) · [fase 2](./fase-2-plan.md) · [fase 3](./fase-3-plan.md) · [fase 4](./fase-4-plan.md)

## 1. Problema

Hoy la web solo muestra las excepciones guardadas en el PostgreSQL de Excepio. Queremos que también pueda leer excepciones de tablas externas (en primer lugar SQL Server), en solo lectura, usando un mapeo configurable de columnas y valores. El listado, los filtros, el detalle y el dashboard deben funcionar igual con cualquier fuente.

## 2. Alcance por fases

| Fase | Contenido | Resultado visible | Progreso |
|------|-----------|-------------------|----------|
| 1 | Configuración de fuentes | El administrador da de alta, prueba, mapea y gestiona fuentes SQL Server, con vista previa de 5 filas | 3/12 |
| 2 | Selector, listado y detalle | Cualquier usuario elige la fuente en la cabecera; `/issues` e `/issues/[id]` funcionan con fuentes externas. El dashboard muestra un aviso si la fuente es externa | 0/7 |
| 3 | Dashboard | `/dashboard` completo funciona con cualquier fuente | 0/6 |
| 4 | Pendientes | Mejoras independientes y temas aplazados | 0/9 |

El detalle de cada tarea está en la sección **Progreso** de su plan. El contador de esta tabla se actualiza en el mismo commit en que se marca una tarea.

## 3. Requisitos

### 3.1 Fuente local

- "Excepio (local)" es la fuente por defecto, con id fijo `local`.
- **No se guarda en la tabla `DataSource`**: usa la conexión de `DATABASE_URL` y el repositorio Prisma actual. No se puede editar, borrar ni desactivar.
- Se usa cuando la petición no trae `X-Data-Source`, cuando trae `local`, o cuando la fuente guardada en el navegador ya no existe o está desactivada.
- Aparece siempre como primera opción del selector y como **primera fila de solo lectura, sin acciones**, en la página de administración.
- El endpoint de ingesta `POST /api/exceptions` (API Key) escribe siempre en la base de datos local.

### 3.2 Fuentes externas

- Motor: **SQL Server**. El SQL generado debe funcionar con **nivel de compatibilidad 100** (SQL Server 2008).
- **Una fuente = una tabla.** Varias fuentes pueden apuntar a la misma base de datos.
- **Solo lectura.** Se recomienda usar un login con `db_datareader`.
- Credenciales **cifradas** en la base de datos local con AES-256-GCM. La clave está en `DATASOURCE_ENCRYPTION_KEY`. La contraseña **nunca** se devuelve por la API.
- **Zona horaria configurable por fuente**, UTC por defecto.
- Borrado lógico (`statusId` 4 = DELETED) y activación (`statusId` 2 = ACTIVE).

### 3.3 Gestión (solo ADMINISTRADOR)

- Alta, edición, borrado lógico y activación.
- Prueba de conexión, y estado de la última comprobación (`lastCheckAt`, `lastCheckOk`, `lastCheckError`).
- Configuración con introspección: desplegables de tablas y columnas, valores distintos de las columnas de nivel y plataforma, vista previa de 5 filas ya mapeadas.
- Si la introspección no tiene permisos, el administrador puede seguir con el mapeo manual.

### 3.4 Mapeo de campos

| Campo Excepio | Obligatorio | Notas |
|---------------|-------------|-------|
| `id` | Sí | Se convierte a string |
| `message` | Sí | Las ocurrencias se agrupan por este valor exacto |
| `createdAt` | Sí | Se convierte de la zona de la fuente a UTC |
| `level` | Sí | Con mapeo de valores (§3.5) |
| `platform` | No | Con mapeo de valores (§3.5) |
| `stackTrace`, `userId`, `url`, `userAgent`, `appVersion` | No | Sin mapear quedan `null` |
| `metadata` | No | **Varias columnas.** Se devuelve un objeto `{ columna: valor }` con los valores no vacíos. `metadataSearch` busca en todas |

- **Valores vacíos** configurables por fuente (por defecto `''`). Por ejemplo `'0'` en `Exception_Manager.USERNAME`. Se devuelven como `null` y se excluyen de `countAffectedUsers`.
- Para cada columna se guarda `{ column, sqlType, maxLength }`. El tipo lo fija siempre el servidor a partir de la introspección y se usa para enviar cada parámetro con su tipo exacto (`VarChar` / `NVarChar` / `Int`…), evitando conversiones implícitas que impiden usar índices.

### 3.5 Mapeo de valores (nivel y plataforma)

- **No depende de ningún diccionario externo.** Cada fuente tiene su propia lista de entradas editable a mano:
  `valor externo → etiqueta (opcional) → nivel local (1–5) | plataforma local`.
- Los valores distintos obtenidos por introspección (top 50 con recuento) **solo sirven para sugerir entradas**. Siempre se pueden añadir, editar o borrar entradas manualmente, aunque no haya permisos, el valor aún no exista en la tabla o quede fuera del top 50.
- Cada valor se valida contra el tipo de su columna (p. ej. `tinyint` → entero 0–255). No se admiten valores duplicados.
- Valores sin mapear: **nivel → INFO (2)**, **plataforma → Desconocida (0)**. La web ya contempla una plataforma desconocida.
- Con este mapeo, la web sigue trabajando con `levelId` y `platformId` locales, así que el listado, los filtros y el detalle no cambian.

### 3.6 Selección de fuente en la web

- Todos los usuarios autenticados ven todas las fuentes activas.
- El selector aparece en la cabecera **solo si hay más de una fuente** (la local más al menos una externa activa).
- La selección se guarda en `localStorage` (`excepio_data_source`) y se envía en cada petición en el header **`X-Data-Source`**. Se usa un header y no un query param porque el `ValidationPipe` global tiene `forbidNonWhitelisted`.
- Al cambiar de fuente se limpia el estado del listado (`excepio_issues_state`), se elimina de la caché lo dependiente de la fuente, y si se estaba en `/issues/[id]` se navega a `/issues`.

### 3.7 Errores

- Timeout de conexión y de petición: **10 s**.
- Fuente inaccesible → **503** con `{ code: 'DATA_SOURCE_UNAVAILABLE', dataSourceName }` y mensaje saneado (nunca incluye la contraseña). La web muestra un aviso traducido con el botón "Volver a Excepio (local)" y el selector sigue utilizable.
- Fuente inexistente o borrada en `X-Data-Source` → **404**.
- Fases 1–2: `/stats/*` con fuente externa → **501** `{ code: 'DATA_SOURCE_STATS_NOT_SUPPORTED' }`. El dashboard muestra un aviso y no hace peticiones. Se elimina en la fase 3.

## 4. Datos de referencia (entorno de desarrollo)

Servidor: SQL Server 2022, collation `SQL_Latin1_General_CP1_CI_AS`, servidor en UTC. Bases `EMP_BRA_AUX` y `EMP_BRA` con **compatibilidad 100**.

### 4.1 `EMP_BRA_AUX.dbo.Exception_Manager` (~2.100 filas)

Todas las columnas son `NOT NULL`; se usa `''` y `'0'` como vacío. PK `Pk_id`. Sin índice útil por fecha.

| Campo Excepio | Columna | Tipo |
|---------------|---------|------|
| id | `Pk_id` | int identity |
| message | `MessageException` | varchar(500) |
| createdAt | `PublicationDate` | smalldatetime |
| level | `Fk_TypeId` (valores 3, 5) | tinyint |
| platform | `Fk_PortalId` (valores 3, 4, 29, 40) | int |
| stackTrace | `GlobalException` | varchar(4000) |
| userId | `USERNAME` (`'0'` = vacío) | nvarchar(200) |
| url | `Url` | varchar(255) |
| userAgent | `UserAgent` | varchar(4000) |
| metadata | `InnerException`, `ClassName`, `MethodName`, `ServerHost`, `ServerIp`, `UrlRefer`, `ObjectState`, `Application` | varchar |

### 4.2 `EMP_BRA_AUX.dbo.Logs` (~17.000 filas)

Columnas `NULL`. PK `Id`, índice en `TimeStamp`.

| Campo Excepio | Columna | Tipo |
|---------------|---------|------|
| id | `Id` | int identity |
| message | `Message` | nvarchar(max) |
| createdAt | `TimeStamp` | datetime |
| level | `Level` | nvarchar(max) |
| platform | `ApplicationContext` (11 valores) | varchar(250) |
| stackTrace | `Exception` | nvarchar(max) |
| userId | — (`UserId` siempre `NULL`) | |
| url | `RequestPath` | varchar(500) |
| userAgent | `UserAgent` | varchar(4000) |
| metadata | `MessageTemplate`, `Properties`, `RequestParams`, `Headers`, `RemoteIp`, `MachineIp`, `MachineName`, `SourceContext`, `ExceptionDetail` | varios |

### 4.3 Diccionarios

`EMP_BRA.dbo.DIC_Platform` (ids 0–7, sistemas operativos) **no corresponde** a `Fk_PortalId`. No se usan diccionarios: el mapeo es manual (§3.5).

## 5. Diseño

### 5.1 Arquitectura

```mermaid
flowchart LR
  subgraph Web
    SEL[DataSourceSelector] --> CTX[DataSourceProvider<br/>localStorage]
    CTX --> AX[apiClient interceptor<br/>X-Data-Source]
    ADM[/data-sources admin/]
  end
  AX -->|GET /exceptions, /exceptions/:id, /stats/*| EC[Controllers]
  EC -->|@DataSourceId| ES[ExceptionService / StatsService]
  ES --> RES[RepositoryResolver]
  RES -->|local| PR[Prisma repositories] --> PG[(PostgreSQL)]
  RES -->|uuid| SR[SqlServer repositories]
  SR --> QB[SqlServerQueryBuilder<br/>puro, compat 100]
  SR --> RM[SqlServerRowMapper<br/>valores, tz, vacíos, metadata]
  SR --> POOL[MssqlConnectionFactory<br/>pool por fuente, timeout 10s] --> MS[(SQL Server)]
  ADM -->|CRUD, test, introspect, preview| DSC[DataSourceController ADMIN]
  DSC --> DSS[DataSourceService] --> DSR[DataSourceRepository] --> PG
  DSS --> CIPH[CredentialCipher AES-256-GCM]
  RES --> DSR
```

- El punto de extensión es la interfaz existente `ExceptionRepository` (`EXCEPTION_REPOSITORY`). `ExceptionSqlServerRepository` la implementa y un resolver elige el repositorio en cada petición. En la fase 3 se hace lo mismo con un nuevo `StatsRepository`.
- Nuevo módulo `apps/api/src/datasource` con alias `@datasource/*` (en `tsconfig.json` y `vitest.config.ts`).

### 5.2 Modelo Prisma `DataSource`

| Grupo | Campos |
|-------|--------|
| Identificación | `id` (uuid), `name`, `type` (enum `DataSourceType { SQLSERVER }`) |
| Conexión | `host`, `port`, `database`, `username`, `passwordEncrypted`, `encrypt`, `trustServerCertificate` |
| Tabla y mapeo | `tableSchema`, `tableName`, `timezone` (default `UTC`), `fieldMapping` (Json), `emptyValues` (Json), `levelValueMap` (Json `[{value, label?, levelId}]`), `platformValueMap` (Json `[{value, label?, platformId}]`) |
| Estado | `statusId` (FK `Status`), `lastCheckAt?`, `lastCheckOk?`, `lastCheckError?`, `createdAt`, `updatedAt` |

`fieldMapping`: `{ [campo]: { column, sqlType, maxLength } }`, con `metadata: [{ column, sqlType, maxLength }]`. Los valores del mapeo se guardan siempre como string y se convierten al tipo de la columna al construir la consulta.

### 5.3 Contratos compartidos (`@excepio/shared`)

- Nuevo `data-source.dto.ts`: `ConnectionConfig`, `ColumnRef`, `FieldMapping`, `ValueMapEntry`, `CreateDataSourceDto`, `UpdateDataSourceDto` (contraseña opcional), `DataSourceDto` (`hasPassword`, sin contraseña), `DataSourceSummaryDto` (`{ id, name, isLocal }`), `TableInfo`, `ColumnInfo`, `DistinctValue`, `PreviewRequestDto`, `PreviewResponseDto`.
- `ExceptionSchema.id` y `OccurrenceSchema.id` pasan de `uuid()` a `string().min(1)`, porque los ids externos pueden ser enteros.

### 5.4 Endpoints (`/api/data-sources`)

| Método y ruta | Roles | Fase | Descripción |
|---------------|-------|------|-------------|
| `GET /` | ADMIN | 1 | Lista (sin contraseña) |
| `GET /:id` | ADMIN | 1 | Detalle |
| `POST /` | ADMIN | 1 | Alta (valida el mapeo, §5.6) |
| `PATCH /:id` | ADMIN | 1 | Edición (sin contraseña → se conserva) |
| `DELETE /:id` | ADMIN | 1 | Borrado lógico |
| `POST /:id/activate` | ADMIN | 1 | Reactivar |
| `POST /test-connection` | ADMIN | 1 | Probar una configuración sin guardar |
| `POST /:id/test` | ADMIN | 1 | Probar una fuente guardada y actualizar `lastCheck*` |
| `POST /introspect/tables` | ADMIN | 1 | Tablas y vistas |
| `POST /introspect/columns` | ADMIN | 1 | Columnas con tipo, longitud y nulabilidad |
| `POST /introspect/distinct-values` | ADMIN | 1 | Top 50 valores con recuento |
| `POST /preview` | ADMIN | 1 | 5 filas mapeadas a `ExceptionDto` |
| `GET /available` | USUARIO, ADMIN | 2 | `[{ id: 'local', name, isLocal: true }, …activas]` |

Los endpoints de introspección y la vista previa aceptan una configuración sin guardar. Si se indica `dataSourceId` sin contraseña, reutilizan la guardada.

Endpoints existentes que pasan a aceptar `X-Data-Source`: `GET /exceptions`, `GET /exceptions/:id` (fase 2) y `GET /stats/*` (501 en fase 2, soportado en fase 3).

### 5.5 Generación de SQL (SQL Server, compatibilidad 100)

- **Prohibido**: `OFFSET … FETCH`, `TRY_CAST`, `TRY_CONVERT`, `STRING_AGG`, funciones JSON, `FORMAT`.
- **Paginación**: `ROW_NUMBER() OVER (ORDER BY createdAt DESC, id DESC)` en subconsulta y `WHERE rn BETWEEN @from AND @to`.
- **Fecha sin hora**: `CONVERT(date, col)`. **Truncado temporal** (fase 3): `DATEADD(x, DATEDIFF(x, 0, col), 0)`.
- **Identificadores**: validados contra la introspección al guardar y escapados como `[x]` (con `]` duplicado). Nunca se interpolan valores.
- **Valores**: siempre como parámetros con el tipo de la columna.
- **Filtros**:
  - `levelId = N` → `col IN (valores mapeados a N)`. Si N es el valor por defecto (INFO = 2) se añade `OR col NOT IN (todos los mapeados) OR col IS NULL`. Igual para la plataforma con 0.
  - `*Search` → `LIKE @p` con escape de `[`, `%` y `_`. La collation `CI_AS` ya ignora mayúsculas.
  - `metadataSearch` → `OR` de `LIKE` sobre todas las columnas de `metadata`.
  - `startDate`/`endDate` (UTC) → convertidas a la hora local de la fuente.
- **Zona horaria**: conversión en la API con `Intl` (sin dependencias nuevas), teniendo en cuenta el horario de verano.

### 5.6 Validación al guardar

- La conexión funciona y la tabla existe.
- Las columnas existen; el `sqlType` lo sobrescribe el servidor con el de la introspección.
- Los campos obligatorios están mapeados.
- Cada valor de mapeo es compatible con el tipo de su columna y no hay duplicados.
- `levelId` entre 1 y 5; `platformId` existente en las plataformas locales.
- Si algo falla → 400 con la lista de errores por campo.

### 5.7 Conexiones

- `mssql` (driver `tedious`). Un pool por fuente con clave `id + updatedAt`; se cierra al actualizar o borrar la fuente y en `onModuleDestroy`.
- Configuraciones sin guardar → conexión temporal que se cierra al terminar.
- `connectionTimeout` y `requestTimeout` de 10 s.

### 5.8 Web

- `@lib/data-source-storage.ts` (patrón de `auth-storage`) y cabecera `X-Data-Source` añadida en el interceptor de `api-client` cuando la fuente no es la local.
- `DataSourceProvider` dentro de `QueryProvider`; `DataSourceSelector` con `DropdownMenu` (patrón de `LanguageSelector`, icono `Database`, protegido con `mounted`) antes de `LanguageSelector`.
- Las query keys de excepciones (fase 2) y de stats (fase 3) incluyen `dataSourceId`.
- Página `/data-sources` (patrón de `/platforms`): `useRequireRole([ADMINISTRADOR])`, ruta en `protectedRoutes` de `proxy.ts`, entrada `adminOnly` en `web-nav` y `mobile-nav`.
- Asistente de alta/edición con `Dialog`, react-hook-form y `zodResolver` con los schemas compartidos.
- Namespace de traducciones `dataSources` en `ca`, `es` y `en`.

## 6. Seguridad

- Credenciales cifradas con AES-256-GCM, IV aleatorio de 12 bytes, formato `v1:iv:tag:ciphertext` (base64). La API no arranca si `DATASOURCE_ENCRYPTION_KEY` falta o no tiene 32 bytes.
- La contraseña nunca aparece en respuestas, logs ni mensajes de error.
- Gestión, introspección y vista previa solo para ADMINISTRADOR. `GET /available` devuelve solo `{ id, name, isLocal }`.
- Identificadores validados contra la introspección; valores parametrizados.
- Recomendación: login de solo lectura (`db_datareader`) en la base de datos externa.

## 7. Pruebas

- **TDD**: test primero en rojo, implementación mínima, refactor.
- **Unitarios** (Vitest): builder de SQL (texto y parámetros), mapper, zona horaria, cifrado, servicios con repositorios en memoria, componentes y hooks.
- **Integración API**: patrón actual (`NestFactory` + supertest + repositorios en memoria).
- **Integración SQL Server**: contenedor `sqlserver` en `docker-compose.yml` con la base `EXCEPIO` en compatibilidad 100 y tablas `Exception_Manager` y `Logs` con los tipos reales y ~200 filas sintéticas. Se ejecutan solo si existe `MSSQL_TEST_URL`.
- **E2E** (Playwright): se saltan si no hay contenedor.

## 8. Convenciones

- Imports con path aliases (nuevo `@datasource/*`), nunca relativos.
- Tipos de request/response en `@excepio/shared`.
- Dependencias con filtro: `pnpm --filter @excepio/api install …`.
- `pnpm --filter @excepio/api exec prisma migrate dev` tras cada cambio de schema.
- Textos visibles en los tres idiomas.
- **Un commit por tarea**, siempre con aprobación previa. Formato: `tipo(scope): descripción` (p. ej. `feat(api): …`), sin indicar la fase ni la tarea.
- **Seguimiento**: al empezar una tarea se marca con 🚧 en la sección Progreso de su plan. En el commit de la tarea se marca `[x]` con la fecha, y se actualiza el contador de la tabla de §2. Como el hash no se conoce hasta hacer el commit, se añade en el commit de la tarea siguiente (o en un commit `docs:` al cerrar la fase). Ejemplo: `- [x] Task 3: Cifrado de credenciales — a1b2c3d (2026-12-04)`.

## 9. Decisiones

| # | Decisión | Alternativas descartadas |
|---|----------|--------------------------|
| D1 | SQL Server como primer motor | PostgreSQL/MySQL externos (fase 4) |
| D2 | Una fuente = una tabla | `UNION ALL` de varias tablas (fase 4) |
| D3 | Mapeo de columnas por introspección + mapeo manual de valores | SQL libre; JOIN con diccionarios |
| D4 | Credenciales cifradas en la BD local | Solo variables de entorno |
| D5 | Solo lectura; la ingesta solo en local | Escritura en externas |
| D6 | Todas las fuentes visibles para todos; selección en el navegador | Permisos por usuario, selección en perfil (fase 4) |
| D7 | Header `X-Data-Source` | Query param (choca con `forbidNonWhitelisted`) |
| D8 | Error 503 visible, sin volver solo a la local | Fallback automático |
| D9 | `metadata` compuesta de varias columnas | Una sola columna JSON |
| D10 | Zona horaria por fuente, UTC por defecto | Siempre UTC |
| D11 | SQL compatible con nivel 100 | Exigir nivel ≥ 110 |
| D12 | Fuente local fija con id `local`, no persistida | Registro en `DataSource` |
