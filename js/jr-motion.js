/* Preferencia de animaciones de JR Stars: respeta el sistema y permite elegir con [data-motion-toggle]. */
(() => {
  'use strict';
  const root = document.documentElement;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const read = (store, key) => { try { return store.getItem(key); } catch (_) { return null; } };
  const save = (store, key, value) => { try { store.setItem(key, value); } catch (_) { /* modo privado */ } };
  let chosen = read(localStorage, 'jr-motion');

  const paint = () => {
    const on = root.dataset.motion === 'on';
    document.querySelectorAll('[data-motion-toggle]').forEach(button => {
      button.setAttribute('aria-pressed', String(on));
      const label = button.querySelector('[data-motion-label]') || button;
      label.textContent = on ? 'Pausar animaciones' : 'Activar animaciones';
    });
  };
  const apply = () => {
    root.dataset.motion = chosen || (reduce.matches ? 'off' : 'on');
    paint();
    window.dispatchEvent(new CustomEvent('jrstars:motion', { detail: { on: root.dataset.motion === 'on', chosen } }));
  };

  window.jrMotion = { get on() { return root.dataset.motion === 'on'; }, get chosen() { return chosen; } };
  apply();
  // La cortina de entrada aparece una sola vez por visita.
  if (root.dataset.motion === 'on' && root.hasAttribute('data-telon') && !read(sessionStorage, 'jr-telon')) {
    root.classList.add('jr-telon');
    save(sessionStorage, 'jr-telon', '1');
    window.setTimeout(() => root.classList.remove('jr-telon'), 1100);
  }
  reduce.addEventListener('change', apply);
  document.addEventListener('DOMContentLoaded', paint);
  document.addEventListener('click', event => {
    if (!event.target.closest?.('[data-motion-toggle]')) return;
    chosen = root.dataset.motion === 'on' ? 'off' : 'on';
    save(localStorage, 'jr-motion', chosen);
    apply();
  });
})();
