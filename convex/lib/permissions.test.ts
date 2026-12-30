import { describe, expect, test } from 'vitest';
import {
  isOrganizationWide,
  mayInOrganization,
  mayInProgram,
  ORGANIZATION_ACTIONS,
  PROGRAM_ACTIONS,
  programRole,
  staffActionFor,
} from './permissions';

const allowedInOrganization = (role: string | null | undefined) =>
  ORGANIZATION_ACTIONS.filter((action) => mayInOrganization(role, action));
const allowedInProgram = (role: string | null | undefined) =>
  PROGRAM_ACTIONS.filter((action) => mayInProgram(role, action));

const NOBODY = [
  'orgAdmin',
  'leagueOrganizer',
  'Admin',
  'constructor',
  '__proto__',
  '',
  null,
  undefined,
] as const;

describe('the permission table', () => {
  test('names every organization action and every program action', () => {
    expect(ORGANIZATION_ACTIONS).toEqual([
      'manageOrganization',
      'manageStaff',
      'manageOwnersAndAdmins',
      'viewPayments',
      'connectStripe',
      'payPlatformBill',
    ]);
    expect(PROGRAM_ACTIONS).toEqual(['view', 'viewPaymentState', 'viewGuardianContact', 'manage']);
  });

  test('gives an owner every action of the organization and of its programs', () => {
    expect(allowedInOrganization('owner')).toEqual([...ORGANIZATION_ACTIONS]);
    expect(allowedInProgram('owner')).toEqual([...PROGRAM_ACTIONS]);
  });

  test('gives an admin every program action, and the organization without Stripe setup, bills, owners, and admins', () => {
    expect(allowedInOrganization('admin')).toEqual([
      'manageOrganization',
      'manageStaff',
      'viewPayments',
    ]);
    expect(allowedInProgram('admin')).toEqual([...PROGRAM_ACTIONS]);
  });

  test('gives a manager every action of the program and none of the organization', () => {
    expect(allowedInProgram('manager')).toEqual([...PROGRAM_ACTIONS]);
    expect(allowedInOrganization('manager')).toEqual([]);
  });

  test('gives a coach the sight of the program and nothing else', () => {
    expect(allowedInProgram('coach')).toEqual(['view']);
    expect(allowedInOrganization('coach')).toEqual([]);
    expect(isOrganizationWide('coach')).toBe(false);
  });

  test('gives an assigned person nothing by their stored role alone', () => {
    expect(allowedInOrganization('assigned')).toEqual([]);
    expect(allowedInProgram('assigned')).toEqual([]);
  });

  test.each(NOBODY)('gives the unknown role %j nothing', (role) => {
    expect(allowedInOrganization(role)).toEqual([]);
    expect(allowedInProgram(role)).toEqual([]);
    expect(isOrganizationWide(role)).toBe(false);
  });
});

describe('programRole', () => {
  test.each([
    ['owner', false, 'owner'],
    ['owner', true, 'owner'],
    ['admin', false, 'admin'],
    ['admin', true, 'admin'],
    ['assigned', true, 'manager'],
    ['assigned', false, null],
    ['orgAdmin', true, null],
    ['leagueOrganizer', true, null],
  ])('a stored %s, assigned %s, comes to %s', (role, isAssigned, expected) => {
    expect(programRole(role, isAssigned)).toBe(expected);
  });

  test.each([
    ['owner', false, 'owner'],
    ['admin', false, 'admin'],
    ['assigned', true, 'manager'],
    ['assigned', false, 'coach'],
    ['orgAdmin', false, null],
    ['leagueOrganizer', false, null],
  ])('a stored %s who coaches, assigned %s, comes to %s', (role, isAssigned, expected) => {
    expect(programRole(role, isAssigned, true)).toBe(expected);
  });
});

describe('staffActionFor', () => {
  test('asks for manageStaff between assigned people', () => {
    expect(staffActionFor('assigned')).toBe('manageStaff');
    expect(staffActionFor('assigned', 'assigned')).toBe('manageStaff');
  });

  test('asks for manageOwnersAndAdmins from or to owner or admin', () => {
    expect(staffActionFor('owner')).toBe('manageOwnersAndAdmins');
    expect(staffActionFor('owner', 'assigned')).toBe('manageOwnersAndAdmins');
    expect(staffActionFor('assigned', 'owner')).toBe('manageOwnersAndAdmins');
    expect(staffActionFor('admin')).toBe('manageOwnersAndAdmins');
    expect(staffActionFor('admin', 'assigned')).toBe('manageOwnersAndAdmins');
    expect(staffActionFor('assigned', 'admin')).toBe('manageOwnersAndAdmins');
  });
});
