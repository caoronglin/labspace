/** Normalise copied/bookmarked search URLs before constructing an API request. */
export function readSearchRoute(params: URLSearchParams) {
  const positive = (name: string, fallback: number, limit: number) => {
    const raw = params.get(name) || '';
    const value = /^\d+$/.test(raw) ? Number(raw) : 0;
    return Number.isSafeInteger(value) && value >= 1 ? Math.min(value, limit) : fallback;
  };
  const raw = params.get('scope');
  const scope: 'local'|'web'|'all' = raw === 'local' || raw === 'web' ? raw : 'all';
  return {keyword: (params.get('q') || '').trim().slice(0,200), category: params.get('categories') || 'general',
    scope, page: positive('page',1,600), pageSize: positive('pageSize',30,100)};
}
