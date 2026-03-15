import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

let cachedSqlClient: NeonQueryFunction<false, false> | null | undefined;

function resolveDatabaseUrl(): string | undefined {
  const fromEnv = process.env["NEON_DATABASE_URL"]?.trim();
  if (fromEnv) return fromEnv;
  return undefined;
}

export function getRemoteSqlClient(): NeonQueryFunction<false, false> | null {
  if (cachedSqlClient !== undefined) return cachedSqlClient;
  const url = resolveDatabaseUrl();
  cachedSqlClient = url ? neon(url) : null;
  return cachedSqlClient;
}
