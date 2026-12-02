# Fase 2: Selector, listado y detalle

> Especificación: [spec.md](./spec.md) · Requiere: [fase 1](./fase-1-plan.md)

## Objetivo

Cualquier usuario elige la fuente en la cabecera, y `/issues` e `/issues/[id]` funcionan con fuentes externas: filtros, paginación, ocurrencias, usuarios afectados y gráfico de 7 días. El dashboard muestra un aviso cuando la fuente es externa.

## Progreso

> Al completar una tarea se marca `[x]` y se añade el hash corto del commit y la fecha, en el mismo commit de la tarea. Las tareas en curso se marcan con 🚧.

- [ ] Task 1: Builder de listado
- [ ] Task 2: Builder de detalle
- [ ] Task 3: `ExceptionSqlServerRepository` y resolver
- [ ] Task 4: `GET /data-sources/available` y 501 en stats
- [ ] Task 5: Selector en la web
- [ ] Task 6: Estados de error y aviso en el dashboard
- [ ] Task 7: E2E y documentación

## Criterios de aceptación

- [ ] Sin `X-Data-Source` (o con `local`) todo funciona exactamente igual que antes.
- [ ] Con una fuente externa, el listado admite todos los filtros actuales y la paginación.
- [ ] El detalle muestra ocurrencias, usuarios afectados y el gráfico de 7 días.
- [ ] El selector solo aparece con más de una fuente activa y recuerda la selección.
- [ ] Una fuente caída muestra un aviso con "Volver a Excepio (local)".
- [ ] `/stats/*` con fuente externa devuelve 501 y el dashboard muestra un aviso sin hacer peticiones.
- [ ] Todos los tests pasan.

## Tareas

### Task 1: Builder de listado

- **Objetivo:** SQL de listado compatible con nivel 100.
- **Guía:**
  - `list`: subconsulta con `ROW_NUMBER() OVER (ORDER BY createdAt DESC, id DESC)` y `WHERE rn BETWEEN`. También `count` y `findById` (parámetro con el tipo de la columna id).
  - Filtros según [spec §5.5](./spec.md#55-generación-de-sql-sql-server-compatibilidad-100): nivel y plataforma con valor por defecto, `*Search` con `LIKE` escapado, `metadataSearch` como `OR`, fechas convertidas a la zona de la fuente.
- **Tests:** unitarios exhaustivos (texto SQL y parámetros; sin `OFFSET` ni `TRY_CAST`). Integración contra el contenedor con compatibilidad 100.
- **Demo:** los tests pasan contra el contenedor.

### Task 2: Builder de detalle

- **Objetivo:** SQL del detalle.
- **Guía:** `countAffectedUsers` (`COUNT(DISTINCT)` excluyendo vacíos), `findOccurrencesByMessage` (`TOP n`), `countOccurrencesByDay` (`CONVERT(date)` en la zona de la fuente; días sin datos a 0), `countTotalOccurrences`.
- **Tests:** unitarios e integración.
- **Demo:** los tests pasan.

### Task 3: `ExceptionSqlServerRepository` y resolver

- **Objetivo:** `GET /exceptions` y `GET /exceptions/:id` funcionan con `X-Data-Source`.
- **Guía:**
  - `ExceptionSqlServerRepository` implementa `ExceptionRepository` con el builder y el mapper. `create` lanza error (solo lectura). `platformName` y `platformIcon` salen de las plataformas locales.
  - `ExceptionRepositoryResolver`: `local` o sin header → Prisma; uuid de fuente activa → SQL Server; inexistente o borrada → 404.
  - Decorador `@DataSourceId()` que lee el header. `ExceptionService.findAll` y `findByIdWithDetails` reciben `dataSourceId`; `create` no cambia.
  - Revisar que CORS permite `X-Data-Source` (añadirlo si `allowedHeaders` es explícito).
- **Tests:** actualizar unitarios de `ExceptionService` y del controlador para usar el resolver con repositorios en memoria; unitarios del resolver; integración con el contenedor (filtros, paginación, detalle).
- **Demo:** `curl` con el header lista y detalla excepciones del contenedor; sin header, igual que hoy.

### Task 4: `GET /data-sources/available` y 501 en stats

- **Objetivo:** exponer las fuentes a todos los usuarios y bloquear stats externas.
- **Guía:**
  - `GET /data-sources/available` (USUARIO y ADMIN): `[{ id: 'local', name: 'Excepio (local)', isLocal: true }, …activas]`.
  - Guard en `StatsController`: con fuente externa → `NotImplementedException` `{ code: 'DATA_SOURCE_STATS_NOT_SUPPORTED' }`.
- **Tests:** unitarios e integración (USUARIO → 200 en `/available`; `/stats/total` con y sin header).
- **Demo:** `/available` devuelve la local más las activas; `/stats/total` con fuente externa → 501.

### Task 5: Selector en la web

- **Objetivo:** cambiar de fuente desde la cabecera.
- **Guía:**
  - `@lib/data-source-storage.ts` (clave `excepio_data_source`). El interceptor de `api-client` añade `X-Data-Source` si la fuente no es la local.
  - Hook `useAvailableDataSources` (`['data-sources', 'available']`).
  - `DataSourceProvider` dentro de `QueryProvider`: expone `selected`, `isExternal` y `select()`; si la fuente guardada ya no está disponible vuelve a la local; al cambiar limpia `excepio_issues_state`, elimina de la caché `exceptions` y `exception`, y redirige de `/issues/[id]` a `/issues`.
  - Añadir `dataSourceId` a las keys de `useExceptions` y `useExceptionDetail`.
  - `DataSourceSelector` con `DropdownMenu`, icono `Database`, protegido con `mounted`, visible solo con más de una fuente, antes de `LanguageSelector` en `app/(dashboard)/layout.tsx`.
  - Traducciones en `ca`, `es` y `en`.
- **Tests:** storage, interceptor, provider (vuelta a la local, limpieza de caché y estado), selector (oculto con una fuente, marca la activa), keys de los hooks.
- **Demo:** al elegir una fuente externa, `/issues` muestra los datos de SQL Server con filtros y paginación, y el detalle funciona.

### Task 6: Estados de error y aviso en el dashboard

- **Objetivo:** la web no se rompe si la fuente falla o la función no existe.
- **Guía:**
  - `DataSourceUnavailable` para un 503 `DATA_SOURCE_UNAVAILABLE` en listado y detalle, con el botón "Volver a Excepio (local)".
  - `DataSourceNotSupported` en el dashboard si `isExternal`, con el mismo botón; hooks de stats con `enabled: false`.
  - Traducciones en los tres idiomas.
- **Tests:** componentes y páginas con hooks simulados (503 → aviso; fuente externa → dashboard con aviso y sin peticiones).
- **Demo:** con el contenedor parado, `/issues` muestra el aviso y el botón vuelve a la local.

### Task 7: E2E y documentación

- **Objetivo:** cubrir el flujo de consulta.
- **Guía:**
  - `apps/web/test/e2e/data-sources.spec.ts` (se salta sin contenedor): seleccionar fuente, listado con filtros, detalle, aviso del dashboard; el usuario básico ve el selector.
  - Actualizar `docs/ARCHITECTURE.md` (header `X-Data-Source`, resolver), `README.md` y la tabla E2E de `AGENTS.md`.
- **Demo:** los E2E pasan.
