export function adminPath(slug: string, section = ''): string {
  const base = `/app/organizations/${encodeURIComponent(slug)}`;
  return section ? `${base}/${section}` : base;
}
