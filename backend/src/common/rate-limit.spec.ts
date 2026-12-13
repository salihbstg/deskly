import { RateLimitService } from './rate-limit.js';

describe('RateLimitService', () => {
  afterEach(() => vi.useRealTimers());

  it('pencere içinde sınırlar, pencere bitince sıfırlar', () => {
    vi.useFakeTimers();
    const limiter = new RateLimitService();
    limiter.hit('k', 2, 60);
    limiter.hit('k', 2, 60);
    expect(() => limiter.hit('k', 2, 60)).toThrow();
    expect(() => limiter.hit('other', 2, 60)).not.toThrow();
    vi.advanceTimersByTime(61_000);
    expect(() => limiter.hit('k', 2, 60)).not.toThrow();
  });
});
