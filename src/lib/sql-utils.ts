/**
 * Formats a Date as a UTC timestamp without time zone for raw SQL parameters.
 * Prisma stores DateTime columns as UTC in PostgreSQL `timestamp` columns. Binding a Date
 * directly to raw SQL can be affected by the database session time zone. Binding a UTC
 * text value cast to `timestamp` keeps range filters stable on any server time zone.
 */
export function utcTimestamp(date: Date): string {
  return date.toISOString().slice(0, 23).replace('T', ' ');
}
