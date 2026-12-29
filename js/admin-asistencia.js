// admin-asistencia.js — Registro de asistencia en tabla: alumnos en filas, días en columnas.
(() => {
  const el = id => document.getElementById(id);
  const pagina = el('page-scanner');
  const lista = el('lista-alumnos');
  if (!pagina || !lista) return;

  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const CORTOS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
  const POR_PAGINA = 1000;
  const SEDE_KEY = 'jr_admin_asistencia_sede';
  const celular = window.matchMedia('(max-width: 700px)');
  const vertical = window.matchMedia('(max-width: 1000px)');
  const cuantosDias = () => celular.matches ? 3 : vertical.matches ? 4 : 6;
  const PALOMA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.6 4.6L19 7.5"/></svg>';
  const CRUZ = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';

  let alumnos = [];
  let grupos = [];
  let marcas = new Map(); // «alumno|fecha» → ids de asistencia
  let fecha = hoy(); // columna elegida
  let fin = fecha; // último día que se ve
  let diaAbierto = fecha;
  let sede = '';
  try { sede = localStorage.getItem(SEDE_KEY) || ''; } catch {}
  let horario = '';
  let vista = 'todos';
  let otrosDias = false;
  let carga = 0;
  let listo = false;
  let directo = false;
  const cargados = new Set();
  const pendientes = new Map(); // «alumno|fecha» → 'marcar' | 'quitar'
  const recienMarcados = new Set();
  let guardando = false;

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
      _desde: a.created_at ? fechaLima(a.created_at) : '',
      _hora: hora || (a.grupo ? `Grupo ${a.grupo}` : 'Sin horario'),
      _orden: hora ? String(g.starts_at) : a.grupo ? `90${a.grupo}` : '99'
    };
  }

  const entrena = (a, iso) => Boolean(a._dias) && a._dias.includes(diaSemana(iso));
  const leToca = (a, iso) => !a._dias || entrena(a, iso);
  const guardado = (a, iso) => marcas.has(`${a.id}|${iso}`);
  const vino = (a, iso = fecha) => {
    const pendiente = pendientes.get(`${a.id}|${iso}`);
    return pendiente ? pendiente === 'marcar' : guardado(a, iso);
  };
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
    for (let dia = desde; dia <= hasta; dia = sumarDias(dia, 1)) cargados.add(dia);
  }

  async function refrescar(desde, hasta = desde) { guardarMarcas(await traerMarcas(desde, hasta), desde, hasta); }

  async function cargar() {
    const turno = ++carga;
    if (!listo) lista.innerHTML = '<div class="esq">Cargando…</div>';
    try {
      const hasta = fin > fecha ? fin : fecha;
      const desde = sumarDias(fecha < hasta ? fecha : hasta, -12);
      const [alumnosRes, gruposRes, filas] = await Promise.all([
        window.supabaseClient.from('students').select('*').eq('is_active', true).order('full_name'),
        window.supabaseClient.from('training_groups').select('id, code, day_pattern, starts_at, ends_at, sedes(nombre)'),
        traerMarcas(desde, hasta),
        window.adminSedes?.load?.()
      ]);
      if (turno !== carga) return;
      if (alumnosRes.error) throw alumnosRes.error;
      grupos = gruposRes.data || []; // Sin grupos se sigue pasando lista con la letra del grupo.
      alumnos = (alumnosRes.data || []).map(prepararAlumno);
      if (!alumnos.some(enSede)) sede = '';
      guardarMarcas(filas, desde, hasta);
      listo = true;
      pintar();
      // Las fotos llegan después para no demorar la lista.
      if (typeof loadAlumnosFotos === 'function') Promise.resolve(loadAlumnosFotos()).then(pintar).catch(() => {});
    } catch (e) {
      if (turno !== carga) return;
      console.error(e);
      if (listo) { pintar(); showToast('No se pudo actualizar la lista. Revisa tu internet.', 'error'); return; }
      lista.innerHTML = '<div class="ux-empty"><strong>No se pudo cargar la lista</strong><button type="button" class="btn btn-outline" data-lista-reintentar>Reintentar</button></div>';
    }
  }

  // ── Pantalla ──────────────────────────────────────────
  const chip = (dato, valor, texto, activo, extra = '') =>
    `<button type="button" data-${dato}="${escapeAdminHtml(valor)}" aria-pressed="${activo}">${escapeAdminHtml(texto)}${extra}</button>`;
  const aliasSede = nombre => window.adminSedes?.getAlias?.(nombre) || nombre;

  // Los días que se ven: terminan en «fin» y saltan los que nadie entrena.
  function diasVisibles() {
    const dias = [];
    const cuantos = cuantosDias();
    for (let iso = fin, n = 0; dias.length < cuantos && n < 14; iso = sumarDias(iso, -1), n++) {
      if (iso === hoy() || iso === fecha || alumnos.some(a => entrena(a, iso) || vino(a, iso))) dias.unshift(iso);
    }
    return dias;
  }

  const delFiltro = a => enSede(a) && (!horario || a._hora === horario);
  function resumenDia(iso) {
    const grupo = alumnos.filter(delFiltro);
    const cuantos = grupo.filter(a => vino(a, iso)).length;
    const total = grupo.filter(a => leToca(a, iso) || vino(a, iso)).length;
    return { cuantos, total, sinLista: !cuantos && iso < hoy() && cargados.has(iso) && grupo.some(a => entrena(a, iso)) };
  }

  function delDia() { return alumnos.filter(a => enSede(a) && (otrosDias || leToca(a, fecha) || vino(a))); }

  function pintarFiltros() {
    const nombres = new Map();
    alumnos.forEach(a => { if (a.sede) nombres.set(String(a.sede).toLowerCase(), a.sede); });
    el('lista-sedes').innerHTML = chip('sede', '', 'Todas', !sede)
      + [...nombres.values()].sort((a, b) => a.localeCompare(b, 'es')).map(n => chip('sede', n, aliasSede(n), sede.toLowerCase() === n.toLowerCase())).join('');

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
    return { base: [...base].sort((a, b) => a._orden.localeCompare(b._orden) || String(a.full_name).localeCompare(String(b.full_name), 'es')), buscando: palabras.length > 0 };
  }

  function casilla(a, iso, huboLista) {
    const elegido = iso === fecha;
    const si = vino(a, iso);
    const falto = !si && iso < hoy() && huboLista && entrena(a, iso) && iso >= a._desde;
    const clase = si ? 'si' : falto ? 'falto' : leToca(a, iso) ? 'vacia' : 'libre';
    const estado = si ? 'vino' : falto ? 'faltó' : 'sin marcar';
    const cargando = !cargados.has(iso);
    return `<button type="button" class="casilla ${clase}" data-alumno="${escapeAdminHtml(a.id)}" data-casilla="${iso}" aria-pressed="${si}" ${cargando ? 'disabled' : ''} ${pendientes.has(`${a.id}|${iso}`) ? 'aria-busy="true"' : ''} aria-label="${escapeAdminHtml(a.full_name || 'Alumno')}, ${nombreDia(iso)}: ${estado}">
      <i>${si ? PALOMA : falto ? CRUZ : ''}</i>${elegido ? '<span>Vino</span>' : ''}</button>`;
  }

  function cabecera(iso) {
    const { cuantos, total, sinLista } = resumenDia(iso);
    const nombre = iso === hoy() ? 'Hoy' : `${CORTOS[diaSemana(iso)]} ${Number(iso.slice(8))}`;
    return `<button type="button" class="${sinLista ? 'falta' : ''}" data-dia="${iso}" aria-pressed="${iso === fecha}" aria-label="Pasar lista de ${nombreDia(iso)}">
      <strong>${nombre}</strong><small>${!cargados.has(iso) ? '…' : sinLista ? 'Sin lista' : `${cuantos} de ${total}`}</small></button>`;
  }

  function pintarResumen() {
    const { base, buscando } = visibles();
    const presentes = base.filter(a => vino(a)).length;
    const faltan = base.length - presentes;
    el('lista-titulo').textContent = fecha === hoy() ? `Hoy, ${nombreDia(fecha)}` : nombreDia(fecha).replace(/^./, l => l.toUpperCase());
    el('lista-cuenta').innerHTML = `<b>${presentes}</b> de ${base.length} vinieron`;
    el('lista-vistas').innerHTML = chip('vista', 'todos', 'Todos', vista === 'todos') + chip('vista', 'faltan', 'Faltan', vista === 'faltan', ` <b>${faltan}</b>`);
    const todos = el('lista-todos');
    todos.hidden = buscando || faltan < 2;
    todos.disabled = pendientes.size > 0;
    todos.textContent = faltan === base.length ? 'Vinieron todos' : `Marcar a los ${faltan} que faltan`;
    el('lista-siguiente').disabled = fin >= hoy();
    el('lista-hoy').hidden = fecha === hoy() && fin === hoy();
    el('lista-fecha').max = hoy();
    el('lista-fecha').value = fecha;
    el('lista-otros').checked = otrosDias;
  }

  function pintarTabla() {
    const { base, buscando } = visibles();
    const filas = vista === 'faltan' ? base.filter(a => !vino(a)) : base;
    if (!filas.length) {
      const vacio = buscando ? ['Nadie con ese nombre', 'Revisa la escritura o busca por DNI.']
        : base.length ? ['¡Lista completa!', 'Todos están marcados.'] : ['Nadie entrena este día', 'Elige otro día o activa «Mostrar a todos los alumnos».'];
      lista.innerHTML = `<div class="ux-empty"><strong>${vacio[0]}</strong><p>${vacio[1]}</p></div>`;
      if (base.length || buscando) return;
    }
    const dias = diasVisibles();
    const listas = new Map(dias.map(iso => [iso, resumenDia(iso).cuantos > 0]));
    const conGrupos = !horario && new Set(filas.map(a => a._hora)).size > 1;
    let grupo = null;
    const cuerpo = filas.map((a, i) => {
      const detalle = [!sede && a.sede && aliasSede(a.sede), !conGrupos && !horario && a._hora].filter(Boolean).join(' · ');
      const titulo = conGrupos && a._hora !== grupo ? `<tr class="registro-grupo"><th colspan="${dias.length + 1}" scope="colgroup">${escapeAdminHtml(grupo = a._hora)}</th></tr>` : '';
      return `${titulo}<tr>
        <th scope="row"><div class="registro-alumno"><span class="registro-num">${i + 1}</span>${window.renderAlumnoAvatarHtml ? window.renderAlumnoAvatarHtml(a) : ''}
          <span><strong>${escapeAdminHtml(a.full_name || 'Sin nombre')}</strong><small>${escapeAdminHtml(detalle)}${window.getAlumnoEstado?.(a)?.key === 'vencido' ? ' <em>Por pagar</em>' : ''}${leToca(a, fecha) ? '' : ' <em>No le toca</em>'}</small></span></div></th>
        ${dias.map(iso => `<td class="${iso === fecha ? 'elegido' : ''}" data-celda="${escapeAdminHtml(a.id)}|${iso}">${casilla(a, iso, listas.get(iso))}</td>`).join('')}</tr>`;
    }).join('');
    const tabla = `<table class="registro"><thead><tr><th scope="col">Alumno</th>${dias.map(iso => `<th scope="col" class="${iso === fecha ? 'elegido' : ''}" data-cabeza="${iso}">${cabecera(iso)}</th>`).join('')}</tr></thead><tbody>${cuerpo}</tbody></table>`;
    if (filas.length) lista.innerHTML = tabla; else lista.insertAdjacentHTML('afterbegin', tabla);
  }

  function pintar() {
    if (!listo) return;
    // Conservar el foco cuando la tabla se vuelve a dibujar.
    const { alumno, casilla: dia, dia: cabeza } = document.activeElement?.dataset || {};
    pintarFiltros();
    pintarResumen();
    pintarTabla();
    if (alumno) lista.querySelector(`[data-alumno="${CSS.escape(alumno)}"][data-casilla="${dia}"]`)?.focus({ preventScroll: true });
    else if (cabeza) lista.querySelector(`[data-dia="${cabeza}"]`)?.focus({ preventScroll: true });
  }

  // Con cada toque solo cambian esas casillas: la tabla no parpadea ni pierde el lugar.
  function pintarCambio(claves) {
    const dia = claves[0].split('|')[1];
    const conLista = resumenDia(dia).cuantos;
    if (vista !== 'todos' || claves.length > 12 || conLista <= claves.length) { pintar(); return; }
    claves.forEach(clave => {
      const celda = lista.querySelector(`[data-celda="${CSS.escape(clave)}"]`);
      const a = alumnos.find(x => `${x.id}|${dia}` === clave);
      if (!celda || !a) return;
      const foco = celda.contains(document.activeElement);
      celda.innerHTML = casilla(a, dia, true);
      if (foco) celda.firstElementChild.focus({ preventScroll: true });
    });
    const cabeza = lista.querySelector(`[data-cabeza="${dia}"]`);
    if (cabeza) cabeza.innerHTML = cabecera(dia);
    pintarFiltros();
    pintarResumen();
  }

  // ── Guardar ───────────────────────────────────────────
  // La casilla cambia al instante y se guarda detrás; si falla, vuelve a como estaba.
  async function marcar(ids, dia) {
    await refrescar(dia); // Otro celular o el escáner pudo marcarlo antes.
    const nuevos = alumnos.filter(a => ids.includes(String(a.id)) && !guardado(a, dia));
    if (nuevos.length) {
      const momento = dia === hoy() ? new Date().toISOString() : mediodia(dia).toISOString();
      const { error } = await window.supabaseClient.from('attendance').insert(nuevos.map(a => ({
        student_id: a.id, created_at: momento, source: 'manual', ...(a.tenant_id ? { tenant_id: a.tenant_id } : {})
      })));
      if (error) throw error;
      await refrescar(dia);
    }
    if (alumnos.some(a => ids.includes(String(a.id)) && !guardado(a, dia))) throw new Error('No quedó guardado');
    nuevos.forEach(a => recienMarcados.add(`${a.id}|${dia}`));
  }

  async function quitar(alumnosIds, dia) {
    await refrescar(dia);
    const ids = alumnosIds.flatMap(id => marcas.get(`${id}|${dia}`) || []);
    if (!ids.length) return;
    const { error } = await window.supabaseClient.from('attendance').delete().in('id', ids);
    if (error) throw error;
    await refrescar(dia);
    if (alumnosIds.some(id => marcas.has(`${id}|${dia}`))) throw new Error('No se quitó');
  }

  // Un guardado a la vez: los toques rápidos se juntan y salen en la siguiente vuelta.
  async function guardarPendientes() {
    if (guardando) return;
    guardando = true;
    while (pendientes.size) {
      const [primera, accion] = pendientes.entries().next().value;
      const dia = primera.split('|')[1];
      const claves = [...pendientes].filter(([clave, tipo]) => tipo === accion && clave.endsWith(`|${dia}`)).map(([clave]) => clave);
      const ids = claves.map(clave => clave.split('|')[0]);
      try {
        await (accion === 'marcar' ? marcar : quitar)(ids, dia);
        if (claves.length > 1 && accion === 'marcar') showToast(`${claves.length} asistencias guardadas`);
      } catch (e) {
        console.error('Asistencia:', e);
        showToast('No se guardó. Inténtalo otra vez.', 'error');
      }
      claves.forEach(clave => pendientes.delete(clave));
      pintarCambio(claves);
    }
    guardando = false;
  }

  function pedir(ids, dia, accion) {
    const claves = ids.map(id => `${id}|${dia}`).filter(clave => !pendientes.has(clave));
    if (!claves.length) return;
    if (!navigator.onLine) { showToast('Sin internet. Conéctate para guardar.', 'error'); return; }
    claves.forEach(clave => pendientes.set(clave, accion));
    pintarCambio(claves);
    guardarPendientes();
  }

  function tocar(id, dia) {
    const a = alumnos.find(x => String(x.id) === id);
    if (!a || pendientes.has(`${id}|${dia}`)) return;
    if (!vino(a, dia)) { pedir([id], dia, 'marcar'); return; }
    // Lo que acabas de marcar se corrige con otro toque; lo anterior pide confirmación.
    if (recienMarcados.delete(`${id}|${dia}`) || confirm(`¿Quitar la asistencia de ${a.full_name}?\n\n${nombreDia(dia)}`)) pedir([id], dia, 'quitar');
  }

  // ── Moverse entre días ────────────────────────────────
  async function verDia(iso, nuevoFin = fin) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso > hoy()) { el('lista-fecha').value = fecha; showToast('Elige hoy o un día que ya pasó.', 'error'); return; }
    fecha = iso;
    vista = 'todos';
    fin = nuevoFin > hoy() ? hoy() : nuevoFin;
    if (!diasVisibles().includes(fecha) || fin < fecha) fin = fecha;
    pintar();
    const desde = sumarDias(fin, -13);
    let falta = false;
    for (let d = desde; d <= fin; d = sumarDias(d, 1)) falta ||= !cargados.has(d);
    if (!falta) return;
    const pedido = fin;
    try {
      const filas = await traerMarcas(desde, pedido);
      if (!pendientes.size) guardarMarcas(filas, desde, pedido);
      else guardarMarcas(filas.filter(f => !cargados.has(fechaLima(f.created_at))), desde, pedido);
      if (fin === pedido) pintar();
    } catch (e) {
      console.error(e);
      if (fin === pedido) lista.innerHTML = '<div class="ux-empty"><strong>No se pudieron cargar esos días</strong><button type="button" class="btn btn-outline" data-lista-reintentar>Reintentar</button></div>';
    }
  }

  function anteriores() {
    const nuevoFin = sumarDias(diasVisibles()[0], -1);
    fin = fecha = nuevoFin; // Para calcular qué días se ven desde ahí.
    const conClase = diasVisibles().filter(iso => alumnos.some(a => entrena(a, iso)));
    const ultimo = conClase.at(-1) || nuevoFin;
    verDia(ultimo, ultimo);
  }

  function siguientes() {
    let iso = fin;
    for (let n = 0; n < cuantosDias() && iso < hoy();) {
      iso = sumarDias(iso, 1);
      if (iso === hoy() || alumnos.some(a => entrena(a, iso))) n++;
    }
    verDia(iso, iso);
  }

  // ── Lista o cámara ────────────────────────────────────
  function modo(camara) {
    const boton = el('asistencia-modo');
    boton.querySelector('span').textContent = camara ? 'Volver a la lista' : 'Escanear QR';
    boton.dataset.asistenciaModo = camara ? 'lista' : 'camara';
    el('asistencia-lista').hidden = camara;
    el('asistencia-camara').hidden = !camara;
    if (camara) setTimeout(() => { if (pagina.classList.contains('active') && !el('asistencia-camara').hidden) initAdminScanner(); }, 200);
    else { stopAdminScanner(); cargar(); }
  }

  pagina.addEventListener('click', event => {
    const b = event.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.casilla) tocar(d.alumno, d.casilla);
    else if (d.dia) verDia(d.dia);
    else if (d.asistenciaModo) modo(d.asistenciaModo === 'camara');
    else if ('listaReintentar' in d) { listo = false; cargar(); }
    else if ('sede' in d) { sede = d.sede; horario = ''; try { localStorage.setItem(SEDE_KEY, sede); } catch {} pintar(); }
    else if ('horario' in d) { horario = d.horario; pintar(); }
    else if (d.vista) { vista = d.vista; pintar(); }
    else if (b.id === 'lista-anterior') anteriores();
    else if (b.id === 'lista-siguiente') siguientes();
    else if (b.id === 'lista-hoy') verDia(hoy(), hoy());
    else if (b.id === 'lista-todos') {
      const ids = visibles().base.filter(a => !vino(a)).map(a => String(a.id));
      const donde = [sede && aliasSede(sede), horario].filter(Boolean).join(', ') || 'todas las sedes y horarios';
      if (ids.length && confirm(`¿Marcar que vinieron ${ids.length} alumnos?\n\n${nombreDia(fecha)} · ${donde}`)) pedir(ids, fecha, 'marcar');
    }
  });
  el('lista-buscar').addEventListener('input', () => { if (listo) { pintarResumen(); pintarTabla(); } });
  el('lista-fecha').addEventListener('change', event => { if (event.target.value) verDia(event.target.value, event.target.value); });
  el('lista-otros').addEventListener('change', event => { otrosDias = event.target.checked; pintar(); });
  [celular, vertical].forEach(ancho => ancho.addEventListener('change', () => { if (listo) verDia(fecha); }));

  // Al volver a la tablet se actualiza sola, y si cambió el día pasa a la lista de hoy.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !pagina.classList.contains('active') || el('asistencia-lista').hidden || pendientes.size) return;
    if (diaAbierto !== hoy()) { fecha = fin = diaAbierto = hoy(); recienMarcados.clear(); }
    cargar();
  });

  window.adminAsistencia = {
    entrar() {
      // Entrar desde el menú siempre empieza en hoy, aunque el panel lleve días abierto.
      if (!directo) { fecha = fin = hoy(); vista = 'todos'; el('lista-buscar').value = ''; }
      directo = false;
      diaAbierto = hoy();
      modo(false);
    },
    guardando: () => pendientes.size > 0,
    // Desde «Asistencia del mes»: abre la lista en ese día, con el alumno ya buscado.
    abrir(iso, nombre = '') {
      directo = true;
      fecha = fin = iso;
      sede = horario = '';
      vista = 'todos';
      el('lista-buscar').value = nombre;
      goTo('scanner');
    }
  };
  if (pagina.classList.contains('active')) window.adminAsistencia.entrar();
})();
