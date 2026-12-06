import { describe, expect, test } from 'vitest';
import { LANG, LOCALE_TAG, langFrom, pick, pickFor } from './locale.js';

describe('langFrom', () => {
  test('reads English with or without a region', () => {
    expect(langFrom('en')).toBe('en');
    expect(langFrom('EN-gb')).toBe('en');
  });

  test('falls back to Turkish for tr, empty and unknown values', () => {
    expect(langFrom('tr')).toBe('tr');
    expect(langFrom('')).toBe('tr');
    expect(langFrom(undefined)).toBe('tr');
    expect(langFrom('de')).toBe('tr');
  });
});

describe('pickFor', () => {
  test('returns the text for the language', () => {
    expect(pickFor('en', 'Kanıt', 'Evidence')).toBe('Evidence');
    expect(pickFor('tr', 'Kanıt', 'Evidence')).toBe('Kanıt');
  });
});

describe('page language under jsdom', () => {
  test('a document without lang reads as Turkish', () => {
    expect(LANG).toBe('tr');
    expect(LOCALE_TAG).toBe('tr-TR');
    expect(pick('Kanıt', 'Evidence')).toBe('Kanıt');
  });
});
