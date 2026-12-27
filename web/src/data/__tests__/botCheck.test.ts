import { authMessage } from '../authMessage';
import { captcha, readBotCheckMessage } from '../botCheck';

test('no token sends no captcha option', () => {
  expect(captcha()).toEqual({});
  expect(captcha('tok')).toEqual({ captchaToken: 'tok' });
});

test('reads what the check page tells the app and ignores the rest', () => {
  expect(readBotCheckMessage('{"type":"interactive"}')).toEqual({ type: 'interactive' });
  expect(readBotCheckMessage('{"type":"done","token":"tok"}')).toEqual({ type: 'done', token: 'tok' });
  expect(readBotCheckMessage('{"type":"done","token":null}')).toEqual({ type: 'done', token: undefined });
  for (const other of ['', 'null', 'hello', '{"type":"else"}']) expect(readBotCheckMessage(other)).toBeNull();
});

test('a failed check is explained', () => {
  expect(authMessage({ message: 'captcha protection: request disallowed (no captcha_token found)', code: 'captcha_failed' })).toMatch(/not a bot/);
});
