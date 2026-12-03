// Longitud máxima de un identificador de SQL Server (sysname)
const MAX_IDENTIFIER_LENGTH = 128;

/**
 * Escapa un identificador de SQL Server como [nombre], duplicando ']'.
 * Los identificadores deben validarse antes contra la introspección:
 * el escape evita inyección, pero no comprueba que el objeto exista.
 */
export function quoteIdentifier(name: string): string {
  if (name.length === 0 || name.length > MAX_IDENTIFIER_LENGTH) {
    throw new Error('Identificador SQL no válido');
  }
  return `[${name.replace(/]/g, ']]')}]`;
}

/**
 * Escapa una tabla como [schema].[tabla].
 */
export function quoteTable(schema: string, table: string): string {
  return `${quoteIdentifier(schema)}.${quoteIdentifier(table)}`;
}
