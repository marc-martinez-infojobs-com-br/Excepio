# Fase 1: Configuración de fuentes de datos

> Especificación: [spec.md](./spec.md)

## Objetivo

El administrador puede dar de alta, probar, configurar (conexión, tabla, mapeo de campos y de valores, zona horaria) y gestionar fuentes SQL Server desde la web, con vista previa de 5 filas. En esta fase la web todavía no permite elegir la fuente para el listado.

## Progreso

> Al completar una tarea se marca `[x]` y se añade el hash corto del commit y la fecha, en el mismo commit de la tarea. Las tareas en curso se marcan con 🚧.

- [x] Task 1: Contenedor SQL Server de desarrollo y pruebas — d05f6d2 (2026-12-03)
- [x] Task 2: DTOs compartidos — 449ed4a (2026-12-03)
- [x] Task 3: Cifrado de credenciales — 76c0b0c (2026-12-03)
- [x] Task 4: Modelo y CRUD sin conexión — 159223b (2026-12-03)
- [x] Task 5: Conexión y prueba de conexión — a2005c1 (2026-12-03)
- [x] Task 6: Introspección — 5db6cff (2026-12-03)
- [x] Task 7: Row mapper, zona horaria y vista previa — 1d89122 (2026-12-03)
- [x] Task 8: Validación al guardar (2026-12-03)
- [ ] Task 9: Página de administración (listado y acciones)
- [ ] Task 10: Asistente – conexión y tabla
- [ ] Task 11: Asistente – campos, valores, vista previa y guardado
- [ ] Task 12: E2E y documentación

## Criterios de aceptación

- [ ] Se pueden crear desde la web "BRA – Exception Manager" y "BRA – Logs" contra el contenedor de pruebas.
- [ ] La contraseña nunca aparece en respuestas de la API.
- [ ] Un mapeo inválido devuelve 400 con errores por campo; uno válido se guarda.
- [ ] Se pueden añadir valores de nivel o plataforma a mano (p. ej. el portal 29) sin introspección.
- [ ] "Excepio (local)" aparece como primera fila de solo lectura en `/data-sources`.
- [ ] USUARIO recibe 403 en todos los endpoints de gestión y no ve la entrada de menú.
- [ ] Todos los tests (API, web, shared) pasan.

## Tareas

Cada tarea sigue TDD (test en rojo → implementación mínima → refactor) y termina en un commit aprobado.

### Task 1: Contenedor SQL Server de desarrollo y pruebas

- **Objetivo:** instancia SQL Server reproducible que imite las tablas reales.
- **Guía:**
  - Añadir a `docker-compose.yml` el servicio `sqlserver` (`mcr.microsoft.com/mssql/server:2022-latest`, `ACCEPT_EULA=Y`, `MSSQL_SA_PASSWORD` con valor por defecto solo para desarrollo, puerto configurable, healthcheck) y `sqlserver-init`, que ejecuta `docker/sqlserver/init.sql` con `sqlcmd -C`.
  - `init.sql` crea `EXCEPIO` con `COMPATIBILITY_LEVEL = 100` y las tablas `dbo.Exception_Manager` y `dbo.Logs` con los tipos de [spec §4](./spec.md#4-datos-de-referencia-entorno-de-desarrollo).
  - ~200 filas sintéticas (sin datos reales): valores `''` y `'0'`, varios `Fk_TypeId`/`Level`/`Fk_PortalId`/`ApplicationContext`, textos con `%`, `_` y `[`, fechas en 14 días.
  - Scripts raíz `pnpm db:mssql:up` y `db:mssql:down`. Documentar `MSSQL_TEST_URL` en `apps/api/.env.example`.
- **Tests:** ninguno (infraestructura).
- **Demo:** `pnpm db:mssql:up` y una consulta con `sqlcmd` devuelven las filas con compatibilidad 100.

### Task 2: DTOs compartidos

- **Objetivo:** contrato entre web y API.
- **Guía:**
  - `packages/shared/src/data-source.dto.ts` con los schemas de [spec §5.3](./spec.md#53-contratos-compartidos-excepioshared). Zona horaria validada con `Intl.supportedValuesOf('timeZone')`.
  - Relajar `id` de `ExceptionSchema` y `OccurrenceSchema` a `z.string().min(1)`.
  - Exportar desde `index.ts`.
- **Tests:** `src/__tests__/data-source.dto.spec.ts` (obligatorios, zona inválida, valores duplicados, `DataSourceDto` sin contraseña). Actualizar `exception.dto.spec.ts` para aceptar ids no UUID.
- **Demo:** los tests de shared pasan y el paquete compila.

### Task 3: Cifrado de credenciales

- **Objetivo:** cifrar y descifrar contraseñas de forma segura.
- **Guía:**
  - `apps/api/src/datasource/crypto/credential-cipher.service.ts` con AES-256-GCM, formato `v1:iv:tag:ciphertext`.
  - Clave desde `DATASOURCE_ENCRYPTION_KEY` (32 bytes en base64). La API no arranca si falta o no es válida.
  - Añadir la variable a `env.validation.ts`, `.env.example` y `docker-compose.prod.yml`.
  - Añadir el alias `@datasource/*` en `apps/api/tsconfig.json` y `vitest.config.ts`.
- **Tests:** roundtrip, texto manipulado, clave distinta, IV aleatorio, clave inválida.
- **Demo:** los tests unitarios pasan.

### Task 4: Modelo y CRUD sin conexión

- **Objetivo:** gestionar fuentes desde Swagger.
- **Guía:**
  - Modelo `DataSource` y enum en `schema.prisma` ([spec §5.2](./spec.md#52-modelo-prisma-datasource)); `prisma migrate dev`.
  - `DataSourceRepository` (token `DATA_SOURCE_REPOSITORY`) con implementaciones en memoria y Prisma.
  - `DataSourceService`: cifra al crear; sin contraseña en la actualización se conserva la guardada; borrado lógico; activación.
  - `DataSourceController` con el patrón de `PlatformController` (guards JWT + roles, Swagger). `DataSourceModule` registrado en `AppModule`.
- **Tests:** unitarios del servicio con el repositorio en memoria (la contraseña nunca sale; actualizar sin contraseña la conserva; id borrado → 404). Integración con supertest (USUARIO → 403).
- **Demo:** en Swagger se crea y lista una fuente sin contraseña.

### Task 5: Conexión y prueba de conexión

- **Objetivo:** validar credenciales contra un SQL Server real.
- **Guía:**
  - `pnpm --filter @excepio/api install mssql` y `pnpm --filter @excepio/api install -D @types/mssql`.
  - `MssqlConnectionFactory` según [spec §5.7](./spec.md#57-conexiones).
  - Errores normalizados en `DataSourceUnavailableError` → 503 `DATA_SOURCE_UNAVAILABLE` con mensaje saneado.
  - `POST /test-connection` y `POST /:id/test` (este actualiza `lastCheck*`). La respuesta incluye `compatibilityLevel`.
- **Tests:** unitarios con driver simulado (timeout → 503, credenciales malas → 503 sin contraseña en el mensaje, caché del pool). Integración si existe `MSSQL_TEST_URL`.
- **Demo:** la prueba contra el contenedor devuelve "ok, compat 100"; con contraseña incorrecta, 503.

### Task 6: Introspección

- **Objetivo:** alimentar los desplegables de tablas, columnas y valores.
- **Guía:**
  - `SqlServerIntrospectionService` con consultas a `sys.objects`, `sys.columns` y `sys.types` (compatibles con nivel 100).
  - `distinct-values`: valida la columna, `TOP 50` con `COUNT(*)` y `CAST(… AS nvarchar(200))` (válido para columnas `max`). Identificadores escapados como `[x]`.
  - Sin permisos → error claro; la UI permite continuar con el mapeo manual.
  - Endpoints `POST /introspect/tables`, `/columns`, `/distinct-values`.
- **Tests:** unitarios (tablas o columnas inexistentes rechazadas, escape de identificadores). Integración con el contenedor.
- **Demo:** columnas de `dbo.Logs` con tipos y valores distintos de `ApplicationContext`.

### Task 7: Row mapper, zona horaria y vista previa

- **Objetivo:** convertir filas externas en `ExceptionDto`.
- **Guía:**
  - `SqlServerQueryBuilder.preview()` (función pura): `SELECT TOP 5 <columnas mapeadas> FROM [schema].[tabla] ORDER BY <createdAt> DESC`.
  - `SqlServerRowMapper`: id a string; mapeo de nivel y plataforma con valores por defecto (2 y 0); vacíos → `null`; `metadata` como objeto con los valores no vacíos; fecha local de la fuente → UTC ISO.
  - Utilidad de zona horaria con `Intl` que contempla el horario de verano.
  - Endpoint `POST /preview`.
- **Tests:** mapper (vacíos, valores sin mapear, metadata), zona horaria (`Europe/Madrid`, `America/Sao_Paulo`, cambios de hora), builder.
- **Demo:** la vista previa de `Exception_Manager` devuelve 5 filas mapeadas, con `USERNAME '0'` como `null`.

### Task 8: Validación al guardar

- **Objetivo:** no permitir guardar fuentes rotas.
- **Guía:** reglas de [spec §5.6](./spec.md#56-validación-al-guardar) en `create` y `update`. 400 con errores por campo.
- **Tests:** unitarios de cada regla e integración de un POST inválido.
- **Demo:** guardar con una columna inventada devuelve 400 claro; un mapeo correcto se guarda.

### Task 9: Página de administración (listado y acciones)

- **Objetivo:** gestionar las fuentes desde la web.
- **Guía:**
  - `app/(dashboard)/data-sources/page.tsx` con `useRequireRole([UserRole.ADMINISTRADOR])`. Añadir `/data-sources` a `protectedRoutes` de `src/proxy.ts`. Entrada `adminOnly` en `web-nav` y `mobile-nav`.
  - Hooks `useDataSources` (`['data-sources']`) y `useDataSourceMutations`.
  - Tabla en escritorio y tarjetas en móvil: nombre, servidor/base de datos, tabla, estado, última comprobación, botón "Probar". **Primera fila "Excepio (local)" de solo lectura, sin acciones.**
  - Diálogos de borrado y activación; toasts.
  - Namespace `dataSources` y clave `navigation.dataSources` en `ca`, `es` y `en`.
- **Tests:** página (USUARIO sin acceso, listado con la fila local, estado vacío, acciones), hooks, navegación (entrada solo para administradores), `messages.spec.ts`.
- **Demo:** el administrador ve, prueba, borra y reactiva la fuente creada por API; el usuario básico no ve la entrada.

### Task 10: Asistente – conexión y tabla

- **Objetivo:** crear o editar una fuente hasta elegir la tabla.
- **Guía:**
  - `DataSourceWizard` con `Dialog`, react-hook-form y `zodResolver` con los schemas compartidos.
  - Paso 1 **Conexión**: nombre, host, puerto, base de datos, usuario, contraseña (en edición puede quedar vacía para conservarla), `encrypt`, `trustServerCertificate`, botón "Probar conexión".
  - Paso 2 **Tabla**: desplegable con las tablas de la introspección.
  - Hooks de introspección con `useMutation`.
- **Tests:** validación por paso, "Siguiente" bloqueado hasta que la prueba pasa, contraseña vacía no se envía en edición.
- **Demo:** el asistente conecta con el contenedor y lista sus tablas.

### Task 11: Asistente – campos, valores, vista previa y guardado

- **Objetivo:** completar la configuración desde la web.
- **Guía:**
  - Paso 3 **Campos**: un desplegable de columnas por campo con su tipo; obligatorios marcados; selección múltiple para `metadata`; edición de valores vacíos.
  - Paso 4 **Valores**: tabla editable por nivel y plataforma con columnas `valor | etiqueta | destino local | nº de filas` (el recuento solo si viene de la introspección). Botones "Cargar sugerencias" y "Añadir valor"; borrar entradas. Aviso de que lo no mapeado se trata como INFO o Desconocida.
  - Paso 5 **Vista previa y zona horaria**: selector de zona (UTC por defecto) y 5 filas con el componente de fila del listado.
  - Guardar; los errores 400 se muestran en el paso correspondiente.
- **Tests:** componentes de cada paso, montaje del payload, errores de servidor, entrada manual sin introspección.
- **Demo:** crear "BRA – Exception Manager" y "BRA – Logs" contra el contenedor, con el portal 29 añadido a mano.

### Task 12: E2E y documentación

- **Objetivo:** cubrir el flujo y documentarlo.
- **Guía:**
  - `apps/web/test/e2e/data-sources-admin.spec.ts` (se salta sin contenedor): el administrador crea una fuente con el asistente; el usuario básico no tiene acceso.
  - Actualizar `docs/ARCHITECTURE.md` (módulo, alias, flujo), `docs/DATABASE.md` (modelo `DataSource`), `docs/SCRIPTS.md` (`db:mssql:*`), `README.md` y la tabla E2E de `AGENTS.md`.
  - Guía para crear un login `db_datareader` en SQL Server.
- **Demo:** los E2E pasan con el contenedor levantado.
