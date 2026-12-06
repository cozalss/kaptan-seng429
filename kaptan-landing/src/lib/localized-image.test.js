import { describe, expect, it } from 'vitest';
import { EN_VARIANTS, localizedImage, localizedImageFor } from './localized-image.js';
import { IMAGE_SETS } from './responsive-images.js';

describe('localizedImageFor', () => {
  it('returns the English twin for a base that has one', () => {
    expect(localizedImageFor('en', 'ajan-4')).toBe('ajan-4-en');
    expect(localizedImageFor('en', 'ajan-1-detail')).toBe('ajan-1-detail-en');
    expect(localizedImageFor('en', 'yolculuk-3')).toBe('yolculuk-3-en');
    expect(localizedImageFor('en', 'og')).toBe('og-en');
  });

  it('keeps the Turkish name on the Turkish page', () => {
    expect(localizedImageFor('tr', 'ajan-4')).toBe('ajan-4');
    expect(localizedImageFor('tr', 'yolculuk-1')).toBe('yolculuk-1');
  });

  it('keeps the base when there is no English twin (no words drawn in it)', () => {
    expect(localizedImageFor('en', 'harita')).toBe('harita');
    expect(localizedImageFor('en', 'pusula-01')).toBe('pusula-01');
    expect(localizedImageFor('en', 'ajan-3-detail')).toBe('ajan-3-detail');
  });

  it('never double-suffixes an English name', () => {
    expect(localizedImageFor('en', 'ajan-4-en')).toBe('ajan-4-en');
  });
});

describe('EN_VARIANTS', () => {
  it('covers every crew card and journey plate of IMAGE_SETS', () => {
    const wordy = Object.keys(IMAGE_SETS).filter((name) => /^(ajan|yolculuk)-\d$/.test(name));
    expect(wordy).toHaveLength(12);
    wordy.forEach((name) => expect(EN_VARIANTS.has(name)).toBe(true));
  });
});

describe('localizedImage', () => {
  it('is Turkish under jsdom (no html lang)', () => {
    expect(localizedImage('ajan-2')).toBe('ajan-2');
  });
});
