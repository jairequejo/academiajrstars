/* Portada: aparición por secciones, cancha por etapas, vestuario de uniformes y penal contra Jota. */
(() => {
  'use strict';
  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
  const motion = () => document.documentElement.dataset.motion === 'on';

  /* Aparición al llegar a cada bloque */
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-revealed');
      observer.unobserve(entry.target);
    }), { threshold: 0.1 });
    $$('.section h2, .equipo-portal, .cancha, .schedule-picker, .step-card, .penal, .faq-list details').forEach((element, index) => {
      if (element.matches('h2')) {
        // El recorte va dentro: un título recortado por sí mismo nunca se detecta como visible.
        const line = document.createElement('span');
        line.append(...element.childNodes);
        element.append(line);
      }
      element.classList.add('aparece');
      element.style.setProperty('--espera', `${(index % 4) * 70}ms`);
      observer.observe(element);
    });
  }

  /* El WhatsApp flotante se aparta cuando ya hay otro botón de contacto a la vista */
  const flotante = $('.mobile-whatsapp');
  if (flotante && 'IntersectionObserver' in window) {
    const aLaVista = new Set();
    const vigia = new IntersectionObserver(entries => {
      entries.forEach(({ target, isIntersecting }) => aLaVista[isIntersecting ? 'add' : 'delete'](target));
      flotante.classList.toggle('se-aparta', aLaVista.size > 0);
    });
    $$('.hero-actions, .panel-info .button, .picker-action-bar, .kits-panel, .visit-actions, .pie').forEach(bloque => vigia.observe(bloque));
  }

  /* Fotos del equipo: se deslizan con el dedo, con las flechas o solas */
  const tira = $('.equipo-tira');
  if (tira) {
    const control = $('.equipo-control');
    const total = tira.children.length;
    let pase = 0;
    const actual = () => Math.round(tira.scrollLeft / tira.clientWidth);
    const mover = paso => tira.scrollTo({ left: ((actual() + paso + total) % total) * tira.clientWidth, behavior: motion() ? 'smooth' : 'auto' });
    const parar = () => { window.clearInterval(pase); pase = 0; };
    control.hidden = false;
    $$('button', control).forEach(boton => boton.addEventListener('click', () => { parar(); mover(Number(boton.dataset.paso)); }));
    // En cuanto alguien toca las fotos, dejan de avanzar solas.
    ['pointerdown', 'wheel', 'keydown', 'focusin'].forEach(tipo => tira.addEventListener(tipo, parar, { passive: true }));
    if ('IntersectionObserver' in window) {
      let visto = false;
      new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting) { parar(); return; }
        if (visto || !motion()) return;
        visto = true;
        pase = window.setInterval(() => { if (motion()) mover(1); }, 5000);
      }, { threshold: 0.4 }).observe(tira);
    }
  }

  /* Portal: pantallas reales del panel, solas o al tocar cada nombre */
  const pantallas = $$('.panel-pantallas img');
  if (pantallas.length) {
    const nombres = $$('.panel-elegir button');
    let vista = 0;
    let turno = 0;
    let visible = false;
    const ver = indice => {
      vista = indice;
      pantallas.forEach((pantalla, n) => {
        pantalla.classList.toggle('is-vista', n === indice);
        pantalla.setAttribute('aria-hidden', String(n !== indice));
      });
      nombres.forEach((nombre, n) => nombre.setAttribute('aria-pressed', String(n === indice)));
    };
    // Avanzan siempre: sin animaciones cambian de golpe, sin deslizarse.
    const seguir = espera => {
      window.clearTimeout(turno);
      if (visible) turno = window.setTimeout(() => { ver((vista + 1) % pantallas.length); seguir(3600); }, espera);
    };
    nombres[0].parentElement.hidden = false;
    nombres.forEach((nombre, n) => nombre.addEventListener('click', () => { ver(n); seguir(8000); }));
    ver(0);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        if (visible) pantallas.forEach(pantalla => { pantalla.loading = 'eager'; });
        seguir(3600);
      }, { threshold: 0.4 }).observe(pantallas[0].parentElement);
    }
  }

  /* Etapas: el balón avanza de zona en zona */
  const pitch = $('.cancha');
  if (pitch) {
    const zones = $$('.stage-card', pitch);
    let tour = 0;
    const go = index => {
      pitch.style.setProperty('--etapa', index);
      zones.forEach((zone, current) => zone.classList.toggle('is-active', current === index));
    };
    const stop = () => { window.clearInterval(tour); tour = 0; };
    zones.forEach((zone, index) => ['pointerenter', 'focus', 'click'].forEach(type => zone.addEventListener(type, () => { stop(); go(index); })));
    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        if (!motion()) return;
        let index = 0;
        tour = window.setInterval(() => { index += 1; go(index); if (index === zones.length - 1) stop(); }, 1100);
      }, { threshold: 0.45 });
      observer.observe(pitch);
    }
  }

  /* Vestuario */
  const kits = $('#uniformes');
  if (kits) {
    const names = { azul: 'Azul y rojo', salmon: 'Salmón y guinda' };
    const scene = $('.kits-escena', kits);
    const cards = $$('[data-kit-card]', kits);
    const bigNumber = $('.kits-dorsal', kits);
    const nameInput = $('#kit-input-nombre');
    const numberInput = $('#kit-input-numero');
    const link = $('#kits-wa');
    let turn = 0; // medias vueltas: par = frente, impar = espalda

    const SVG = 'http://www.w3.org/2000/svg';
    cards.forEach(card => {
      const back = $('.kit-cara--espalda', card);
      const image = $('img', back);
      image.srcset = `${card.dataset.kitLibre}-480.webp 480w, ${card.dataset.kitLibre}-768.webp 768w`;
      image.src = `${card.dataset.kitLibre}-480.webp`;
      const svg = document.createElementNS(SVG, 'svg');
      svg.setAttribute('viewBox', '0 0 768 1152');
      svg.setAttribute('aria-hidden', 'true');
      [['kit-nombre', 214], ['kit-numero', 474]].forEach(([className, y]) => {
        const text = document.createElementNS(SVG, 'text');
        text.setAttribute('class', className);
        text.setAttribute('x', card.dataset.kitCard === 'azul' ? 388 : 384);
        text.setAttribute('y', y);
        svg.append(text);
      });
      back.append(svg);
    });

    const paint = () => {
      cards.forEach(card => $('.kit-giro', card).style.setProperty('--giro', `${turn * 180}deg`));
      const back = Math.abs(turn) % 2;
      $$('[data-kit-view]', kits).forEach(button => button.setAttribute('aria-pressed', String(Number(button.dataset.kitView) === back)));
    };
    const show = view => { if (Math.abs(turn) % 2 !== view) turn += 1; paint(); };
    const print = () => {
      const name = nameInput.value.trim().toUpperCase() || 'JUGADOR';
      const number = numberInput.value || '10';
      $$('.kit-nombre', kits).forEach(text => {
        text.textContent = name;
        text.style.fontSize = `${Math.min(88, 560 / Math.max(name.length, 1))}px`;
      });
      $$('.kit-numero', kits).forEach(text => { text.textContent = number; });
      const giant = number;
      bigNumber.classList.toggle('es-solo', number.length === 1);
      if (bigNumber.textContent !== giant) {
        bigNumber.textContent = giant;
        bigNumber.classList.remove('cambia');
        void bigNumber.offsetWidth;
        bigNumber.classList.add('cambia');
      }
      // El nombre del menor no se envía: el mensaje lleva solo el modelo y el dorsal.
      const extra = numberInput.value ? ` con dorsal ${number}` : '';
      const message = `Hola, quiero consultar por el uniforme ${names[kits.dataset.kit].toLowerCase()}${extra} de JR Stars.`;
      link.href = `https://api.whatsapp.com/send?phone=51955515693&text=${encodeURIComponent(message)}`;
    };
    const pick = kit => {
      if (kit === kits.dataset.kit) return;
      kits.dataset.kit = kit;
      cards.forEach(card => {
        const active = card.dataset.kitCard === kit;
        card.classList.toggle('sale', !active);
        card.classList.toggle('is-active', active);
      });
      $$('[data-kit-pick]', kits).forEach(button => button.setAttribute('aria-pressed', String(button.dataset.kitPick === kit)));
      $('#kits-nombre').textContent = names[kit];
      print();
    };

    $$('[data-kit-pick]', kits).forEach(button => button.addEventListener('click', () => pick(button.dataset.kitPick)));
    $$('[data-kit-view]', kits).forEach(button => button.addEventListener('click', () => show(Number(button.dataset.kitView))));
    nameInput.addEventListener('input', () => {
      nameInput.value = nameInput.value.replace(/[^\p{L} .'-]/gu, '');
      show(1);
      print();
    });
    numberInput.addEventListener('input', () => {
      numberInput.value = numberInput.value.replace(/\D/g, '');
      show(1);
      print();
    });
    nameInput.addEventListener('focus', () => show(1));
    numberInput.addEventListener('focus', () => show(1));

    /* Girar con el dedo o el mouse; un toque simple da media vuelta */
    let start = null;
    const active = () => $('.kit-card.is-active .kit-giro', kits);
    scene.addEventListener('pointerdown', event => {
      if (event.button) return;
      start = { x: event.clientX, dx: 0, id: event.pointerId };
      scene.setPointerCapture(event.pointerId);
    });
    scene.addEventListener('pointermove', event => {
      if (!start || event.pointerId !== start.id) return;
      start.dx = event.clientX - start.x;
      active().classList.add('arrastra');
      active().style.setProperty('--giro', `${turn * 180 + start.dx * 0.55}deg`);
    });
    const release = event => {
      if (!start || event.pointerId !== start.id) return;
      const { dx } = start;
      start = null;
      active().classList.remove('arrastra');
      if (event.type === 'pointerup') {
        if (Math.abs(dx) < 6) turn += 1;
        else if (Math.abs(dx) > 50) turn += Math.sign(dx) * Math.max(1, Math.round(Math.abs(dx) * 0.55 / 180));
      }
      paint();
    };
    scene.addEventListener('pointerup', release);
    scene.addEventListener('pointercancel', release);

    kits.classList.add('kits-listo');
    print();
    paint();
    if ('IntersectionObserver' in window && motion()) {
      turn = -1;
      paint();
      const observer = new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        if (turn === -1) { turn = 0; paint(); }
      }, { threshold: 0.35 });
      observer.observe(scene);
    }
  }

  /* Penal: cuadros oficiales de Jota atajando + balón con trayectoria propia. */
  const penalty = $('#penal');
  if (penalty) {
    const [title, detail] = $('.penal-marcador', penalty).children;
    const keeper = $('.penal-jota', penalty);
    const goal = $('.penal-arco', penalty);
    const ball = $('.penal-balon', penalty);
    const buttons = $$('[data-tiro]', penalty);
    const CELL = 400;
    const HIT = 560;                 // El balón llega a las manos o a la red.
    const BALL = .1625;              // Diámetro del balón dibujado, respecto al cuadro.
    // [desde ms, cuadro]. 0-3 y 11-15 van sin balón; 4-10 lo tienen en las manos.
    const IDLE = [0, 15, 14, 15];
    const SAVE = [[0, 2], [200, 3], [HIT, 4], [640, 5], [740, 6], [860, 7], [1000, 8], [1480, 9], [1640, 10], [1900, 11], [2020, 12], [2140, 13], [2260, 14], [2380, 15]];
    const MISS = [[0, 2], [200, 3], [760, 2], [880, 1], [1750, 14], [1880, 15]];
    const SAVE_END = 2480;
    const MISS_END = 2000;
    const clamp = value => Math.max(0, Math.min(1, value));
    const out = value => 1 - Math.pow(1 - clamp(value), 3);
    const smooth = value => { const v = clamp(value); return v * v * (3 - 2 * v); };
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    canvas.width = canvas.height = CELL;
    canvas.setAttribute('aria-hidden', 'true');
    let sheet = null, asked = false, visible = false, raf = 0, drawn = '';
    let shots = 0, goals = 0, round = null, sway = 0;

    const draw = (frame, side = 1) => {
      if (!sheet || drawn === `${frame}|${side}`) return;
      drawn = `${frame}|${side}`;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, CELL, CELL);
      context.setTransform(side, 0, 0, 1, side < 0 ? CELL : 0, 0);
      context.drawImage(sheet, frame % 4 * CELL, Math.floor(frame / 4) * CELL, CELL, CELL, 0, 0, CELL, CELL);
    };
    const pose = (x, y, angle) => { keeper.style.transform = `translate(${x}px, ${y}px) rotate(${angle}deg)`; };
    const placeBall = (x, y, scale, turn, opacity = 1) => {
      ball.style.transform = `translate(${x}px, ${y}px) rotate(${turn}deg) scale(${scale})`;
      ball.style.opacity = String(opacity);
    };
    const frameAt = (steps, t) => steps.reduce((frame, step) => t >= step[0] ? step[1] : frame, steps[0][1]);

    /* Punto del cuadro de Jota, medido desde el balón en reposo. */
    const pointFrom = (state, px, py, x, y, angle) => {
      const size = keeper.clientWidth;
      const turn = angle * Math.PI / 180;
      const dx = state.side * (px - .5) * size;
      const dy = (py - .9) * size;
      return {
        x: goal.offsetLeft + goal.clientLeft + keeper.offsetLeft + size / 2 + x + dx * Math.cos(turn) - dy * Math.sin(turn) - (ball.offsetLeft + ball.clientWidth / 2),
        y: goal.offsetTop + goal.clientTop + keeper.offsetTop + size * .9 + y + dx * Math.sin(turn) + dy * Math.cos(turn) - (ball.offsetTop + ball.clientHeight / 2)
      };
    };

    const finish = () => {
      round = null;
      window.clearTimeout(finish.timer);
      penalty.classList.remove('tiro', 'ataja', 'gol');
      penalty.removeAttribute('aria-busy');
      keeper.style.transform = '';
      ball.style.transform = ball.style.opacity = '';
      buttons.forEach(button => { button.disabled = false; });
      draw(0);
    };
    const score = state => {
      if (state.scored) return;
      state.scored = true;
      shots += 1;
      goals += state.saved ? 0 : 1;
      penalty.classList.add(state.saved ? 'ataja' : 'gol');
      title.textContent = state.saved ? '¡Jota la atajó!' : '¡Gooool!';
      detail.textContent = `${goals} ${goals === 1 ? 'gol' : 'goles'} en ${shots} ${shots === 1 ? 'tiro' : 'tiros'}`;
    };

    /* Sin animaciones: se muestra directo el resultado y luego vuelve al arco. */
    const showResult = state => {
      score(state);
      if (state.saved) {
        draw(8, state.side);
        pose(state.x, 0, 0);
        if (sheet) ball.style.opacity = '0';
      } else {
        draw(1, state.shot || state.side);
        placeBall(state.end.x, state.end.y, state.scale, 0);
      }
      finish.timer = window.setTimeout(finish, 1500);
    };

    const step = (state, t) => {
      const size = keeper.clientWidth;
      const back = state.saved ? smooth((t - 1300) / 560) : smooth((t - 1200) / 600);
      const reach = out((t - 160) / (HIT - 160));
      const settle = smooth((t - HIT - 60) / 240);
      const x = state.from * (1 - reach) + state.x * reach * (1 - back);
      const hop = -Math.sin(clamp((t - 180) / 560) * Math.PI) * size * .07;
      const angle = state.angle * reach * (1 - settle);
      draw(frameAt(state.saved ? SAVE : MISS, t), !state.saved && t >= 760 && state.shot ? state.shot : state.side);
      pose(x, hop, angle);

      if (t < HIT) {
        const flight = clamp((t - 90) / (HIT - 90));
        const lift = Math.sin(flight * Math.PI) * 26;
        placeBall(state.end.x * flight, state.end.y * flight - lift, 1 + (state.scale - 1) * flight, flight * 420 * (state.shot || 1));
      } else if (state.saved) {
        // En las manos se ve el balón del propio dibujo; al soltarlo vuelve al punto.
        const toss = clamp((t - 1900) / 480);
        if (t < 1900 && sheet) ball.style.opacity = '0';
        else {
          const hand = state.hand || (state.hand = pointFrom(state, .853, .553, 0, 0, 0));
          placeBall(hand.x * (1 - toss), hand.y * (1 - toss * toss) - Math.sin(toss * Math.PI) * 18, state.scale + (1 - state.scale) * toss, -toss * 300 * state.side);
        }
      } else {
        // La red lo frena y cae al pasto.
        const fall = clamp((t - HIT - 60) / 420);
        const rebound = Math.abs(Math.sin(clamp((t - HIT - 480) / 260) * Math.PI)) * 12;
        const drop = (state.floor - state.end.y) * fall * fall - (fall === 1 ? rebound : 0);
        const gone = clamp((t - 1650) / 150);
        if (t < 1800) placeBall(state.end.x, state.end.y + drop, state.scale, 420 * (state.shot || 1) + fall * 60, 1 - gone);
        else placeBall(0, 0, 1, 0, clamp((t - 1800) / 180));
      }
      if (t >= HIT) score(state);
    };

    const schedule = () => { if (!raf && visible && !document.hidden) raf = window.requestAnimationFrame(tick); };
    function tick(now) {
      raf = 0;
      if (!visible || document.hidden || !motion()) return;
      if (round) {
        const t = now - round.start;
        if (t >= (round.saved ? SAVE_END : MISS_END)) finish();
        else step(round, Math.max(0, t));
      } else {
        sway = Math.sin(now / 620) * keeper.clientWidth * .05;
        draw(IDLE[Math.floor(now / 420) % IDLE.length]);
        pose(sway, 0, Math.sin(now / 620) * 1.2);
      }
      schedule();
    }

    const load = () => {
      if (asked) return;
      asked = true;
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => {
        sheet = image;
        keeper.append(canvas);
        penalty.classList.add('penal-listo');
        keeper.setAttribute('role', 'img');
        keeper.setAttribute('aria-label', 'Jota, mascota de JR Stars, de arquero');
        draw(0);
      };
      image.src = './img/jota-landing/arquero-frames.webp?v=20261229a'; // Si falla queda la imagen fija.
    };

    buttons.forEach(button => button.addEventListener('click', () => {
      if (round) return;
      const shot = Number(button.dataset.tiro);
      const dive = Math.floor(Math.random() * 3) - 1;
      const size = keeper.clientWidth;
      const saved = shot === dive;
      const side = dive || (shot || (Math.random() < .5 ? -1 : 1));
      const state = { shot, saved, side, scored: false, from: motion() ? sway : 0, angle: dive * 9, x: 0,
        scale: size * BALL / ball.clientWidth, start: performance.now() };
      const target = goal.clientWidth * .36;
      if (dive) state.x = dive * Math.max(0, target - (.847 - .5) * size);
      else if (saved) state.x = -side * size * .2;
      if (saved) {
        // Altura y giro exactos del instante de contacto: el balón cae justo en las manos.
        const hop = -Math.sin(clamp((HIT - 180) / 560) * Math.PI) * size * .07;
        state.end = pointFrom(state, .847, .531, state.x, hop, state.angle);
      } else {
        const middle = pointFrom(state, .5, .9, 0, 0, 0);
        state.end = { x: shot * target, y: goal.offsetTop + goal.clientHeight * (shot ? .34 : .2) - (ball.offsetTop + ball.clientHeight / 2) };
        state.floor = middle.y - size * BALL * .4;
      }
      round = state;
      penalty.classList.add('tiro');
      penalty.setAttribute('aria-busy', 'true');
      buttons.forEach(item => { item.disabled = true; });
      if (motion()) schedule();
      else showResult(state);
    }));

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        if (visible) { load(); schedule(); }
        else if (round) { score(round); finish(); }
      }, { rootMargin: '200px' }).observe(penalty);
    } else { visible = true; load(); schedule(); }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && round) { score(round); finish(); }
      else schedule();
    });
    new MutationObserver(() => {
      if (round) { score(round); finish(); }
      keeper.style.transform = '';
      schedule();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
  }
})();
