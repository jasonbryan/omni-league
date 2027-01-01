export interface Guardian {
  name: string;
  /** Empty when the guardian's sign-in account is gone. */
  email: string;
}

export function guardianLine({ name, email }: Guardian): string {
  return email ? `${name}, ${email}` : name;
}
