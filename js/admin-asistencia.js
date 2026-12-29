// admin-asistencia.js — Pasar lista a mano: día, sede y horario, también en fechas pasadas.
(() => {
  const el = id => document.getElementById(id);
  const pagina = el('page-scanner');
  const lista = el('lista-alumnos');
  if (!pagina || !lista) return;

  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const CORTOS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
  const PATRON = { LMV: 'Lun, mié y vie', LXS: 'Lun, mié y sáb', MJS: 'Mar, jue y sáb' };
  const POR_PAGINA = 1000;
  const MODO_KEY = 'jr_admin_asistencia_modo';

  let alumnos = [];
  let grupos = [];
  let marcas = new Map(); // «alumno|fecha» → ids de asistencia
  let fecha = hoy();
  let sede = '';
  let horario = '';
  let vista = 'todos';
  let otrosDias = false;
  let carga = 0;
  let listo = false;
  let directo = false;
  const ocupados = new Set();

  // ── Fechas: siempre las de Perú ───────────────────────
  function fechaLima(valor) {
    const { year, month, day } = getAdminLimaParts(new Date(valor));
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  function hoy() { return fechaLima(Date.now()); }
  const mediodia = iso => new Date(`${iso}T12:00:00-05:00`);
  const sumarDias = (iso, n) => fechaLima(mediodia(iso).getTime() + n * 864e5);
  const diaSemana = iso => new Date(`${iso}T12:00:00Z`).getUTCDay();
  const nombreDia = iso => {
    const [, mes, dia] = iso.split('-').map(Number);
    return `${DIAS[diaSemana(iso)]} ${dia} ${MESES[mes - 1]}`;
  };
  const cuando = iso => iso === hoy() ? 'hoy' : iso === sumarDias(hoy(), -1) ? 'ayer' : `el ${nombreDia(iso)}`;

  // ── Horarios ──────────────────────────────────────────
  function horaCorta(inicio, fin) {
    const leer = t => { const [h, m] = String(t || '').split(':').map(Number); return { h, m, tarde: h >= 12, texto: `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}` }; };
    const a = leer(inicio), b = leer(fin);
    if (!Number.isFinite(a.h) || !Number.isFinite(b.h)) return '';
    const sufijo = x => x.tarde ? ' p. m.' : ' a. m.';
    return `${a.texto}${a.tarde === b.tarde ? '' : sufijo(a)} a ${b.texto}${sufijo(b)}`;
  }

  function grupoDe(a) {
    const misma = g => String(g.sedes?.nombre || '').toLowerCase() === String(a.sede || '').toLowerCase();
    return grupos.find(g => g.id === a.training_group_id)
      || grupos.find(g => misma(g) && g.code === a.grupo && (!a.horario || g.day_pattern === a.horario));
  }

  function prepararAlumno(a) {
    const g = grupoDe(a);
    const patron = String(a.horario || g?.day_pattern || '').trim().toUpperCase();
    const hora = g ? horaCorta(g.starts_at, g.ends_at) : '';
    return {
      ...a,
      _dias: CAL_SCHEDULE[patron] || null,
      _patron: PATRON[patron] || '',
      _hora: hora || (a.grupo ? `Grupo ${a.grupo}` : 'Sin horario'),
      _orden: hora ? String(g.starts_at) : a.grupo ? `90${a.grupo}` : '99'
    };
  }

  const leToca = (a, iso) => !a._dias || a._dias.includes(diaSemana(iso));
  const vino = (a, iso = fecha) => marcas.has(`${a.id}|${iso}`);
  const enSede = a => !sede || String(a.sede || '').toLowerCase() === sede.toLowerCase();

  // ── Datos ─────────────────────────────────────────────
  async function traerMarcas(desde, hasta) {
    const filas = [];
    for (let i = 0; ; i += POR_PAGINA) {
      const { data, error } = await window.supabaseClient.from('attendance').select('id, student_id, created_at')
        .gte('created_at', `${desde}T00:00:00-05:00`).lte('created_at', `${hasta}T23:59:59.999-05:00`)
        .order('id').range(i, i + POR_PAGINA - 1);
      if (error) throw error;
      filas.push(...(data || []));
      if (!data || data.length < POR_PAGINA) return filas;
    }
  }

  function guardarMarcas(filas, desde, hasta) {
    [...marcas.keys()].forEach(clave => { const dia = clave.split('|')[1]; if (dia >= desde && dia <= hasta) marcas.delete(clave); });
    filas.forEach(f => {
      if (!f.student_id || !f.created_at) return;
      const clave = `${f.student_id}|${fechaLima(f.created_at)}`;
      marcas.set(clave, [...(marcas.get(clave) || []), f.id]);
    });
  }

  async function refrescar(desde, hasta = desde) { guardarMarcas(await traerMarcas(desde, hasta), desde, hasta); }

  async function cargar() {
    const turno = ++carga;
    if (!listo) lista.innerHTML = '<div class="esq">Cargando…</div>';
    try {
      const desde = sumarDias(hoy(), -6);
      const [alumnosRes, gruposRes, filas, otras] = await Promise.all([
        window.supabaseClient.from('students').select('*').eq('is_active', true).order('full_name'),
        window.supabaseClient.from('training_groups').select('id, code, day_pattern, starts_at, ends_at, sedes(nombre)'),
        traerMarcas(desde, hoy()),
        fecha < desde ? traerMarcas(fecha, fecha) : null,
        window.adminSedes?.load?.()
      ]);
      if (turno !== carga) return;
      if (alumnosRes.error) throw alumnosRes.error;
      grupos = gruposRes.data || []; // Sin grupos se sigue pasando lista con la letra del grupo.
      alumnos = (alumnosRes.data || []).map(prepararAlumno);
      guardarMarcas(filas, desde, hoy());
      if (otras) guardarMarcas(otras, fecha, fecha);
      listo = true;
      pintar();
      // Las fotos llegan después para no demorar la lista.
      if (typeof loadAlumnosFotos === 'function') Promise.resolve(loadAlumnosFotos()).then(pintar).catch(() => {});
    } catch (e) {
      if (turno !== carga) return;
      console.error(e);
      lista.innerHTML = '<div class="ux-empty"><strong>No se pudo cargar la lista</strong><button type="button" class="btn btn-outline" data-lista-reintentar>Reintentar</button></div>';
    }
  }

  // ── Pantalla ──────────────────────────────────────────
  const chip = (dato, valor, texto, activo, extra = '') =>
    `<button type="button" data-${dato}="${escapeAdminHtml(valor)}" aria-pressed="${activo}">${escapeAdminHtml(texto)}${extra}</button>`;

  function pintarDias() {
    const deSede = alumnos.filter(enSede);
    const ultimos = Array.from({ length: 7 }, (_, i) => sumarDias(hoy(), -i));
    el('lista-dias').innerHTML = ultimos.map((iso, i) => {
      const cuantos = deSede.filter(a => vino(a, iso)).length;
      const entrenan = deSede.some(a => a._dias && a._dias.includes(diaSemana(iso)));
      const falta = !cuantos && entrenan && i > 0;
      const estado = cuantos ? `${cuantos} ${cuantos === 1 ? 'vino' : 'vinieron'}` : entrenan ? (i ? 'Sin lista' : 'Por tomar') : 'Descanso';
      return `<button type="button" data-dia="${iso}" class="${falta ? 'falta' : ''}" aria-pressed="${iso === fecha}">
        <strong>${i === 0 ? 'Hoy' : i === 1 ? 'Ayer' : `${CORTOS[diaSemana(iso)]} ${Number(iso.slice(8))}`}</strong><small>${estado}</small></button>`;
    }).join('');
    const otra = el('lista-fecha');
    otra.max = hoy();
    otra.value = fecha;
    otra.closest('label').classList.toggle('activa', !ultimos.includes(fecha));
  }

  function delDia() { return alumnos.filter(a => enSede(a) && (otrosDias || leToca(a, fecha) || vino(a))); }

  function pintarFiltros() {
    const nombres = new Map();
    alumnos.forEach(a => { if (a.sede) nombres.set(String(a.sede).toLowerCase(), a.sede); });
    el('lista-sedes').innerHTML = chip('sede', '', 'Todas', !sede)
      + [...nombres.values()].sort((a, b) => a.localeCompare(b, 'es')).map(n => chip('sede', n, window.adminSedes?.getAlias?.(n) || n, sede.toLowerCase() === n.toLowerCase())).join('');

    const horas = new Map();
    delDia().forEach(a => horas.set(a._hora, { orden: a._orden, n: (horas.get(a._hora)?.n || 0) + 1 }));
    if (horario && !horas.has(horario)) horario = '';
    el('lista-horarios').innerHTML = chip('horario', '', 'Todos', !horario)
      + [...horas].sort((a, b) => a[1].orden.localeCompare(b[1].orden)).map(([hora, { n }]) => chip('horario', hora, hora, hora === horario, ` <b>${n}</b>`)).join('');
  }

  function visibles() {
    const palabras = normalizeAdminSearch(el('lista-buscar').value).split(/\s+/).filter(Boolean);
    // Al buscar por nombre se busca en todos: también puede venir en un día que no le toca.
    const base = palabras.length
      ? alumnos.filter(a => { const t = normalizeAdminSearch(`${a.full_name || ''} ${a.first_names || ''} ${a.last_names || ''} ${a.dni || ''} ${a.codigo_legacy || ''}`); return palabras.every(p => t.includes(p)); })
      : delDia().filter(a => !horario || a._hora === horario);
    return { base, buscando: palabras.length > 0 };
  }

  function fila(a) {
    const si = vino(a);
    const ocupado = ocupados.has(`${a.id}|${fecha}`);
    const detalle = [!sede && a.sede && (window.adminSedes?.getAlias?.(a.sede) || a.sede), a._hora, a._patron].filter(Boolean).join(' · ');
    const pago = window.getAlumnoEstado?.(a);
    return `<li><button type="button" class="lista-fila" data-alumno="${escapeAdminHtml(a.id)}" aria-pressed="${si}" ${ocupado ? 'aria-busy="true" disabled' : ''}>
      ${window.renderAlumnoAvatarHtml ? window.renderAlumnoAvatarHtml(a) : ''}
      <span class="lista-nombre"><strong>${escapeAdminHtml(a.full_name || 'Sin nombre')}</strong><small>${escapeAdminHtml(detalle)}${pago?.key === 'vencido' ? ' <em>Por pagar</em>' : ''}${leToca(a, fecha) ? '' : ' <em>No le toca este día</em>'}</small></span>
      <span class="lista-estado">${ocupado ? 'Guardando…' : si ? `${adminIcon('check')} Vino` : 'Marcar'}</span>
    </button></li>`;
  }

  function pintarLista() {
    const { base, buscando } = visibles();
    const presentes = base.filter(a => vino(a));
    const faltan = base.length - presentes.length;
    const filas = vista === 'faltan' ? base.filter(a => !vino(a)) : vista === 'vinieron' ? presentes : base;

    el('lista-titulo').textContent = fecha === hoy() ? `Hoy, ${nombreDia(fecha)}` : nombreDia(fecha).replace(/^./, l => l.toUpperCase());
    el('lista-cuenta').innerHTML = `<b>${presentes.length}</b> de ${base.length}`;
    el('lista-barra').style.setProperty('--avance', base.length ? presentes.length / base.length : 0);
    el('lista-vistas').innerHTML = chip('vista', 'todos', 'Todos', vista === 'todos') + chip('vista', 'faltan', 'Faltan', vista === 'faltan', ` <b>${faltan}</b>`) + chip('vista', 'vinieron', 'Vinieron', vista === 'vinieron', ` <b>${presentes.length}</b>`);
    const todos = el('lista-todos');
    todos.hidden = buscando || faltan < 2;
    todos.disabled = ocupados.size > 0;
    todos.textContent = `Marcar a los ${faltan} que faltan`;
    el('lista-otros').checked = otrosDias;

    const vacio = buscando ? ['Nadie con ese nombre', 'Revisa la escritura o busca por DNI.']
      : !base.length ? ['Nadie entrena este día', 'Elige otro día o activa «Ver también a los que no les toca».']
        : vista === 'faltan' ? ['¡Lista completa!', 'Todos están marcados.'] : ['Aún no marcas a nadie', 'Toca «Todos» y marca a los que vinieron.'];
    lista.innerHTML = filas.length ? `<ul>${filas.map(fila).join('')}</ul>` : `<div class="ux-empty"><strong>${vacio[0]}</strong><p>${vacio[1]}</p></div>`;
  }

  function pintar() {
    if (!listo) return;
    // Conservar el foco: la lista se vuelve a dibujar con cada toque.
    const foco = document.activeElement?.dataset?.alumno;
    pintarDias();
    pintarFiltros();
    pintarLista();
    if (foco) lista.querySelector(`[data-alumno="${CSS.escape(foco)}"]`)?.focus({ preventScroll: true });
  }

  // ── Guardar ───────────────────────────────────────────
  // Se confirma leyendo la base otra vez: solo se ve «Vino» si quedó guardado.
  async function marcar(ids, dia) {
    await refrescar(dia); // Otro celular o el escáner pudo marcarlo antes.
    const nuevos = alumnos.filter(a => ids.includes(a.id) && !vino(a, dia));
    if (nuevos.length) {
      const momento = dia === hoy() ? new Date().toISOString() : mediodia(dia).toISOString();
      const { error } = await window.supabaseClient.from('attendance').insert(nuevos.map(a => ({
        student_id: a.id, created_at: momento, source: 'manual', ...(a.tenant_id ? { tenant_id: a.tenant_id } : {})
      })));
      if (error) throw error;
      await refrescar(dia);
    }
    if (alumnos.some(a => ids.includes(a.id) && !vino(a, dia))) throw new Error('No quedó guardado');
  }

  async function quitar(a, dia) {
    await refrescar(dia);
    const ids = marcas.get(`${a.id}|${dia}`);
    if (!ids) return;
    const { error } = await window.supabaseClient.from('attendance').delete().in('id', ids);
    if (error) throw error;
    await refrescar(dia);
    if (vino(a, dia)) throw new Error('No se quitó');
  }

  async function guardar(ids, accion, aviso, dia = fecha) {
    const claves = ids.map(id => `${id}|${dia}`);
    if (claves.some(c => ocupados.has(c))) return;
    if (!navigator.onLine) { showToast('Sin internet. Conéctate para guardar.', 'error'); return; }
    claves.forEach(c => ocupados.add(c));
    pintar();
    try {
      await accion(dia);
      showToast(aviso);
    } catch (e) {
      console.error('Asistencia:', e);
      showToast('No se guardó. Inténtalo otra vez.', 'error');
    } finally {
      claves.forEach(c => ocupados.delete(c));
      pintar();
    }
  }

  async function elegirDia(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso > hoy()) { el('lista-fecha').value = fecha; showToast('Elige hoy o un día que ya pasó.', 'error'); return; }
    fecha = iso;
    vista = 'todos';
    pintar();
    if (iso < sumarDias(hoy(), -6)) {
      lista.innerHTML = '<div class="esq">Cargando…</div>';
      try { await refrescar(iso); if (fecha === iso) pintar(); } catch (e) { console.error(e); if (fecha === iso) lista.innerHTML = '<div class="ux-empty"><strong>No se pudo cargar ese día</strong><button type="button" class="btn btn-outline" data-lista-reintentar>Reintentar</button></div>'; }
    }
  }

  // ── Lista o cámara ────────────────────────────────────
  function modo(nuevo) {
    const camara = nuevo === 'camara';
    try { localStorage.setItem(MODO_KEY, camara ? 'camara' : 'lista'); } catch {}
    pagina.querySelectorAll('[data-asistencia-modo]').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.asistenciaModo === 'camara') === camara)));
    el('asistencia-lista').hidden = camara;
    el('asistencia-camara').hidden = !camara;
    if (camara) setTimeout(() => { if (pagina.classList.contains('active') && !el('asistencia-camara').hidden) initAdminScanner(); }, 200);
    else { stopAdminScanner(); cargar(); }
  }

  pagina.addEventListener('click', event => {
    const b = event.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.asistenciaModo) modo(d.asistenciaModo);
    else if ('listaReintentar' in d) cargar();
    else if (d.dia) elegirDia(d.dia);
    else if ('sede' in d) { sede = d.sede; horario = ''; pintar(); }
    else if ('horario' in d) { horario = d.horario; pintar(); }
    else if (d.vista) { vista = d.vista; pintar(); }
    else if (d.alumno) {
      const a = alumnos.find(x => String(x.id) === d.alumno);
      if (!a) return;
      if (!vino(a)) guardar([a.id], dia => marcar([a.id], dia), `${a.full_name} vino ${cuando(fecha)}`);
      else if (confirm(`¿Quitar la asistencia de ${a.full_name} de ${nombreDia(fecha)}?`)) guardar([a.id], dia => quitar(a, dia), 'Asistencia quitada');
    } else if (b.id === 'lista-todos') {
      const ids = visibles().base.filter(a => !vino(a)).map(a => a.id);
      const donde = [sede && (window.adminSedes?.getAlias?.(sede) || sede), horario].filter(Boolean).join(', ') || 'todas las sedes y horarios';
      if (ids.length && confirm(`¿Marcar que vinieron ${ids.length} alumnos?\n\n${nombreDia(fecha)} · ${donde}`)) guardar(ids, dia => marcar(ids, dia), `${ids.length} asistencias guardadas`);
    }
  });
  el('lista-buscar').addEventListener('input', () => { if (listo) pintarLista(); });
  el('lista-fecha').addEventListener('change', event => { if (event.target.value) elegirDia(event.target.value); });
  el('lista-otros').addEventListener('change', event => { otrosDias = event.target.checked; pintar(); });

  window.adminAsistencia = {
    entrar() {
      // Entrar desde el menú siempre empieza en hoy, aunque el panel lleve días abierto.
      if (!directo) { fecha = hoy(); vista = 'todos'; el('lista-buscar').value = ''; }
      directo = false;
      let guardado = 'lista';
      try { guardado = localStorage.getItem(MODO_KEY) || 'lista'; } catch {}
      modo(guardado);
    },
    // Desde «Asistencia del mes»: abre la lista en ese día, con el alumno ya buscado.
    abrir(iso, nombre = '') {
      directo = true;
      fecha = iso;
      sede = horario = '';
      vista = 'todos';
      el('lista-buscar').value = nombre;
      try { localStorage.setItem(MODO_KEY, 'lista'); } catch {}
      goTo('scanner');
    }
  };
  if (pagina.classList.contains('active')) window.adminAsistencia.entrar();
})();
