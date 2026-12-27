import { refreshInLine, sameData } from '../refresh';

/** A store like teamStore's: edits show at once and save in order. */
function store(server: { value: string }) {
  let screen: { value: string } | null = { value: server.value };
  let queue = Promise.resolve();
  let waiting = 0;
  const s = {
    onLoad: () => {},
    loads: 0,
    shown: [] as string[],
    get screen() { return screen?.value; },
    edit(value: string) {
      screen = { value };
      waiting += 1;
      queue = queue.then(async () => { await Promise.resolve(); server.value = value; waiting -= 1; });
    },
    refresh: () => refreshInLine<{ value: string }>({
      inLine: (work) => { queue = queue.then(work); return queue; },
      current: () => screen,
      unsaved: () => waiting > 0,
      load: async () => { s.loads += 1; const got = { ...server }; s.onLoad(); await Promise.resolve(); return got; },
      show: (next) => { screen = next; s.shown.push(next.value); },
    }),
  };
  return s;
}

describe('refreshing an open team', () => {
  it("shows another device's change", async () => {
    const server = { value: 'mine' };
    const s = store(server);
    server.value = 'theirs';
    await s.refresh();
    expect(s.screen).toBe('theirs');
  });

  it('waits for a save in progress', async () => {
    const server = { value: 'old' };
    const s = store(server);
    s.edit('new');
    await s.refresh();
    expect(s.shown).toEqual(['new']);
    expect(server.value).toBe('new');
  });

  it('keeps an edit made just after it was asked for', async () => {
    const s = store({ value: 'old' });
    const done = s.refresh();
    s.edit('new');
    await done;
    expect(s.shown).toEqual(['new']);
  });

  it('keeps an edit made while it loads, then fetches again', async () => {
    const server = { value: 'old' };
    const s = store(server);
    s.onLoad = () => { if (s.loads === 1) s.edit('new'); };
    await s.refresh();
    expect(s.loads).toBe(2);
    expect(s.shown).toEqual(['new']);
    expect(server.value).toBe('new');
  });

  it('leaves the screen alone when the fetch fails, and later saves still run', async () => {
    const server = { value: 'old' };
    const s = store(server);
    s.onLoad = () => { throw new Error('offline'); };
    await s.refresh();
    expect(s.shown).toEqual([]);
    s.edit('new');
    await s.refresh();
    expect(server.value).toBe('new');
  });

  it('compares data whatever order the keys came in', () => {
    expect(sameData({ a: 1, b: { c: 2, d: [1, 2] } }, { b: { d: [1, 2], c: 2 }, a: 1 })).toBe(true);
    expect(sameData({ d: new Date(1) }, { d: new Date(2) })).toBe(false);
    expect(sameData({ order: [1, 2] }, { order: [2, 1] })).toBe(false);
  });
});
