import { accountTitle, signInMethods } from '../accountLabel';

describe('account label', () => {
  it('shows the email, or the name when Apple hides it', () => {
    expect(accountTitle('coach@example.com', 'Pat')).toBe('coach@example.com');
    expect(accountTitle('x1@privaterelay.appleid.com', ' Pat Lee ')).toBe('Pat Lee');
    expect(accountTitle('x1@privaterelay.appleid.com', undefined)).toBe('Apple Account');
    expect(accountTitle(undefined, undefined)).toBe('Apple Account');
    expect(accountTitle(undefined, 'Pat Lee')).toBe('Pat Lee');
  });
  it('names the ways to sign in', () => {
    expect(signInMethods({ provider: 'google' })).toBe('Google');
    expect(signInMethods({ provider: 'email', providers: ['email', 'google', 'apple'] })).toBe('email, Google and Apple');
    expect(signInMethods(undefined)).toBe('');
  });
});
