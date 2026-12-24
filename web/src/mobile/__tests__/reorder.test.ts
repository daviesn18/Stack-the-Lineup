import { dropIndex, shiftOf } from '../reorder';

it('lands on the nearest row, inside the list', () => {
  expect(dropIndex(2, 27, 56, 9)).toBe(2);
  expect(dropIndex(2, 30, 56, 9)).toBe(3);
  expect(dropIndex(2, -120, 56, 9)).toBe(0);
  expect(dropIndex(2, 9999, 56, 9)).toBe(8);
});

it('the other rows close up exactly as the drop will leave them', () => {
  for (let from = 0; from < 5; from++) for (let to = 0; to < 5; to++) {
    const dropped = [0, 1, 2, 3, 4].filter((i) => i !== from);
    dropped.splice(to, 0, from);
    for (let i = 0; i < 5; i++) if (i !== from) expect(i + shiftOf(i, from, to)).toBe(dropped.indexOf(i));
  }
});
