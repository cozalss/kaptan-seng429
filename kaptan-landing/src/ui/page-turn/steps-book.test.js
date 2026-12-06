import { describe, expect, it, vi } from 'vitest';

// grabfold itself needs real layout (it is checked in Chromium); here a stand-in records the
// options and plays the book model: a single page without covers, positions -1 … sheets - 2.
const made = [];
vi.mock('grabfold', () => ({
  Grabfold: class {
    constructor(host, options) {
      this.host = host;
      this.options = options;
      this.position = -1;
      this.handlers = new Set();
      this.destroy = vi.fn();
      made.push(this);
    }
    get bounds() {
      return { first: -1, last: this.options.sheets - 2 };
    }
    on(type, handler) {
      if (type === 'change') this.handlers.add(handler);
      return () => this.handlers.delete(handler);
    }
    turnTo(position) {
      this.position = position;
      this.handlers.forEach((handler) => handler({ position }));
      return Promise.resolve(true);
    }
  },
}));

const { mountStepsBook } = await import('./steps-book.js');

describe('mountStepsBook', () => {
  const mount = () => {
    const onChange = vi.fn();
    const renderPage = vi.fn((i) => Object.assign(document.createElement('article'), { textContent: `page ${i}` }));
    const renderVerso = vi.fn((i) => Object.assign(document.createElement('div'), { textContent: `back ${i}` }));
    const api = mountStepsBook({ host: document.createElement('div'), total: 6, label: 'Altı adımda', renderPage, renderVerso, onChange });
    return { api, onChange, renderPage, renderVerso, book: made.at(-1) };
  };

  it('makes a single-page book, one sheet per step, DOM fold, its keys left to the drawer', () => {
    const { book } = mount();
    expect(book.options).toMatchObject({ sheets: 6, covers: 'none', layout: 'single', keyboard: false, grabBlock: false, label: 'Altı adımda' });
    expect(book.options.foldRenderer).toBeUndefined();
  });

  it('paints a step on a front and its bleed on a back', () => {
    const { book, renderPage, renderVerso } = mount();
    const front = document.createElement('div');
    const back = document.createElement('div');
    book.options.render(front, { kind: 'front', sheet: 2 });
    book.options.render(back, { kind: 'back', sheet: 2 });
    book.options.render(document.createElement('div'), { kind: 'cover', side: 'front', face: 'inside' });
    expect(renderPage).toHaveBeenCalledWith(2);
    expect(renderVerso).toHaveBeenCalledWith(2);
    expect(front.textContent).toBe('page 2');
    expect(back.textContent).toBe('back 2');
    expect(renderPage).toHaveBeenCalledTimes(1);
  });

  it('speaks in step indices: turns to a step and reports where it landed', async () => {
    const { api, onChange, book } = mount();
    expect(api.index()).toBe(0);
    await api.turnTo(3);
    expect(book.position).toBe(2);
    expect(onChange).toHaveBeenLastCalledWith(3);
    await api.turnTo(99);
    expect(api.index()).toBe(5);
  });

  it('stops listening and takes the book down on destroy', async () => {
    const { api, onChange, book } = mount();
    api.destroy();
    expect(book.destroy).toHaveBeenCalled();
    await book.turnTo(1);
    expect(onChange).not.toHaveBeenCalled();
  });
});
