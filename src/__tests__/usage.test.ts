import { describe, expect, it } from 'vitest';
import {
  calculateDeepSeekCost,
  formatBalance,
  formatCost,
  formatTokenCount,
  getCacheHitRate,
  isDeepSeekPeakTime,
  normalizeTokenUsage,
} from '../shared/usage';

describe('DeepSeek usage normalization and pricing', () => {
  it('detects Beijing Time (UTC+8) peak vs off-peak hours accurately', () => {
    // Monday 2026-12-28 10:00 CST = 02:00 UTC -> peak
    expect(isDeepSeekPeakTime(new Date('2026-12-28T02:00:00Z'))).toBe(true);
    // Monday 2026-12-28 12:30 CST = 04:30 UTC -> lunch off-peak
    expect(isDeepSeekPeakTime(new Date('2026-12-28T04:30:00Z'))).toBe(false);
    // Monday 2026-12-28 15:00 CST = 07:00 UTC -> afternoon peak
    expect(isDeepSeekPeakTime(new Date('2026-12-28T07:00:00Z'))).toBe(true);
    // Monday 2026-12-28 19:00 CST = 11:00 UTC -> evening off-peak
    expect(isDeepSeekPeakTime(new Date('2026-12-28T11:00:00Z'))).toBe(false);
    // Saturday 2026-12-26 10:00 CST = 02:00 UTC -> weekend off-peak
    expect(isDeepSeekPeakTime(new Date('2026-12-26T02:00:00Z'))).toBe(false);
  });

  it('normalizes DeepSeek split cache fields and OpenAI cached_tokens fallback', () => {
    expect(
      normalizeTokenUsage({
        prompt_cache_hit_tokens: 700,
        prompt_cache_miss_tokens: 300,
        completion_tokens: 200,
        total_tokens: 1200,
      }),
    ).toEqual({
      promptCacheHitTokens: 700,
      promptCacheMissTokens: 300,
      completionTokens: 200,
      totalTokens: 1200,
    });

    expect(
      normalizeTokenUsage({
        prompt_tokens: 1000,
        prompt_tokens_details: { cached_tokens: 600 },
        completion_tokens: 150,
      }),
    ).toEqual({
      promptCacheHitTokens: 600,
      promptCacheMissTokens: 400,
      completionTokens: 150,
      totalTokens: 1150,
    });
  });

  it('calculates exact official DeepSeek flash and pro costs for peak and off-peak', () => {
    const oneMillionEach = {
      promptCacheHitTokens: 1_000_000,
      promptCacheMissTokens: 1_000_000,
      completionTokens: 1_000_000,
      totalTokens: 3_000_000,
    };

    const peakDate = new Date('2026-12-28T02:00:00Z'); // Mon 10:00 CST
    const offDate = new Date('2026-12-28T12:00:00Z'); // Mon 20:00 CST

    const flashPeak = calculateDeepSeekCost('deepseek-flash', oneMillionEach, peakDate);
    expect(flashPeak.isPeak).toBe(true);
    expect(flashPeak.costCny).toBeCloseTo(0.04 + 2.0 + 8.0, 6);

    const flashOff = calculateDeepSeekCost('deepseek-flash', oneMillionEach, offDate);
    expect(flashOff.isPeak).toBe(false);
    expect(flashOff.costCny).toBeCloseTo(0.02 + 1.0 + 4.0, 6);

    const proPeak = calculateDeepSeekCost('deepseek-v4-pro', oneMillionEach, peakDate);
    expect(proPeak.costCny).toBeCloseTo(0.3 + 9.0 + 27.0, 6);

    const proOff = calculateDeepSeekCost('deepseek-v4-pro', oneMillionEach, offDate);
    expect(proOff.costCny).toBeCloseTo(0.15 + 4.5 + 13.5, 6);
  });

  it('formats costs, balances, token counts, and cache hit rates cleanly', () => {
    expect(formatCost(0, 'CNY')).toBe('¥0.00');
    expect(formatCost(0.00004, 'CNY')).toBe('<¥0.0001');
    expect(formatCost(0.0018, 'CNY')).toBe('¥0.0018');
    expect(formatCost(0.425, 'CNY')).toBe('¥0.425');
    expect(formatCost(12.345, 'USD')).toBe('$12.35');

    expect(formatBalance('98.4', 'CNY')).toBe('¥98.40');
    expect(formatBalance('12.50', 'USD')).toBe('$12.50');

    expect(formatTokenCount(650)).toBe('650');
    expect(formatTokenCount(1850)).toBe('1.9k');
    expect(formatTokenCount(1_250_000)).toBe('1.25M');

    expect(getCacheHitRate(720, 1000)).toBe(72);
    expect(getCacheHitRate(0, 0)).toBe(0);
  });
});
