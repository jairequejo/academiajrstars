/* Actuación de Jota en la landing; el portal conserva su reproductor propio. */
(() => {
  'use strict';

  const clips = {
    dribling: { label: 'Dribling', duration: 1280 },
    lamine: { label: 'Pasito Lamine', duration: 1280 },
    siuu: { label: '¡SIUU!', duration: 2160 },
    'six-seven': { label: 'Six Seven', duration: 1840 },
    trofeo: { label: 'Campeón', duration: 1840 },
    dominadas: { label: 'Dominadas', duration: 1280 },
    regate: { label: 'Regate', duration: 1280 },
    muecas: { label: 'Muecas', duration: 2560 },
    saludo: { label: 'Saludo', duration: 1760 },
    remate: { label: 'Remate a gol', duration: 2220 },
  };
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');

  function bindPlayer(player) {
    const playlist = (player.dataset.jotaPlaylist || '')
      .split(',').map((slug) => slug.trim()).filter((slug) => clips[slug]);
    const image = player.querySelector('img');
    const next = player.querySelector('[data-jota-next]');
    const pause = player.querySelector('[data-jota-pause]');
    const label = player.querySelector('[data-jota-label]');
    if (!image || !next || !pause || !label || !playlist.length) return;

    const base = (player.dataset.jotaBase || './img/jota-anim/').replace(/\/?$/, '/');
    let index = 0;
    let paused = false;
    let visible = !('IntersectionObserver' in window);
    let timer;
    let effectTimer;
    let warmImage;

    function refresh(feedback = false) {
      window.clearTimeout(timer);
      const slug = playlist[index];
      const clip = clips[slug];
      const playing = visible && !document.hidden && !paused && !motion.matches;
      const src = `${base}${slug}${playing ? '' : '-poster'}.webp`;
      if (image.getAttribute('src') !== src) image.src = src;
      image.alt = `Jota, mascota de JR Stars: ${clip.label}`;
      player.dataset.jotaCurrent = slug;
      player.dataset.jotaPlaying = String(playing);
      label.textContent = clip.label;
      next.setAttribute('aria-label', `Cambiar animación de Jota. Actual: ${clip.label}`);
      pause.hidden = motion.matches;
      pause.setAttribute('aria-pressed', String(paused));
      pause.setAttribute('aria-label', paused ? 'Reproducir animaciones de Jota' : 'Pausar animaciones de Jota');
      pause.querySelector('span').textContent = paused ? '▷' : 'Ⅱ';

      if (feedback && !motion.matches) {
        player.classList.add('is-switch');
        window.clearTimeout(effectTimer);
        effectTimer = window.setTimeout(() => player.classList.remove('is-switch'), 500);
      }

      if (!playing) return;
      // Dejar varias repeticiones completas antes de pasar al siguiente gesto.
      const delay = Math.ceil(5000 / clip.duration) * clip.duration;
      timer = window.setTimeout(() => {
        index = (index + 1) % playlist.length;
        refresh(true);
      }, delay);
      if (playlist.length > 1) {
        warmImage = new Image();
        warmImage.decoding = 'async';
        warmImage.src = `${base}${playlist[(index + 1) % playlist.length]}.webp`;
      }
    }

    function advance() {
      index = (index + 1) % playlist.length;
      refresh(true);
    }
    next.addEventListener('click', advance);
    player.addEventListener('click', (event) => {
      if (!event.target.closest('button')) advance();
    });
    pause.addEventListener('click', () => {
      paused = !paused;
      refresh();
    });
    image.addEventListener('error', () => {
      if (image.getAttribute('src') === `${base}${playlist[index]}-poster.webp`) return;
      paused = true;
      refresh();
    });
    document.addEventListener('visibilitychange', () => refresh());
    motion.addEventListener('change', () => refresh());

    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        refresh();
      }, { threshold: 0.1 });
      observer.observe(player);
    }
    refresh();
  }

  document.querySelectorAll('[data-jota-player]').forEach(bindPlayer);
})();
