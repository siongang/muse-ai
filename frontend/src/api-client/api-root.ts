const DEFAULT_API_ORIGIN = 'http://localhost:8000';

export function normalizeApiRoot(configuredBase?: string): string {
  const base = configuredBase?.trim().replace(/\/+$/, '') || DEFAULT_API_ORIGIN;
  return base.endsWith('/api') ? base : `${base}/api`;
}
