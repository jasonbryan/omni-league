import { randomBytes } from 'node:crypto';
import { convexRun } from './convex';

export interface TestUser {
  name: string;
  email: string;
  password: string;
}

export interface Account {
  name: string;
  adultConfirmedAt: number;
  sessions: number;
  emailVerified: boolean;
}

export function newUser(label = 'Player'): TestUser {
  const id = randomBytes(4).toString('hex');
  return {
    name: `E2E ${label} ${id}`,
    email: `e2e-${id}@example.test`,
    password: randomBytes(18).toString('base64url'),
  };
}

export async function seedUser(user: TestUser = newUser()): Promise<TestUser> {
  const id = randomBytes(4).toString('hex');
  await convexRun('testing:seedLeague', {
    organization: { name: `E2E Users ${id}`, slug: `e2e-users-${id}` },
    locations: [],
    leagues: [],
    users: [user],
  });
  return user;
}

export async function accountByEmail(email: string): Promise<Account | null> {
  return (await convexRun('testing:accountByEmail', { email })) as Account | null;
}
