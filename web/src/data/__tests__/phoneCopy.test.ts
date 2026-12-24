import { demoTeam } from '@/dev/demoTeam';

import { copiedTeams, erase, forgetTeam, readList, readTeam, writeList, writeTeam } from '../phoneCopy';

beforeEach(() => {
  const m = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); },
  } });
});

it('gives back a team exactly as it was, dates included', () => {
  const data = demoTeam();
  writeTeam('u1', 'team-a', { data, base: data.lineup });
  expect(readTeam('U1', 'TEAM-A')).toEqual({ data, base: data.lineup });
  expect(readTeam('u2', 'team-a')).toBeNull();
});

it('lists, forgets and erases, one coach at a time', () => {
  const data = demoTeam();
  for (const [u, t] of [['u1', 'a'], ['u1', 'b'], ['u2', 'c']]) writeTeam(u, t, { data, base: data.lineup });
  writeList('u2', 'pro', { is_pro: true });
  localStorage.setItem('something.else', '1');
  expect(copiedTeams('u1').sort()).toEqual(['A', 'B']);
  forgetTeam('u1', 'a');
  expect(copiedTeams('u1')).toEqual(['B']);
  erase('u1');
  expect(copiedTeams('u1')).toEqual(['B']);
  expect(readList('u2', 'pro')).toBeNull();
  erase();
  expect(copiedTeams('u1')).toEqual([]);
  expect(localStorage.getItem('something.else')).toBe('1');
});

it('says so when the phone is full', () => {
  jest.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
  const data = demoTeam();
  expect(() => writeTeam('u1', 'a', { data, base: data.lineup })).toThrow('full');
  expect(() => writeList('u1', 'teams', [])).not.toThrow();
});
