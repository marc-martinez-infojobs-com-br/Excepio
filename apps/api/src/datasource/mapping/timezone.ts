const DAY_MS = 24 * 60 * 60 * 1000;

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    // Lanza RangeError si la zona no existe
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/**
 * Desfase (ms) de la zona en un instante: hora local - UTC. Incluye el horario de verano.
 */
function offsetAt(instantMs: number, timeZone: string): number {
  const parts = Object.fromEntries(
    formatterFor(timeZone)
      .formatToParts(new Date(instantMs))
      .map((part) => [part.type, part.value]),
  );
  const localAsUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  // Intl no da milisegundos: se comparan segundos enteros
  return localAsUtc - (instantMs - (((instantMs % 1000) + 1000) % 1000));
}

/**
 * Convierte una hora local de la fuente a UTC.
 *
 * `local` es la hora local tal como la devuelve mssql con useUTC: los campos UTC
 * del Date contienen la hora local guardada en la tabla (datetime, smalldatetime...).
 *
 * Cambios de hora (como Temporal 'compatible'):
 * - Hora que no existe (al adelantar): se mueve hacia delante (02:30 → 03:30).
 * - Hora repetida (al atrasar): se usa la primera.
 *
 * @throws RangeError si la zona horaria no existe
 */
export function localTimeToUtc(local: Date, timeZone: string): Date {
  const localMs = local.getTime();

  // Desfases a un día de distancia: cubren los dos lados de cualquier cambio de hora
  const before = offsetAt(localMs - DAY_MS, timeZone);
  const after = offsetAt(localMs + DAY_MS, timeZone);

  const candidates = [...new Set([before, after])]
    .map((offset) => localMs - offset)
    .filter((instant) => localMs - offsetAt(instant, timeZone) === instant)
    .sort((a, b) => a - b);

  // Ningún candidato válido: la hora no existe, se interpreta con el desfase anterior
  return new Date(candidates.length > 0 ? candidates[0] : localMs - before);
}
