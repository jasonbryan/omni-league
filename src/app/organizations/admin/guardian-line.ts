export interface Guardian {
  name: string;
  email: string;
}

export function guardianLine({ name, email }: Guardian): string {
  return email ? `${name}, ${email}` : name;
}
