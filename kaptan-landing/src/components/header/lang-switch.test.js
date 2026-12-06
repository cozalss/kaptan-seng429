import { describe, expect, it } from 'vitest';
import { LANG_COOKIE, initLangSwitch, langChoiceCookie } from './lang-switch.js';

describe('langChoiceCookie', () => {
  it('keeps the choice for a year on the whole site', () => {
    expect(langChoiceCookie('en')).toBe('kaptan-lang=en; path=/; max-age=31536000; SameSite=Lax');
    expect(langChoiceCookie('tr')).toBe('kaptan-lang=tr; path=/; max-age=31536000; SameSite=Lax');
  });

  it('names the cookie the server reads (kaptan-panel/src/lib/landing-lang.ts)', () => {
    expect(LANG_COOKIE).toBe('kaptan-lang');
  });
});

describe('initLangSwitch', () => {
  const page = (hreflang) => {
    document.body.innerHTML = `<a class="nav-link nav-link--lang" href="#" hreflang="${hreflang}">x</a>`;
    document.cookie = 'kaptan-lang=; max-age=0; path=/';
    return document.querySelector('.nav-link--lang');
  };
  const click = (el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

  it('remembers English when the visitor takes the EN link', () => {
    const link = page('en');
    initLangSwitch({ doc: document });
    click(link);
    expect(document.cookie).toContain('kaptan-lang=en');
  });

  it('remembers Turkish when the visitor takes the TR link', () => {
    const link = page('tr');
    initLangSwitch({ doc: document });
    click(link);
    expect(document.cookie).toContain('kaptan-lang=tr');
  });

  it('does nothing without the link, and stops after destroy', () => {
    document.body.innerHTML = '';
    expect(() => initLangSwitch({ doc: document }).destroy()).not.toThrow();
    const link = page('en');
    initLangSwitch({ doc: document }).destroy();
    click(link);
    expect(document.cookie).not.toContain('kaptan-lang=en');
  });
});
