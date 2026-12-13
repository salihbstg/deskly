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

  it('consume: pencereler bağımsızdır, ret hiçbirini artırmaz', () => {
    vi.useFakeTimers();
    const limiter = new RateLimitService();
    const limits = [
      { key: 'dk', limit: 2, windowSeconds: 60 },
      { key: 'saat', limit: 3, windowSeconds: 3600 },
    ];
    expect([limiter.consume(limits), limiter.consume(limits)]).toEqual([0, 0]);
    vi.advanceTimersByTime(20_500);
    // Yalnızca dakika dolu: 39,5 sn yukarı yuvarlanır.
    expect(limiter.consume(limits)).toBe(40);
    vi.advanceTimersByTime(40_000);
    // Reddedilen istek saatlik hakkı harcamadı.
    expect(limiter.consume(limits)).toBe(0);
    // Saat doldu, dakikada yer var.
    expect(limiter.consume(limits)).toBe(3540);
  });

  it('consume: iki pencere de doluysa uzun olanı bekletir', () => {
    vi.useFakeTimers();
    const limiter = new RateLimitService();
    const limits = [
      { key: 'dk', limit: 1, windowSeconds: 60 },
      { key: 'saat', limit: 1, windowSeconds: 3600 },
    ];
    limiter.consume(limits);
    expect(limiter.consume(limits)).toBe(3600);
  });
});
