import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('createProductModal', () => {
  let mod;
  let mount;

  beforeEach(async () => {
    vi.resetModules();
    document.body.innerHTML = '<header class="site-header"></header><main id="main"></main><footer class="site-footer"></footer><div id="overlays"></div>';
    mount = document.getElementById('overlays');
    mod = await import('./product-modal.js');
  });

  it('sets two inked panels with numbered captions, explicit sizes and lazy pictures', () => {
    mod.createProductModal({ mount, captures: { 'panel-oneri': { width: 1400, height: 880 } }, lockScroll: vi.fn(), unlockScroll: vi.fn() });
    const shots = mount.querySelectorAll('.product-modal__shot');
    expect(shots).toHaveLength(2);
    const first = shots[0].querySelector('img');
    expect(first.getAttribute('width')).toBe('1400');
    expect(first.getAttribute('height')).toBe('880');
    expect(first.getAttribute('loading')).toBe('lazy');
    expect(first.alt.length).toBeGreaterThan(10);
    expect(shots[0].querySelectorAll('source')).toHaveLength(2);
    expect([...mount.querySelectorAll('.product-modal__num')].map((n) => n.textContent)).toEqual(['1', '2', '3', '1', '2', '3']);
    expect(mount.querySelector('.product-modal__note').textContent).toMatch(/Recorded with test data|Test verisiyle/);
  });

  it('places aria-hidden pins that mirror the caption list', () => {
    mod.createProductModal({ mount, lockScroll: vi.fn(), unlockScroll: vi.fn() });
    const shots = mount.querySelectorAll('.product-modal__shot');
    for (const shot of shots) {
      const pins = shot.querySelectorAll('.product-modal__pin');
      expect(pins).toHaveLength(3);
      expect(shot.querySelectorAll('.product-modal__callouts li')).toHaveLength(3);
      for (const pin of pins) expect(pin.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('keeps every callout position within 0-100 percent', async () => {
    const { PRODUCT_CALLOUTS } = await import('./product-callouts.js');
    for (const list of Object.values(PRODUCT_CALLOUTS)) {
      expect(list.length).toBeGreaterThan(0);
      for (const { x, y, text } of list) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(100);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(100);
        expect(text.length).toBeGreaterThan(5);
      }
    }
  });

  it('opens as a labelled dialog and closes on Escape', () => {
    const overlay = mod.createProductModal({ mount, lockScroll: vi.fn(), unlockScroll: vi.fn() });
    overlay.open();
    expect(document.getElementById('product-modal').dataset.state).toBe('open');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(overlay.isOpen()).toBe(false);
  });

  it('falls back to a fixed ratio when the capture sizes are missing or malformed', () => {
    expect(mod.sizeOf(null, 'panel-oneri')).toEqual({ width: 1400, height: 900 });
    expect(mod.sizeOf({ 'panel-oneri': { width: 'x' } }, 'panel-oneri')).toEqual({ width: 1400, height: 900 });
    expect(mod.sizeOf([{ name: 'panel-neden-1400', width: 10, height: 5 }], 'panel-neden')).toEqual({ width: 10, height: 5 });
  });

  it('loadCaptures never rejects', async () => {
    expect(await mod.loadCaptures(() => Promise.reject(new Error('offline')))).toBeNull();
  });
});
