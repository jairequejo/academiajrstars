// admin-ux.js — Buscador global, insignias del menú y chips de estado del panel.
(() => {
  const el = id => document.getElementById(id);
  const dialog = el('admin-buscador');
  const input = el('buscador-input');
  const results = el('buscador-results');
  const status = el('buscador-status');
  const MAX_ALUMNOS = 8;

  // Palabras con las que la gente busca cada sección.
  const SINONIMOS = {
    stats: 'resumen principal', alumnos: 'jugadores niños directorio lista', preinscripciones: 'preinscripciones matricula web formulario',
    cobranzas: 'cobranzas deudas mensualidad pagos morosos', batidos: 'pagar mensualidad creditos pagos', calendario: 'calendario faltas',
    scanner: 'scanner qr nfc camara escanear', rendimiento: 'rendimiento medidas biometria', ranking: 'comparar',
    entrenadores: 'profesores nomina sueldo equipo', uniformes: 'camiseta talla dorsal pedido', historial: 'movimientos boleta',
    configuracion: 'ajustes letra texto whatsapp instalar'
  };

  // ── Insignias ─────────────────────────────────────────
  const conteos = { cobranzas: 0, preinscripciones: 0 };

  function pintarInsignia(node, count) {
    if (!node) return;
    node.textContent = count > 99 ? '99+' : String(count);
    node.hidden = !(count > 0);
  }

  window.syncAdminNavBadges = (cambios = {}) => {
    Object.keys(cambios).forEach(key => { conteos[key] = Number(cambios[key]) || 0; });
    pintarInsignia(el('nav-cobranzas-badge'), conteos.cobranzas);
    // «Más» suma solo lo que no está visible en la barra inferior.
    let ocultos = 0;
    Object.entries(conteos).forEach(([page, count]) => {
      const boton = el(`bnav-${page}`);
      if (boton) pintarInsignia(boton.querySelector('.bnav-badge'), count);
      else ocultos += count;
    });
    const mas = el('bnav-mas');
    pintarInsignia(mas?.querySelector('.bnav-badge'), ocultos);
    mas?.setAttribute('aria-label', ocultos ? `Más secciones, ${ocultos} pendientes` : 'Más secciones');
  };

  // ── Buscador ──────────────────────────────────────────
  let alumnos = [];
  let estadoCarga = 'inicial';
  let abridor = null;

  async function cargarAlumnos() {
    if (!alumnos.length) alumnos = window.getAlumnosCache?.() || [];
    if (!alumnos.length) estadoCarga = 'cargando';
    pintar();
    const { data, error } = await Promise.resolve(
      window.supabaseClient.from('students')
        .select('id, full_name, first_names, last_names, dni, codigo_legacy, parent_name, sede, grupo, is_active, valid_until')
        .order('full_name')
    ).catch(err => ({ data: null, error: err }));
    if (error) console.warn('Buscador:', error);
    else alumnos = data || [];
    estadoCarga = error && !alumnos.length ? 'error' : 'listo';
    if (dialog.open) pintar();
  }

  function filaAlumno(a) {
    const est = window.getAlumnoEstado(a);
    const id = escapeAdminHtml(a.id);
    const sede = window.adminSedes?.getAlias?.(a.sede) || a.sede;
    const detalle = [a.dni ? `DNI ${a.dni}` : a.codigo_legacy, sede, a.grupo && `Grupo ${a.grupo}`].filter(Boolean).join(' · ');
    return `<li class="buscador-alumno">
      <button type="button" class="buscador-main" data-buscar-ficha="${id}">
        <strong>${escapeAdminHtml(a.full_name || 'Sin nombre')}</strong>
        <small>${escapeAdminHtml(detalle || 'Sin datos')}</small>
      </button>
      <span class="jr-pill ${est.pill}">${est.label}</span>
      ${a.is_active ? `<button type="button" class="btn btn-gold buscador-cobrar" data-buscar-cobrar="${id}" aria-label="Cobrar a ${escapeAdminHtml(a.full_name || 'alumno')}">Cobrar</button>` : ''}
    </li>`;
  }

  function pintar() {
    const q = normalizeAdminSearch(input.value);
    const palabras = q.split(/\s+/).filter(Boolean);
    const coincide = texto => { const t = normalizeAdminSearch(texto); return palabras.every(p => t.includes(p)); };

    const secciones = Object.entries(ADMIN_NAV_CATALOG)
      .filter(([page, item]) => !q || coincide(`${item.label} ${SINONIMOS[page] || ''}`));
    const encontrados = q
      ? alumnos.filter(a => coincide(`${a.full_name || ''} ${a.first_names || ''} ${a.last_names || ''} ${a.dni || ''} ${a.codigo_legacy || ''} ${a.parent_name || ''}`))
        .sort((a, b) => Number(b.is_active) - Number(a.is_active))
      : [];

    let html = '';
    if (encontrados.length) html += `<h3>Alumnos</h3><ul>${encontrados.slice(0, MAX_ALUMNOS).map(filaAlumno).join('')}</ul>`;
    if (secciones.length) {
      html += `<h3>${q ? 'Secciones' : 'Ir a una sección'}</h3><div class="buscador-secciones">${secciones.map(([page, item]) =>
        `<button type="button" data-buscar-seccion="${page}">${adminIcon(item.icon)}<span>${item.label}</span></button>`).join('')}</div>`;
    }
    if (q && estadoCarga === 'error') {
      html += '<div class="ux-empty"><strong>No se pudo cargar la lista de alumnos</strong><button type="button" class="btn btn-outline" data-buscar-reintentar>Reintentar</button></div>';
    } else if (q && estadoCarga === 'listo' && !encontrados.length && !secciones.length) {
      html += '<div class="ux-empty"><strong>Sin resultados</strong><p>Revisa la escritura o busca por DNI.</p></div>';
    }
    results.innerHTML = html;

    if (!q) status.textContent = 'Escribe el nombre del alumno, su DNI o el nombre del apoderado.';
    else if (estadoCarga === 'cargando') status.textContent = 'Cargando alumnos…';
    else if (estadoCarga === 'error') status.textContent = '';
    else if (encontrados.length > MAX_ALUMNOS) status.textContent = `Mostrando ${MAX_ALUMNOS} de ${encontrados.length}. Escribe más para afinar.`;
    else status.textContent = `${encontrados.length} ${encontrados.length === 1 ? 'alumno' : 'alumnos'}`;
  }

  function abrirBuscador() {
    // No se superpone a un registro, ficha o cobro en curso.
    if (dialog.open || document.querySelector('dialog[open], #pago-overlay, #modal-editar-alumno:not(.hidden)')) return;
    closeSidebar();
    abridor = document.activeElement;
    input.value = '';
    dialog.showModal();
    input.focus();
    cargarAlumnos();
  }

  function cerrar(devolverFoco = true) {
    dialog.close();
    if (devolverFoco) abridor?.focus?.();
  }

  document.addEventListener('click', event => {
    if (event.target.closest('[data-open-buscador]')) abrirBuscador();
  });
  el('buscador-close').addEventListener('click', () => cerrar());
  dialog.addEventListener('click', event => { if (event.target === dialog) cerrar(); });
  input.addEventListener('input', pintar);

  results.addEventListener('click', event => {
    const boton = event.target.closest('button');
    if (!boton) return;
    const { buscarFicha, buscarCobrar, buscarSeccion } = boton.dataset;
    if ('buscarReintentar' in boton.dataset) { cargarAlumnos(); return; }
    cerrar(false);
    if (buscarFicha) window.adminAlumnoUI.abrir(buscarFicha);
    else if (buscarCobrar) window.abrirPagoAlumno(buscarCobrar);
    else if (buscarSeccion) goTo(buscarSeccion);
  });

  dialog.addEventListener('keydown', event => {
    const opciones = [...results.querySelectorAll('.buscador-main, .buscador-secciones button')];
    if (event.key === 'Enter' && event.target === input) {
      event.preventDefault();
      if (input.value.trim()) opciones[0]?.click();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const actual = opciones.indexOf(document.activeElement);
    const siguiente = actual + (event.key === 'ArrowDown' ? 1 : -1);
    if (siguiente < 0) input.focus();
    else opciones[Math.min(siguiente, opciones.length - 1)]?.focus();
  });

  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      abrirBuscador();
    } else if (event.key === 'Escape' && el('sidebar').classList.contains('open')) {
      closeSidebar();
    }
  });

  // ── Chips de estado en Alumnos ────────────────────────
  el('alumnos-estado-chips').addEventListener('click', event => {
    const chip = event.target.closest('[data-estado]');
    if (!chip) return;
    const select = el('filtro-estado');
    select.value = chip.dataset.estado;
    // admin-select.js dibuja su propio control sobre el <select>.
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });

  // ── Menú «Más» en celular ─────────────────────────────
  // Lo que ya está en la barra inferior no se repite en la hoja de opciones.
  const barra = el('bottom-nav');
  const marcarRepetidos = () => {
    const items = [...document.querySelectorAll('#sidebar .sidebar-item[id^="nav-"]')];
    items.forEach(item => item.classList.toggle('en-barra', Boolean(document.getElementById(item.id.replace('nav-', 'bnav-')))));
    const visibles = items.filter(item => !item.classList.contains('en-barra'));
    items.forEach(item => item.classList.toggle('ultima-sola', visibles.length % 2 === 1 && item === visibles.at(-1)));
  };
  new MutationObserver(marcarRepetidos).observe(barra, { childList: true });
  marcarRepetidos();

  // ── Esqueletos ────────────────────────────────────────
  // Un 0 mientras carga parece un dato real: el número queda en silueta hasta que llega.
  const numeros = '.dash-kpi-value, #s-presentes, #s-ausentes, #s-total, .cobranza-metric strong, .cobranzas-tab-count, [id^="uniform-metric-"]';
  const llegada = new MutationObserver(cambios => cambios.forEach(({ target }) => {
    if (target.classList?.replace('esq-num', 'esq-listo')) target.addEventListener('animationend', () => target.classList.remove('esq-listo'), { once: true });
  }));
  document.querySelectorAll(numeros).forEach(numero => {
    numero.classList.add('esq-num');
    llegada.observe(numero, { childList: true });
  });
  // Si algo no llega, se ofrece reintentar en lugar de dejar la silueta para siempre.
  let espera;
  const vigilarCarga = () => {
    clearTimeout(espera);
    espera = setTimeout(() => {
      const pagina = document.querySelector('.page.active');
      pagina?.querySelectorAll('.esq-num').forEach(numero => { numero.classList.remove('esq-num'); numero.textContent = '—'; });
      pagina?.querySelectorAll('.esq').forEach(silueta => {
        if (!silueta.offsetParent) return;
        const reintentar = document.createElement('button');
        reintentar.type = 'button';
        reintentar.className = 'btn btn-outline esq-reintentar';
        reintentar.textContent = 'No cargó. Reintentar';
        reintentar.addEventListener('click', () => window.location.reload());
        silueta.replaceWith(reintentar);
      });
    }, 15000);
  };
  new MutationObserver(vigilarCarga).observe(document.body, { attributes: true, attributeFilter: ['data-admin-page'] });
  vigilarCarga();

  window.syncAdminNavBadges();
})();
