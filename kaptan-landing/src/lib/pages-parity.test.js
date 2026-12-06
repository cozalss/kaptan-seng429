// "/" (index.html) and "/en/" (en/index.html) share one codebase, so the two pages must carry the
// same markup: the same ids, the same elements and the same data-* hooks. Only the words differ.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(process.cwd());
const parse = (file) => new DOMParser().parseFromString(readFileSync(path.join(ROOT, file), 'utf8'), 'text/html');
const tr = parse('index.html');
const en = parse('en/index.html');

const all = (doc) => [...doc.querySelectorAll('*')];
const ids = (doc) => all(doc).map((el) => el.id).filter(Boolean).sort();
const dataAttrs = (doc) =>
  [...new Set(all(doc).flatMap((el) => el.getAttributeNames().filter((name) => name.startsWith('data-'))))].sort();
const tagCounts = (doc) =>
  all(doc).reduce((counts, el) => ({ ...counts, [el.tagName]: (counts[el.tagName] ?? 0) + 1 }), {});

// Letters English never uses. Allowed only in this exact string: the switch back to Turkish.
const TURKISH_ONLY = /[ğşıİĞŞ]/;
// The TR switch's label, and the sample company's Turkish legal form (A.Ş.), kept as a proper name.
const ALLOWED = ['Türkçe sürüm', 'A.Ş.'];

/** Every visible text node and text-bearing attribute of the body. */
function bodyText(doc) {
  const texts = [];
  const walker = doc.createTreeWalker(doc.body, 4 /* NodeFilter.SHOW_TEXT */);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) texts.push(node.nodeValue);
  doc.body.querySelectorAll('[aria-label], [alt], [title]').forEach((el) => {
    ['aria-label', 'alt', 'title'].forEach((name) => texts.push(el.getAttribute(name) ?? ''));
  });
  return texts.join('\n');
}

describe('the English page mirrors the Turkish markup', () => {
  it('has the same ids', () => {
    expect(ids(en)).toEqual(ids(tr));
  });

  it('has the same number of elements of every tag', () => {
    expect(tagCounts(en)).toEqual(tagCounts(tr));
  });

  it('has the same data-* attribute names', () => {
    expect(dataAttrs(en)).toEqual(dataAttrs(tr));
  });

  it('declares its language', () => {
    expect(tr.documentElement.lang).toBe('tr');
    expect(en.documentElement.lang).toBe('en');
    expect(en.querySelector('meta[property="og:locale"]').getAttribute('content')).toBe('en_US');
  });

  it('links each page to the other', () => {
    expect(tr.querySelector('.nav-link--lang').getAttribute('href')).toBe('/en/');
    expect(en.querySelector('.nav-link--lang').getAttribute('href')).toBe('/');
    [tr, en].forEach((doc) => {
      const alternates = [...doc.querySelectorAll('link[rel="alternate"]')].map((link) => [link.hreflang, link.href]);
      expect(alternates).toEqual([
        ['tr', 'https://kaptan-seng429.vercel.app/'],
        ['en', 'https://kaptan-seng429.vercel.app/en/'],
        ['x-default', 'https://kaptan-seng429.vercel.app/'],
      ]);
    });
  });

  it('has no Turkish left in the English body', () => {
    const leftover = ALLOWED.reduce((text, allowed) => text.split(allowed).join(''), bodyText(en))
      .split('\n')
      .filter((line) => TURKISH_ONLY.test(line))
      .map((line) => line.trim());
    expect(leftover).toEqual([]);
  });
});
