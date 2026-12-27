import { isNudgeQuiet } from '../archiveNudge';

it('keeps quiet for a day after "Not yet", then asks again', () => {
  const at = new Date(2026, 4, 17, 8, 0).getTime();
  expect(isNudgeQuiet(at, new Date(at + 86_400_000 - 1))).toBe(true);
  expect(isNudgeQuiet(at, new Date(at + 86_400_000))).toBe(false);
  expect(isNudgeQuiet(0, new Date(at))).toBe(false);
});
