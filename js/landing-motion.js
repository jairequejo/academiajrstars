(() => {
  const section = document.getElementById('uniformes');
  if (!section) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const toggle = section.querySelector('.kits-motion-toggle');
  const cards = [...section.querySelectorAll('.kit-card')];
  let paused = reducedMotion.matches;
  let visible = false;
  let timer = 0;

  const showView = (card, index) => {
    card.dataset.activeView = String(index);
    card.querySelectorAll('.kit-views figure').forEach((figure, current) => {
      const active = current === index;
      figure.classList.toggle('is-active', active);
      figure.setAttribute('aria-hidden', String(!active));
    });
    card.querySelectorAll('[data-kit-view]').forEach(button => {
      button.setAttribute('aria-pressed', String(Number(button.dataset.kitView) === index));
    });
  };

  cards.forEach(card => {
    showView(card, 0);
    card.querySelector('.kit-switch').hidden = false;
    card.querySelectorAll('[data-kit-view]').forEach(button => {
      button.addEventListener('click', () => showView(card, Number(button.dataset.kitView)));
    });
    // Reserve the larger images for the single-view presentation.
    card.querySelectorAll('img').forEach(image => {
      image.sizes = '(max-width: 680px) 72vw, (max-width: 1120px) 36vw, 300px';
    });
  });
  section.classList.add('kits-enhanced');
  toggle.hidden = false;

  const schedule = () => {
    window.clearInterval(timer);
    timer = 0;
    const running = !paused;
    section.classList.toggle('kits-paused', !running || !visible || document.hidden);
    section.classList.toggle('kits-motion-enabled', running);
    toggle.textContent = running ? 'Pausar movimiento' : 'Activar movimiento';
    toggle.setAttribute('aria-pressed', String(running));
    if (!running || !visible || document.hidden) return;
    timer = window.setInterval(() => {
      cards.forEach(card => {
        if (card.matches(':hover, :focus-within')) return;
        showView(card, 1 - Number(card.dataset.activeView));
      });
    }, 4800);
  };
  toggle.addEventListener('click', () => {
    paused = !paused;
    schedule();
  });
  reducedMotion.addEventListener('change', () => {
    paused = reducedMotion.matches;
    schedule();
  });
  document.addEventListener('visibilitychange', schedule);

  if ('IntersectionObserver' in window) {
    const visibilityObserver = new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting;
      if (visible) section.querySelectorAll('img').forEach(image => { image.loading = 'eager'; });
      schedule();
    }, { threshold: 0.12 });
    visibilityObserver.observe(section);

    const revealObserver = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-revealed');
        revealObserver.unobserve(entry.target);
      });
    }, { threshold: 0.12 });
    document.querySelectorAll('.section-heading, .promise-card, .stage-card, .kit-card, .schedule-picker, .step-card').forEach((element, index) => {
      element.classList.add('scroll-reveal');
      element.style.setProperty('--reveal-delay', `${index % 3 * 90}ms`);
      revealObserver.observe(element);
    });
  } else {
    visible = true;
  }
  schedule();
})();
