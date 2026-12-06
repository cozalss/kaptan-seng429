// en/index.html prints the rules, the chapter heads and the crew's names as static text (it must
// read with JavaScript off); the data modules hold the same English through pick(). This keeps the
// two in step, the way components/menu/menu-markup.test.js does for the Turkish page.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const html = readFileSync(`${path.resolve(process.cwd())}/en/index.html`, 'utf8');
const squash = (text) => text.replace(/\s+/g, ' ').trim();

let doc;
let events;
let menu;
let agents;

beforeAll(async () => {
  // locale.js reads <html lang> once at import: load the data modules fresh, as the /en/ page does.
  document.documentElement.lang = 'en';
  vi.resetModules();
  events = await import('../data/events.js');
  menu = await import('../ui/menu-drawer.js');
  agents = await import('../data/agents.js');
  doc = new DOMParser().parseFromString(html, 'text/html');
});

afterAll(() => {
  document.documentElement.removeAttribute('lang');
  vi.resetModules();
});

describe('en/index.html: the four rules match events.js', () => {
  it('prints E1–E4 with the English texts of events.js', () => {
    const rows = [...doc.querySelectorAll('#olaylar .articles > .article')];
    expect(rows).toHaveLength(events.EVENT_ARTICLES.length);
    rows.forEach((row, index) => {
      const article = events.EVENT_ARTICLES[index];
      expect(row.querySelector('.article__title').textContent).toBe(article.name);
      expect(squash(row.querySelector('.article__condition').textContent)).toBe(article.condition);
      expect(row.querySelector('.article__days').textContent).toBe(article.holding);
      expect(row.querySelector('.article__trigger')?.textContent ?? null).toBe(article.trigger);
    });
  });

  it('names the same sample issuer as the bench', () => {
    expect(doc.querySelector('.rules__sample').textContent).toBe(events.BENCH_COPY.issuer);
  });

  it('states the leak filter effect of events.js', () => {
    expect(squash(doc.querySelector('#filtre-sizinti').textContent)).toContain(events.BENCH_COPY.leakEffect.toLowerCase());
  });
});

describe('en/index.html: chapter heads match the contents', () => {
  it('opens every chapter with the running head the contents announce', () => {
    const heads = [...doc.querySelectorAll('.running-head')].map((head) => squash(head.textContent));
    const expected = menu.SECTION_LINKS.filter(({ target }) => target !== '#hero').map(menu.entryName);
    expect(heads).toEqual(expected);
    const [storm] = menu.SECTION_LINKS;
    expect(squash(doc.querySelector('.hero__masthead').textContent)).toBe(menu.entryName(storm));
  });
});

describe('en/index.html: the crew is named as in agents.js', () => {
  it('uses the agents’ English names in the course', () => {
    const course = squash(doc.querySelector('.rota__legs').textContent);
    ['Classifier', 'Reader', 'Materiality', 'Evidence', 'Skeptic', 'Compliance', 'Rule Engine', 'Risk Gate'].forEach((name) => {
      expect(agents.AGENTS.map((agent) => agent.name)).toContain(name);
      expect(course).toContain(name);
    });
  });
});
