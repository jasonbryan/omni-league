import { keysHoldingPersonalData } from './stored-personal-data';

const MAYA = { name: 'Maya Okafor', email: 'maya.okafor@example.com' };

const base64Url = (value: unknown) =>
  btoa(JSON.stringify(value)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const jwtWith = (payload: unknown) => `${base64Url({ alg: 'RS256' })}.${base64Url(payload)}.c2ln`;

describe('keysHoldingPersonalData', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('finds the name or the email in a plain value and in a nested JSON value', () => {
    localStorage.setItem('plain', `hello ${MAYA.name}`);
    localStorage.setItem('nested', JSON.stringify({ a: [{ b: MAYA.email }] }));
    localStorage.setItem('clean', JSON.stringify({ theme: 'dark' }));
    expect(keysHoldingPersonalData(localStorage, MAYA).sort()).toEqual(['nested', 'plain']);
  });

  it('finds a JWT whose payload has a name or an email, in a nested string', () => {
    localStorage.setItem('jwt', JSON.stringify({ entry: { value: jwtWith({ name: 'Someone' }) } }));
    localStorage.setItem('jwt-email', jwtWith({ email: 'x@example.test' }));
    localStorage.setItem('jwt-no-person', jwtWith({ sub: 'u1' }));
    expect(keysHoldingPersonalData(localStorage, MAYA).sort()).toEqual(['jwt', 'jwt-email']);
  });

  it.each(['1.2.3', 'a.b.c', 'abc.d.efg', 'x.y.z.w'])(
    'does not throw on the dotted value %s that is not a JWT',
    (value) => {
      localStorage.setItem('version', value);
      expect(keysHoldingPersonalData(localStorage, MAYA)).toEqual([]);
    },
  );
});
