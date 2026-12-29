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
    $$('.hero-actions, .picker-action-bar, .kits-panel, .visit-actions, .pie').forEach(bloque => vigia.observe(bloque));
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

  /* Penal contra Jota */
  const penalty = $('#penal');
  if (penalty) {
    const [title, detail] = $('.penal-marcador', penalty).children;
    let shots = 0;
    let goals = 0;
    let busy = false;
    $$('[data-tiro]', penalty).forEach(button => button.addEventListener('click', () => {
      if (busy) return;
      busy = true;
      const shot = Number(button.dataset.tiro);
      const dive = Math.floor(Math.random() * 3) - 1;
      const saved = shot === dive;
      const wait = motion() ? 430 : 0;
      penalty.style.setProperty('--tiro', shot);
      penalty.style.setProperty('--jota', dive);
      penalty.classList.add('tiro');
      window.setTimeout(() => {
        shots += 1;
        goals += saved ? 0 : 1;
        penalty.classList.add(saved ? 'ataja' : 'gol');
        title.textContent = saved ? '¡Jota la atajó!' : '¡Gooool!';
        detail.textContent = `${goals} ${goals === 1 ? 'gol' : 'goles'} en ${shots} ${shots === 1 ? 'tiro' : 'tiros'}`;
      }, wait);
      window.setTimeout(() => {
        penalty.classList.remove('tiro', 'ataja', 'gol');
        penalty.style.setProperty('--jota', 0);
        busy = false;
      }, wait + 1500);
    }));
  }
})();
