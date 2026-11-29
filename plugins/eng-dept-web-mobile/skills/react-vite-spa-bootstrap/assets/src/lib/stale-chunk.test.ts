// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { reloadOnStaleChunk } from './stale-chunk';

const fail = () => window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));

describe('reloadOnStaleChunk', () => {
  beforeEach(() => sessionStorage.clear());

  it('reloads once, and shows the error when the chunk is still missing after the reload', () => {
    const reload = vi.fn();
    let now = 1_000_000;
    const stop = reloadOnStaleChunk(reload, () => now);
    expect(fail()).toBe(false); // handled: Vite does not throw
    expect(reload).toHaveBeenCalledTimes(1);
    now += 5_000;
    expect(fail()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    now += 60_000;
    fail();
    expect(reload).toHaveBeenCalledTimes(2);
    stop();
  });
});
