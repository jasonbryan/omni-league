export function guardianLine(guardian: { name: string; email: string }): string {
  return guardian.email === '' ? guardian.name : `${guardian.name}, ${guardian.email}`;
}
