# Fase 4: Mejoras y temas aplazados

> Especificación: [spec.md](./spec.md)

Cada punto es independiente. Se especifica y planifica en detalle cuando se decida abordarlo.

## Progreso

> Al completar un tema se marca `[x]` y se añade el hash corto del commit y la fecha. Los temas en curso se marcan con 🚧.

- [ ] 1. `total` de las agrupadas
- [ ] 2. Validación de entorno
- [ ] 3. Imports relativos
- [ ] 4. Permisos por usuario y fuente
- [ ] 5. Selección en el perfil
- [ ] 6. Ayuda con diccionarios externos
- [ ] 7. Crear plataforma desde el mapeo
- [ ] 8. Otros motores
- [ ] 9. Fuentes de varias tablas

## Temas

| # | Tema | Descripción | Origen |
|---|------|-------------|--------|
| 1 | `total` de las agrupadas | Hoy cuenta filas en lugar de grupos, en local y en externo. Usar `COUNT(*)` sobre la subconsulta agrupada y añadir tests en ambos repositorios | Bug detectado en `StatsService.getGroupedByMessage` |
| 2 | Validación de entorno | `env.validation.ts` no llama a `validateSync`, así que las variables no se validan al arrancar. Añadirlo | Investigación inicial |
| 3 | Imports relativos | 54 ficheros de `apps/api/src` y algunos de `apps/web` incumplen la regla de path aliases | Investigación inicial |
| 4 | Permisos por usuario y fuente | El administrador decide qué usuarios ven cada fuente. Tabla `UserDataSource` y filtros en `/available` y en los resolvers | Decisión D6 |
| 5 | Selección en el perfil | Guardar la fuente elegida en `User` para mantenerla entre dispositivos | Decisión D6 |
| 6 | Ayuda con diccionarios externos | Leer opcionalmente una tabla diccionario para proponer etiquetas en el mapeo de valores. Sin JOIN en tiempo de consulta y siempre como complemento al mapeo manual | Decisión D3 |
| 7 | Crear plataforma desde el mapeo | Crear una plataforma local a partir de una entrada del mapeo, usando su etiqueta como nombre | Fase 1, paso de valores |
| 8 | Otros motores | PostgreSQL o MySQL externos, aprovechando el enum `type` y una interfaz de builder por dialecto | Decisión D1 |
| 9 | Fuentes de varias tablas | `UNION ALL` con ids compuestos, si llega a hacer falta | Decisión D2 |
