import { OAUTH_CALLBACK, parseOAuthCallback } from '../oauthCallback';

describe('parseOAuthCallback', () => {
  it('reads the one-time code', () => {
    expect(parseOAuthCallback(`${OAUTH_CALLBACK}?code=abc-123`)).toEqual({ code: 'abc-123', error: null });
    expect(parseOAuthCallback(`${OAUTH_CALLBACK}?code=abc-123#`)).toEqual({ code: 'abc-123', error: null });
  });
  it('reads errors from the query or the hash, over any code', () => {
    const error = { code: 'signup_disabled', description: 'Signups not allowed' };
    const q = 'error=access_denied&error_code=signup_disabled&error_description=Signups+not+allowed';
    expect(parseOAuthCallback(`${OAUTH_CALLBACK}?${q}`)).toEqual({ code: null, error });
    expect(parseOAuthCallback(`${OAUTH_CALLBACK}?code=x#${q}`)).toEqual({ code: null, error });
  });
  it('has neither when the address is bare', () => {
    expect(parseOAuthCallback(OAUTH_CALLBACK)).toEqual({ code: null, error: null });
  });
});
