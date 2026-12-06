import { beforeEach, describe, expect, it, vi } from 'vitest';

// grabfold needs a real layout engine; the glue is tested against a stand-in book that keeps
// its index and paints pages into the host the way grabfold's render callback would.
const fake = { index: 0, mounted: null, turnTo: vi.fn(), destroy: vi.fn(), fail: false };
vi.mock('./steps-book.js', () => ({
  mountStepsBook: (options) => {
    if (fake.fail) throw new Error('no book');
    fake.mounted = options;
    options.host.append(options.renderPage(fake.index), options.renderVerso(fake.index));
    return {
      index: () => fake.index,
      turnTo: (to) => {
        fake.turnTo(to);
        fake.index = to;
        options.onChange(to);
        return Promise.resolve(true);
      },
      destroy: fake.destroy,
    };
  },
}));

const STEPS = ['Bir', 'İki', 'Üç', 'Dört'].map((title, i) => ({ title, text: `${title} metni`, art: ['arrive', 'read', 'weigh', 'doubt'][i] }));

describe('enhanceStepsDrawer', () => {
  let enhanceStepsDrawer;
  let panel;
  let list;

  beforeEach(async () => {
    Object.assign(fake, { index: 0, mounted: null, fail: false });
    fake.turnTo.mockClear();
    fake.destroy.mockClear();
    document.body.innerHTML = '<div id="panel"><ol id="list"><li>1</li></ol></div>';
    panel = document.getElementById('panel');
    list = document.getElementById('list');
    ({ enhanceStepsDrawer } = await import('./steps-book-ui.js'));
  });

  const enhance = () => enhanceStepsDrawer({ panel, list, steps: STEPS, label: 'Altı adımda' });
  const press = (key, target = panel) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
  };

  it('puts the book in place of the list, one page per step with its plate, title and text', () => {
    enhance();
    expect(list.hidden).toBe(true);
    expect(fake.mounted.total).toBe(4);
    expect(fake.mounted.label).toBe('Altı adımda');
    const page = panel.querySelector('.steps-book__page');
    expect(page.querySelector('.steps-book__title').textContent).toBe('Bir');
    expect(page.querySelector('.steps-book__text').textContent).toBe('Bir metni');
    expect(page.querySelector('svg.storyboard__art')).not.toBeNull();
    expect(panel.querySelector('.steps-book__verso').getAttribute('aria-hidden')).toBe('true');
  });

  it('names its buttons and announces where the reader is', () => {
    enhance();
    const [prev, next] = panel.querySelectorAll('.steps-book__turn');
    expect(prev.getAttribute('aria-label')).toBe('Önceki adım');
    expect(next.getAttribute('aria-label')).toBe('Sonraki adım');
    const count = panel.querySelector('.steps-book__count');
    expect(count.getAttribute('aria-live')).toBe('polite');
    expect(count.textContent).toBe('Adım 1 / 4: Bir');
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(false);
  });

  it('turns with the buttons, inking the folio ticks', () => {
    enhance();
    const [prev, next] = panel.querySelectorAll('.steps-book__turn');
    next.click();
    next.click();
    expect(fake.turnTo).toHaveBeenLastCalledWith(2);
    expect(panel.querySelector('.steps-book__count').textContent).toBe('Adım 3 / 4: Üç');
    expect([...panel.querySelectorAll('.steps-book__ticks i')].map((t) => t.className)).toEqual(['is-done', 'is-done', 'is-current is-done', '']);
    prev.click();
    expect(fake.index).toBe(1);
  });

  it('hands the focus over when the focused button reaches the end of the book', () => {
    enhance();
    const [prev, next] = panel.querySelectorAll('.steps-book__turn');
    next.focus();
    press('End', next);
    expect(next.disabled).toBe(true);
    expect(document.activeElement).toBe(prev);
  });

  it('turns from the keys anywhere in the drawer, and leaves other keys alone', () => {
    enhance();
    expect(press('ArrowRight').defaultPrevented).toBe(true);
    expect(fake.index).toBe(1);
    press('End');
    expect(fake.index).toBe(3);
    expect(press('ArrowRight').defaultPrevented).toBe(false);
    press('Home');
    expect(fake.index).toBe(0);
    expect(press('Escape').defaultPrevented).toBe(false);
  });

  it('gives the list back when taken down', () => {
    const book = enhance();
    book.destroy();
    expect(fake.destroy).toHaveBeenCalled();
    expect(list.hidden).toBe(false);
    expect(panel.querySelector('.steps-book')).toBeNull();
    press('ArrowRight');
    expect(fake.turnTo).not.toHaveBeenCalled();
  });

  it('leaves the list untouched if the book cannot be built', () => {
    fake.fail = true;
    expect(enhance).toThrow('no book');
    expect(list.hidden).toBe(false);
    expect(panel.querySelector('.steps-book')).toBeNull();
  });
});
