import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SIX_STEPS } from '../data/six-steps.js';

describe('createStepsDrawer', () => {
  let createStepsDrawer;
  let mount;

  beforeEach(async () => {
    vi.resetModules();
    document.body.innerHTML = `
      <header class="site-header"></header>
      <main id="main"></main>
      <footer class="site-footer"></footer>
      <div id="overlays"></div>
    `;
    mount = document.getElementById('overlays');
    ({ createStepsDrawer } = await import('./steps-drawer.js'));
  });

  const mountDrawer = () => createStepsDrawer({ mount, lockScroll: vi.fn(), unlockScroll: vi.fn() });

  it('is a drawer named by its title', () => {
    const overlay = mountDrawer();
    expect(document.getElementById('steps-drawer').classList.contains('overlay--drawer')).toBe(true);
    expect(overlay.panel.getAttribute('aria-labelledby')).toBe('steps-drawer-title');
    expect(mount.querySelector('.steps-drawer__title').textContent).toBe('Altı adımda');
    expect(mount.querySelector('.steps-drawer__head').textContent).toContain('Bir bildirimin yolu');
    expect(mount.textContent).not.toMatch(/canlı/i);
  });

  it('draws the six static steps as numbered storyboard panels, captions below', () => {
    mountDrawer();
    const steps = [...mount.querySelectorAll('.steps-drawer__step')];
    expect(steps).toHaveLength(6);
    expect(steps.map((step) => step.querySelector('.steps-drawer__step-title').textContent)).toEqual(SIX_STEPS.map((s) => s.title));
    expect(steps[5].querySelector('.steps-drawer__step-num').textContent).toBe('6');
    steps.forEach((step) => {
      const art = step.querySelector('.steps-drawer__panel svg.storyboard__art');
      expect(art.getAttribute('aria-hidden')).toBe('true');
      expect(art.childElementCount).toBeGreaterThan(2);
      // the caption follows its panel
      expect(step.firstElementChild.classList.contains('steps-drawer__panel')).toBe(true);
    });
  });

  it('has no course date and no form fields', () => {
    mountDrawer();
    expect(mount.textContent).not.toMatch(/final|ocak 2027/i);
    expect(mount.querySelector('input, textarea, select, form')).toBeNull();
  });

  it('ends on the last step, with no button to a page section', () => {
    mountDrawer();
    expect(mount.querySelector('.steps-drawer__go')).toBeNull();
    expect(mount.querySelector('.steps-drawer__steps button')).toBeNull();
  });

  it('closes from the ✕ button', () => {
    const overlay = mountDrawer();
    overlay.open();
    mount.querySelector('.overlay__close').click();
    expect(overlay.isOpen()).toBe(false);
  });

  describe('the page-turn book', () => {
    const win = (reduced = false) => ({
      matchMedia: (query) => ({ matches: reduced && query.includes('reduce') }),
      ResizeObserver: function ResizeObserver() {},
    });
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

    it('is loaded on the first open only, with the steps and the drawer name', async () => {
      const destroy = vi.fn();
      const enhanceStepsDrawer = vi.fn(() => ({ destroy }));
      const loadUi = vi.fn(() => Promise.resolve({ enhanceStepsDrawer }));
      const overlay = createStepsDrawer({ mount, lockScroll: vi.fn(), unlockScroll: vi.fn(), loadUi, win: win() });
      expect(loadUi).not.toHaveBeenCalled();
      overlay.open();
      overlay.open(); // already loading
      await flush();
      overlay.close();
      overlay.open();
      await flush();
      expect(loadUi).toHaveBeenCalledTimes(1);
      expect(enhanceStepsDrawer).toHaveBeenCalledTimes(1);
      const [{ panel, list, steps, label }] = enhanceStepsDrawer.mock.calls[0];
      expect(panel).toBe(overlay.panel);
      expect(list.classList.contains('steps-drawer__steps')).toBe(true);
      expect(steps).toEqual(SIX_STEPS);
      expect(label).toBe('Altı adımda');
    });

    it('keeps the plain list under reduced motion, and takes a built book down for it', async () => {
      const destroy = vi.fn();
      const loadUi = vi.fn(() => Promise.resolve({ enhanceStepsDrawer: () => ({ destroy }) }));
      const motion = { reduced: false };
      const liveWin = { ...win(), matchMedia: (query) => ({ matches: motion.reduced && query.includes('reduce') }) };
      const overlay = createStepsDrawer({ mount, lockScroll: vi.fn(), unlockScroll: vi.fn(), loadUi, win: liveWin });
      overlay.open();
      await flush();
      overlay.close();
      motion.reduced = true;
      overlay.open();
      expect(destroy).toHaveBeenCalledTimes(1);

      const still = vi.fn();
      const reduced = createStepsDrawer({ mount, lockScroll: vi.fn(), unlockScroll: vi.fn(), loadUi: still, win: win(true) });
      reduced.open();
      expect(still).not.toHaveBeenCalled();
    });

    it('leaves the list when the book fails to load', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const overlay = createStepsDrawer({ mount, lockScroll: vi.fn(), unlockScroll: vi.fn(), loadUi: () => Promise.reject(new Error('offline')), win: win() });
      overlay.open();
      await flush();
      expect(error).toHaveBeenCalled();
      expect(mount.querySelector('.steps-drawer__steps').hidden).toBe(false);
      error.mockRestore();
    });
  });
});
