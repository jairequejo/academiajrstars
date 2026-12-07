/* Controlador de animaciones cuadro a cuadro de Jota para Landing y Portal JR Stars */
(() => {
  'use strict';

  const JOTA_CLIPS = {
    saludo: 'Saludo',
    dribling: 'Dribling',
    lamine: 'Pasito Lamine',
    siuu: '¡SIUU!',
    'six-seven': 'Six Seven',
    trofeo: 'Campeón',
    dominadas: 'Dominadas',
    regate: 'Regate',
    muecas: 'Muecas',
  };

  const reducedMotionQuery = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

  function isReducedMotion() {
    return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
  }

  function buildSrc(base, slug) {
    const cleanBase = base.endsWith('/') ? base : `${base}/`;
    const suffix = isReducedMotion() ? '-poster.webp' : '.webp';
    return `${cleanBase}${slug}${suffix}`;
  }

  function parsePlaylist(raw) {
    return String(raw || '')
      .split(',')
      .map((item) => item.trim())
      .filter((slug) => Boolean(slug && JOTA_CLIPS[slug]));
  }

  function preloadClip(base, slug) {
    if (!slug) return;
    const img = new Image();
    img.decoding = 'async';
    img.src = buildSrc(base, slug);
  }

  function applyClip(player, img, labelEl, base, playlist, index, announceSwitch) {
    const slug = playlist[index];
    if (!slug || !img) return;
    const targetSrc = buildSrc(base, slug);
    if (img.getAttribute('src') !== targetSrc) {
      img.src = targetSrc;
    }
    img.dataset.jotaCurrent = slug;
    if (labelEl) {
      labelEl.textContent = JOTA_CLIPS[slug] || slug;
    }

    const nextSlug = playlist[(index + 1) % playlist.length];
    preloadClip(base, nextSlug);

    if (announceSwitch) {
      player.classList.remove('is-switch');
      void player.offsetWidth;
      player.classList.add('is-switch');
      window.clearTimeout(player._jotaSwitchTimer);
      player._jotaSwitchTimer = window.setTimeout(() => {
        player.classList.remove('is-switch');
      }, 550);
    }
  }

  function bindJotaPlayer(player) {
    if (!player || player.dataset.jotaBound === '1') return;

    const playlist = parsePlaylist(player.dataset.jotaPlaylist);
    const img = player.querySelector('img');
    if (!playlist.length || !img) return;

    const base = player.dataset.jotaBase || './img/jota-anim/';
    const labelEl = player.querySelector('[data-jota-label]');
    let index = 0;

    player.dataset.jotaBound = '1';
    if (!player.hasAttribute('tabindex')) {
      player.tabIndex = 0;
    }
    if (!player.hasAttribute('role')) {
      player.setAttribute('role', 'button');
    }
    if (!player.getAttribute('aria-label')) {
      player.setAttribute('aria-label', 'Cambiar animación de Jota');
    }

    applyClip(player, img, labelEl, base, playlist, index, false);

    const advance = (event) => {
      if (event) {
        event.preventDefault();
        event.stopPropagation();
      }
      if (playlist.length < 2) {
        applyClip(player, img, labelEl, base, playlist, index, true);
        return;
      }
      index = (index + 1) % playlist.length;
      applyClip(player, img, labelEl, base, playlist, index, true);
    };

    const nextBtn = player.querySelector('[data-jota-next]');
    if (nextBtn) {
      nextBtn.addEventListener('click', advance);
    }

    player.addEventListener('click', (event) => {
      if (event.target.closest('[data-jota-next]')) return;
      advance(event);
    });

    player.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      if (event.target.closest('button')) return;
      advance(event);
    });

    player._jotaRefreshMotion = () => {
      applyClip(player, img, labelEl, base, playlist, index, false);
    };
  }

  function initJotaPlayers(root = document) {
    const scope = root && typeof root.querySelectorAll === 'function' ? root : document;
    scope.querySelectorAll('[data-jota-player]').forEach(bindJotaPlayer);
  }

  if (reducedMotionQuery && typeof reducedMotionQuery.addEventListener === 'function') {
    reducedMotionQuery.addEventListener('change', () => {
      document.querySelectorAll('[data-jota-player]').forEach((player) => {
        if (typeof player._jotaRefreshMotion === 'function') {
          player._jotaRefreshMotion();
        }
      });
    });
  }

  window.JOTA_CLIPS = JOTA_CLIPS;
  window.initJotaPlayers = initJotaPlayers;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initJotaPlayers(document));
  } else {
    initJotaPlayers(document);
  }
})();
