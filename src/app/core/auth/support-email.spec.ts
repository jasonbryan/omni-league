import { SUPPORT_EMAIL } from './support-email';

describe('SUPPORT_EMAIL', () => {
  it('is empty where the build defines no support contact (unit tests, local and preview builds)', () => {
    expect(SUPPORT_EMAIL).toBe('');
  });
});
