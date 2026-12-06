import { describe, expect, it } from 'vitest';
import {
  copyFor,
  formatNumber,
  formatPct,
  gatesFor,
  joinEn,
  leakEffectFor,
  pctWithSuffix,
  resultLineFor,
  screenSentence,
  screenShort,
  shortFor,
} from './text.js';

const BANNED_EN = /\b(buy|sell|earns?|guarantee[ds]?)\b/i;

describe('English numbers', () => {
  it('uses a decimal point and puts the percent sign last', () => {
    expect(formatNumber(0.3, 2, false, 'en')).toBe('0.30');
    expect(formatPct(0.25, 2, false, 'en')).toBe('0.25%');
    expect(formatPct(8.5, 1, true, 'en')).toBe('8.5%');
    expect(formatPct(10, 1, true, 'en')).toBe('10%');
    expect(formatPct(-2.5, 1, true, 'en')).toBe('−2.5%');
    expect(pctWithSuffix(0.19, 2, false, 'en')).toBe('0.19%');
  });
});

describe('English copy', () => {
  const COPY = copyFor('en');

  it('E1 and E3 state the reading and the threshold', () => {
    expect(COPY.E1.state(0.31, true)).toBe(
      'E1 holds: buybacks over 10 trading days come to 0.31% of share capital, threshold 0.25%. A proposal candidate is born.',
    );
    expect(COPY.E1.state(0.19, false)).toMatch(/^E1 does not hold: .*0\.19%.*No proposal\.$/);
    expect(COPY.E1.valuetext(0.25, true)).toBe('0.25% of share capital, reaches the threshold');
    expect(COPY.E3.state(12, true)).toContain('12% of yearly revenue, threshold 10%');
    expect(COPY.E3.valuetext(8.5, false)).toBe('8.5% of yearly revenue, under the threshold');
  });

  it('E2/E4 carry no number and the leak never picks one effect', () => {
    for (const code of ['E2', 'E4']) {
      expect(COPY[code].state(true)).toMatch(/^E\d holds/);
      expect(COPY[code].state(false)).toMatch(/No proposal\.$/);
      expect(COPY[code].state(true)).not.toMatch(/%/);
    }
    expect(leakEffectFor('en')).toBe('is skipped or halved');
    expect(COPY.leak.state(10, true)).toContain('The proposal is skipped or halved.');
    expect(COPY.leak.valuetext(8, false)).toBe('rise over the last 5 trading days 8%, not over the threshold');
  });

  it('never uses trading-advice words', () => {
    const lines = [
      resultLineFor('en'),
      ...['E1', 'E3', 'leak'].flatMap((k) => [COPY[k].state(12, true), COPY[k].state(0, false)]),
      ...['E2', 'E4'].flatMap((k) => [COPY[k].state(true), COPY[k].state(false)]),
      ...Object.values(shortFor('en')).flat(),
    ];
    lines.forEach((line) => expect(line).not.toMatch(BANNED_EN));
  });
});

describe('English screen sentences', () => {
  it('joins lists in English', () => {
    expect(joinEn(['a'])).toBe('a');
    expect(joinEn(['a', 'b'])).toBe('a and b');
    expect(joinEn(['a', 'b', 'c'])).toBe('a, b and c');
  });

  it('names the shut gates with the right number', () => {
    expect(screenShort([], 'en')).toBe('Three gates open: the disclosure reaches the AI.');
    expect(screenShort(['tradable'], 'en')).toBe('Tradability gate shut: the disclosure is dropped.');
    expect(screenShort(['noMeasure', 'inUniverse'], 'en')).toBe('Measures and list gates shut: the disclosure is dropped.');
    expect(screenSentence(['noMeasure'], 'en')).toBe(
      'Pre-screen: the measures gate is shut. The disclosure is dropped before it reaches the AI.',
    );
    expect(screenSentence(['tradable', 'inUniverse'], 'en')).toContain('the tradability and list gates are shut');
  });

  it('keeps the gate keys in both languages', () => {
    expect(gatesFor('en').map((g) => g.key)).toEqual(gatesFor('tr').map((g) => g.key));
  });
});
