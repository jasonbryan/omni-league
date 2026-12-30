export interface Guardian {
  name: string;
  /** Absent for a caller who sees the name alone; empty for an account with no address. */
  email?: string;
}

export function guardianLine({ name, email }: Guardian): string {
  return email ? `${name}, ${email}` : name;
}
