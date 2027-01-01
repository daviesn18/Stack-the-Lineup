import { AppState } from 'react-native';

import { recheckProOnReturn } from '../proChanges';

const mockRead = jest.fn();
jest.mock('react', () => ({
  ...jest.requireActual('react'),
  useSyncExternalStore: (subscribe: (l: () => void) => () => void, get: () => number) => { subscribe(() => mockRead(get())); return get(); },
}));

it('reads Pro again when the coach comes back to the app, until told to stop', () => {
  let change: (state: string) => void = () => {};
  const remove = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, l) => { change = l as typeof change; return { remove } as never; });
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- the store's own hook, with React's subscription mocked
  (require('../proChanges') as typeof import('../proChanges')).useProVersion();

  const stop = recheckProOnReturn();
  change('background');
  expect(mockRead).not.toHaveBeenCalled();
  change('active');
  expect(mockRead).toHaveBeenCalledTimes(1);
  stop();
  expect(remove).toHaveBeenCalled();
});
