export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function normalizeCategoryName(value: string): string {
  return normalizeName(value).toLowerCase();
}

export function truncate(value: string | undefined, maxLength: number): string | undefined {
  if (!value) return undefined;
  return value.length > maxLength ? value.slice(0, maxLength) : value;
}
