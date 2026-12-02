import { afterEach, describe, expect, it, vi } from 'vitest';
import { safely } from '../src/core/guard';

afterEach(() => vi.restoreAllMocks());

describe('frame guard', () => {
  it('keeps going after a part of the frame throws, and logs each distinct error once', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    let rendered = 0;
    // A frame whose update throws every time: rendering (and the next frame) still happen.
    for (let f = 0; f < 5; f++) {
      expect(safely('update', () => { throw new Error('boom'); })).toBe(false);
      expect(safely('render', () => { rendered++; })).toBe(true);
    }
    expect(rendered).toBe(5);
    expect(log).toHaveBeenCalledTimes(1);
    safely('update', () => { throw new Error('other'); });
    expect(log).toHaveBeenCalledTimes(2);
  });
});
