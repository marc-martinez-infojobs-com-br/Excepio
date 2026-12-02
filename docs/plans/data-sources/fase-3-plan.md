# Fase 3: Dashboard sobre fuentes externas

> Especificación: [spec.md](./spec.md) · Requiere: [fase 2](./fase-2-plan.md)

## Objetivo

`/dashboard` (totales con comparación, serie temporal, distribución por plataforma y agrupadas) funciona con cualquier fuente.

## Progreso

> Al completar una tarea se marca `[x]` y se añade el hash corto del commit y la fecha, en el mismo commit de la tarea. Las tareas en curso se marcan con 🚧.

- [ ] Task 1: Extraer `StatsRepository`
- [ ] Task 2: Expresiones de mapeo en SQL
- [ ] Task 3: Totales y distribución por plataforma
- [ ] Task 4: Serie temporal
- [ ] Task 5: Agrupadas
- [ ] Task 6: Conectar con la web y retirar el aviso

## Criterios de aceptación

- [ ] El dashboard local se comporta igual que antes de la fase.
- [ ] Con "BRA – Logs" y "BRA – Exception Manager" se ven los cuatro bloques del dashboard con datos correctos.
- [ ] Las agrupaciones temporales respetan la zona horaria de la fuente, incluidos los cambios de hora.
- [ ] Ya no existe el 501 ni el aviso de "no soportado".
- [ ] Todos los tests pasan.

## Tareas

### Task 1: Extraer `StatsRepository`

- **Objetivo:** desacoplar `StatsService` de Prisma sin cambiar comportamiento.
- **Guía:**
  - Interfaz `StatsRepository` (`getTotal`, `getByTime`, `getByPlatform`, `getGroupedByMessage`) con token `STATS_REPOSITORY`.
  - Mover las consultas actuales a `StatsPrismaRepository` tal cual. Implementación en memoria para tests.
  - `StatsService` usa `StatsRepositoryResolver` (mismo criterio que el de excepciones).
- **Tests:** los tests de stats existentes siguen pasando; unitarios del resolver.
- **Demo:** el dashboard local funciona igual.

### Task 2: Expresiones de mapeo en SQL

- **Objetivo:** agrupar por nivel y plataforma locales dentro de SQL Server.
- **Guía:** el builder genera `CASE WHEN col IN (@v…) THEN <levelId> … ELSE 2 END` para el nivel y lo mismo para la plataforma con `ELSE 0`.
- **Tests:** unitarios (texto SQL y parámetros).
- **Demo:** los tests pasan.

### Task 3: Totales y distribución por plataforma

- **Objetivo:** `/stats/total` y `/stats/by-platform` con fuente externa.
- **Guía:** período actual y anterior con la misma duración; `byLevel` con `GROUP BY` sobre el `CASE`; nombres de plataforma desde las plataformas locales (`Unknown` si no existe).
- **Tests:** unitarios e integración con el contenedor.
- **Demo:** los endpoints con el header devuelven datos correctos.

### Task 4: Serie temporal

- **Objetivo:** `/stats/by-time` con fuente externa.
- **Guía:** truncado con `DATEADD(x, DATEDIFF(x, 0, col), 0)` para hora, día, semana y mes (compatible con nivel 100), calculado en la zona de la fuente y convertido a UTC. Mismas reglas de granularidad automática que la versión local.
- **Tests:** unitarios (incluido el cambio de horario de verano) e integración.
- **Demo:** el gráfico se ve con datos del contenedor.

### Task 5: Agrupadas

- **Objetivo:** `/stats/grouped-by-message` con fuente externa.
- **Guía:** `GROUP BY` mensaje, nivel mapeado y plataforma mapeada; paginación con `ROW_NUMBER` ordenado por recuento; válido con columnas `nvarchar(max)`. El `total` mantiene la semántica de la versión local hasta la [fase 4](./fase-4-plan.md).
- **Tests:** unitarios e integración.
- **Demo:** la tabla de agrupadas funciona.

### Task 6: Conectar con la web y retirar el aviso

- **Objetivo:** dashboard completo con fuentes externas.
- **Guía:** quitar el guard de 501 y `DataSourceNotSupported`; añadir `dataSourceId` a las keys de los hooks de stats; un 503 muestra `DataSourceUnavailable`. Actualizar la documentación.
- **Tests:** actualizar los tests de las fases 2 y 3; E2E del dashboard con una fuente externa.
- **Demo:** el dashboard completo funciona con "BRA – Logs".
