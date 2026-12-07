/* Un gesto al aparecer; el último cuadro queda quieto hasta que se pulse. */
(() => {
  'use strict';
  const sheetCache = new Map();

  function loadSheet(url) {
    if (!sheetCache.has(url)) {
      sheetCache.set(url, new Promise((resolve, reject) => {
        const image = new Image();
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
    const replay = player.querySelector('[data-jota-replay]');
    const next = player.querySelector('[data-jota-next]');
    const label = player.querySelector('[data-jota-label]');
    const status = player.querySelector('[data-jota-status]');
    const context = canvas && canvas.getContext('2d');
    if (!image || !visual || !context || !replay || !next || !label || !playlist.length) return;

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
    let drawnFrame = -1;
    let requestId = 0;

    function updateControls() {
      player.dataset.jotaCurrent = playlist[index];
      player.dataset.jotaPlaying = String(active);
      player.dataset.jotaState = failed ? 'error' : loading ? 'loading' : requested ? 'playing' : started ? 'ended' : 'ready';
      replay.disabled = loading || requested;
      replay.textContent = failed ? 'Reintentar' : loading ? 'Cargando…' : requested ? 'En movimiento' : started ? 'Repetir' : 'Animar';
      replay.setAttribute('aria-label', failed ? 'Reintentar animación de Jota' : 'Volver a animar a Jota');
      next.disabled = loading;
      next.setAttribute('aria-label', 'Ver otro gesto de Jota');
      status.hidden = !failed;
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
      elapsed = Math.min(duration, now - startTime);
      let frame = 0;
      let boundary = sequence.durations[0];
      while (frame < sequence.frames - 1 && elapsed >= boundary) {
        frame += 1;
        boundary += sequence.durations[frame];
      }
      draw(frame);
      if (elapsed >= duration) {
        active = false;
        requested = false;
        animationFrame = 0;
        updateControls();
        return;
      }
      animationFrame = window.requestAnimationFrame(tick);
    }

    function suspend() {
      if (active) elapsed = Math.min(duration, performance.now() - startTime);
      window.cancelAnimationFrame(animationFrame);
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
      label.textContent = sequence.label;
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

    replay.addEventListener('click', () => { if (!requested && !loading) void play(); });
    next.addEventListener('click', () => { if (!loading) void play(true); });
    player.addEventListener('click', event => {
      if (!event.target.closest('button') && !requested && !loading) void play();
    });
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

  fetch('./img/jota-anim/sequences.json?v=20261207-once')
    .then(response => {
      if (!response.ok) throw new Error('No se pudo cargar el catálogo de Jota.');
      return response.json();
    })
    .then(catalog => document.querySelectorAll('[data-jota-player]').forEach(player => bindPlayer(player, catalog)))
    .catch(() => document.querySelectorAll('[data-jota-player]').forEach(player => {
      const status = player.querySelector('[data-jota-status]');
      status.hidden = false;
      player.querySelector('[data-jota-replay]').disabled = true;
      player.querySelector('[data-jota-next]').disabled = true;
    }));
})();
