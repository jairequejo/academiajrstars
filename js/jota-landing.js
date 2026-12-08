/* Animación continua de Jota, sin controles ni rótulos en la landing. */
(() => {
  'use strict';
  const sheetCache = new Map();

  function loadSheet(url) {
    if (!sheetCache.has(url)) {
      sheetCache.set(url, new Promise((resolve, reject) => {
        const image = new Image();
        image.decoding = 'async';
        image.fetchPriority = 'low';
        image.onload = () => resolve(image);
        image.onerror = () => {
          sheetCache.delete(url);
          reject(new Error('No se pudo cargar el gesto de Jota.'));
        };
        image.src = url;
      }));
    }
    return sheetCache.get(url);
  }

  function bindPlayer(player, catalog) {
    const playlist = (player.dataset.jotaPlaylist || '').split(',')
      .map(slug => slug.trim()).filter(slug => catalog.clips[slug]);
    const image = player.querySelector('img');
    const visual = player.querySelector('[data-jota-visual]');
    const canvas = player.querySelector('canvas');
    const context = canvas && canvas.getContext('2d');
    if (!image || !visual || !context || !playlist.length) return;

    canvas.width = canvas.height = catalog.cell;
    const base = new URL(player.dataset.jotaBase || './img/jota-anim/', document.baseURI);
    let index = 0;
    let sheet;
    let sequence;
    let duration = 0;
    let visible = !('IntersectionObserver' in window);
    let started = false;
    let requested = false;
    let loading = false;
    let active = false;
    let failed = false;
    let elapsed = 0;
    let startTime = 0;
    let animationFrame = 0;
    let frameTimer = 0;
    let drawnFrame = -1;
    let requestId = 0;

    function updateControls() {
      player.dataset.jotaCurrent = playlist[index];
      player.dataset.jotaPlaying = String(active);
      player.dataset.jotaState = failed ? 'error' : loading ? 'loading' : requested ? 'playing' : started ? 'ended' : 'ready';
    }

    function draw(frame) {
      if (drawnFrame === frame) return;
      context.clearRect(0, 0, catalog.cell, catalog.cell);
      context.drawImage(sheet,
        (frame % catalog.columns) * catalog.cell, Math.floor(frame / catalog.columns) * catalog.cell,
        catalog.cell, catalog.cell, 0, 0, catalog.cell, catalog.cell);
      drawnFrame = frame;
      player.dataset.jotaFrame = String(frame + 1);
      player.classList.add('jota-ready');
    }

    function tick(now) {
      elapsed = (now - startTime) % duration;
      let frame = 0;
      let boundary = sequence.durations[0];
      while (frame < sequence.frames - 1 && elapsed >= boundary) {
        frame += 1;
        boundary += sequence.durations[frame];
      }
      draw(frame);
      // Dormir hasta el siguiente dibujo: conserva los tiempos sin 60 consultas/s.
      frameTimer = window.setTimeout(() => {
        frameTimer = 0;
        animationFrame = window.requestAnimationFrame(tick);
      }, Math.max(1, boundary - elapsed));
    }

    function suspend() {
      if (active) elapsed = (performance.now() - startTime) % duration;
      window.cancelAnimationFrame(animationFrame);
      window.clearTimeout(frameTimer);
      frameTimer = 0;
      animationFrame = 0;
      active = false;
      updateControls();
    }

    function resume() {
      if (!requested || loading || active || !visible || document.hidden || !sheet) return;
      active = true;
      startTime = performance.now() - elapsed;
      updateControls();
      tick(performance.now());
    }

    async function play(changeGesture = false) {
      const id = ++requestId;
      suspend();
      if (changeGesture) index = (index + 1) % playlist.length;
      const slug = playlist[index];
      sequence = catalog.clips[slug];
      duration = sequence.durations.reduce((sum, value) => sum + value, 0);
      image.alt = `Jota, mascota de JR Stars: ${sequence.label}`;
      elapsed = 0;
      started = true;
      requested = true;
      loading = true;
      failed = false;
      updateControls();
      try {
        const loaded = await loadSheet(new URL(sequence.file, base).href);
        if (id !== requestId) return;
        sheet = loaded;
        drawnFrame = -1;
        draw(0);
        loading = false;
        resume();
        updateControls();
      } catch (_) {
        if (id !== requestId) return;
        loading = false;
        requested = false;
        failed = true;
        updateControls();
      }
    }

    function checkVisibility() {
      if (!visible || document.hidden) suspend();
      else if (!started) void play();
      else resume();
    }

    document.addEventListener('visibilitychange', checkVisibility);
    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting && entry.intersectionRatio >= 0.1;
        checkVisibility();
      }, { threshold: 0.1 });
      observer.observe(visual);
    } else checkVisibility();
    updateControls();
  }

  fetch('./img/jota-landing/sequences.json?v=20261208-speed1')
    .then(response => {
      if (!response.ok) throw new Error('No se pudo cargar el catálogo de Jota.');
      return response.json();
    })
    .then(catalog => document.querySelectorAll('[data-jota-player]').forEach(player => bindPlayer(player, catalog)))
    .catch(() => {}); // Mantener los pósters si falla la descarga del catálogo.
})();
