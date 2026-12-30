// admin-horarios.js — Semana de cada sede: se toca un espacio para crear un grupo y un grupo para editarlo.
(() => {
  const el = id => document.getElementById(id);
  const semana = el('horarios-semana');
  if (!semana) return;

  const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const ORDEN = [1, 2, 3, 4, 5, 6, 0];
  const NOTA_SABADO = 'Sábado: 8 a. m. a 12 p. m. · Partidos de práctica con todas las categorías mezcladas.';
  const ALTO = 48; // píxeles por hora
  let grupos = [];
  let sedes = [];
  let alumnos = [];
  let sede = '';
  let turno = 0;

  const esc = v => escapeAdminHtml(v);
  const alias = nombre => window.adminSedes?.getAlias?.(nombre) || nombre;
  const minutos = t => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
  const reloj = min => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
  const numero = min => `${Math.floor(min / 60) % 12 || 12}${min % 60 ? `:${String(min % 60).padStart(2, '0')}` : ''}`;
  const parte = min => min < 720 ? 'a. m.' : 'p. m.';
  const hora = min => `${numero(min)} ${parte(min)}`;
  const rango = (a, b) => parte(a) === parte(b) ? `${numero(a)} a ${hora(b)}` : `${hora(a)} a ${hora(b)}`;

  const deSede = () => grupos.filter(g => g.is_active && g.sede === sede);
  const alumnosDe = g => alumnos.filter(a => a.training_group_id === g.id
    || (!a.training_group_id && a.sede === g.sede && a.grupo === g.code && a.horario === g.day_pattern));
  // Con partidos de práctica, el sábado no va a la hora del grupo.
  const diasPropios = g => (jrHorario.dias(g.day_pattern) || []).filter(d => !(d === 6 && g.saturday_note));

  async function cargar() {
    const pedido = ++turno;
    if (!grupos.length) semana.innerHTML = '<div class="esq">Cargando…</div>';
    const [g, s, a] = await Promise.all([
      window.supabaseClient.from('training_groups').select('*, sedes(nombre)').order('starts_at'),
      window.supabaseClient.from('sedes').select('id, nombre, alias').eq('is_active', true).order('nombre'),
      window.supabaseClient.from('students').select('*').eq('is_active', true),
      window.adminSedes?.load?.()
    ]);
    if (pedido !== turno) return;
    if (g.error || s.error || a.error) {
      console.error('Horarios:', g.error || s.error || a.error);
      semana.innerHTML = '<div class="ux-empty"><strong>No se pudieron cargar los horarios</strong><button type="button" class="btn btn-outline" data-horarios-reintentar>Reintentar</button></div>';
      return;
    }
    grupos = (g.data || []).map(x => ({ ...x, sede: x.sedes?.nombre || '', de: minutos(x.starts_at), a: minutos(x.ends_at) }));
    sedes = s.data || [];
    alumnos = a.data || [];
    if (!sedes.some(x => x.nombre === sede)) sede = sedes[0]?.nombre || '';
    pintar();
  }

  // Los grupos que coinciden en hora se ponen uno al lado del otro.
  function carriles(lista) {
    const orden = [...lista].sort((x, y) => x.de - y.de || x.a - y.a);
    const salida = [];
    let bloque = [], fin = -1;
    const cerrar = () => { const n = Math.max(0, ...bloque.map(b => b.carril + 1)); bloque.forEach(b => salida.push({ ...b, carriles: n })); bloque = []; };
    orden.forEach(g => {
      if (g.de >= fin) { cerrar(); fin = -1; }
      const usados = bloque.filter(b => b.g.a > g.de).map(b => b.carril);
      let carril = 0;
      while (usados.includes(carril)) carril++;
      bloque.push({ g, carril });
      fin = Math.max(fin, g.a);
    });
    cerrar();
    return salida;
  }

  function pintar() {
    el('horarios-sedes').innerHTML = sedes.map(s => `<button type="button" data-horarios-sede="${esc(s.nombre)}" aria-pressed="${s.nombre === sede}">${esc(alias(s.nombre))}</button>`).join('');
    const lista = deSede();
    const dias = ORDEN.filter(d => d || lista.some(g => diasPropios(g).includes(0)));
    const partidos = lista.filter(g => g.saturday_note && jrHorario.dias(g.day_pattern)?.includes(6));
    const desde = Math.floor(Math.min(480, ...lista.map(g => g.de)) / 60);
    const hasta = Math.ceil(Math.max(1140, ...lista.map(g => g.a)) / 60);
    const horas = Array.from({ length: hasta - desde }, (_, i) => desde + i);
    const lugar = (de, a) => `top:${(de / 60 - desde) * ALTO + 2}px;height:${(a - de) / 60 * ALTO - 4}px`;
    const patrones = [...new Set(grupos.filter(g => g.is_active).map(g => g.day_pattern))].sort();

    const columna = d => {
      const huecos = horas.map(h => `<button type="button" class="hs-hueco" style="top:${(h - desde) * ALTO}px" data-dia="${d}" data-hora="${h * 60}" aria-label="Nuevo grupo, ${DIAS[d].toLowerCase()} ${hora(h * 60)}"></button>`).join('');
      const bloques = carriles(lista.filter(g => diasPropios(g).includes(d))).map(({ g, carril, carriles: n }) => {
        const cuantos = alumnosDe(g).length;
        return `<button type="button" class="hs-grupo hs-color-${patrones.indexOf(g.day_pattern) % 3}" style="${lugar(g.de, g.a)};left:${carril / n * 100}%;width:${100 / n}%" data-grupo="${esc(g.id)}" aria-label="Grupo ${esc(g.code)}, ${DIAS[d].toLowerCase()} de ${rango(g.de, g.a)}, ${cuantos} alumnos. Editar">
          <strong>${esc(g.code)}</strong><span>${cuantos}<i> ${cuantos === 1 ? 'alumno' : 'alumnos'}</i></span></button>`;
      }).join('');
      const practica = d === 6 && partidos.length ? `<div class="hs-partidos" style="${lugar(480, 720)}"><strong>Partidos</strong><span>${partidos.map(g => esc(g.code)).join(' · ')}</span></div>` : '';
      return `<div class="hs-dia" style="height:${horas.length * ALTO}px">${huecos}${practica}${bloques}</div>`;
    };
    semana.innerHTML = `<div class="hs" style="--hs-dias:${dias.length};--hs-alto:${ALTO}px">
      <span></span>${dias.map(d => `<h2><b>${DIAS[d].slice(0, 3)}</b><span>${DIAS[d].slice(3)}</span></h2>`).join('')}
      <div class="hs-horas" aria-hidden="true">${horas.map(h => `<span>${numero(h * 60)}<small> ${h < 12 ? 'am' : 'pm'}</small></span>`).join('')}</div>
      ${dias.map(columna).join('')}</div>`;
  }

  // ── Crear o editar ────────────────────────────────────
  function sugerirNombre(nombreSede) {
    const usados = grupos.filter(g => g.sede === nombreSede).map(g => g.code.toUpperCase());
    return [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find(l => !usados.includes(l)) || '';
  }

  function abrir(grupo, dia, inicio) {
    const caja = el('horarios-dialogo');
    const nombreSede = grupo?.sede || sede;
    const conAlumnos = grupo ? alumnosDe(grupo).length : 0;
    const elegidos = grupo ? jrHorario.dias(grupo.day_pattern) || [] : dia === undefined ? [] : [dia];
    const de = grupo?.de ?? inicio ?? 900;
    const a = grupo?.a ?? de + 60;
    const opciones = actual => {
      const lista = new Set([actual]);
      for (let m = 360; m <= 1320; m += 30) lista.add(m);
      return [...lista].sort((x, y) => x - y).map(m => `<option value="${m}" ${m === actual ? 'selected' : ''}>${hora(m)}</option>`).join('');
    };
    const hayPartidos = grupo ? Boolean(grupo.saturday_note) : grupos.some(g => g.is_active && g.sede === nombreSede && g.saturday_note);
    caja.innerHTML = `<form method="dialog" novalidate><h2>${grupo ? `Grupo ${esc(grupo.code)}` : 'Nuevo grupo'}</h2>
      <p class="asis-dia">${esc(alias(nombreSede))}</p>
      <fieldset class="hs-dias"><legend>¿Qué días?</legend>${ORDEN.map(d => `<label><input type="checkbox" name="dia" value="${d}" aria-label="${DIAS[d]}" ${elegidos.includes(d) ? 'checked' : ''}><span>${DIAS[d].slice(0, 3)}</span></label>`).join('')}</fieldset>
      <div class="hs-campos"><label>Empieza<select name="de">${opciones(de)}</select></label><label>Termina<select name="a">${opciones(a)}</select></label>
        <label>Nombre<input name="code" maxlength="6" autocomplete="off" value="${esc(grupo?.code || sugerirNombre(nombreSede))}"></label></div>
      <label class="asis-quitar" data-partidos><input type="checkbox" name="partidos" ${hayPartidos ? 'checked' : ''}> Los sábados son partidos, de 8 a. m. a 12 p. m.</label>
      <p class="hs-frase" role="status"></p>
      ${conAlumnos ? `<p class="asis-alerta">El cambio vale también para ${conAlumnos === 1 ? 'su alumno' : `sus ${conAlumnos} alumnos`}.</p>` : ''}
      <p class="hs-error" role="alert" hidden></p>
      <div class="asis-botones"><button value="no">Cancelar</button><button value="si" class="principal">Guardar</button></div>
      ${grupo ? '<button type="button" class="hs-cerrar">Cerrar este grupo</button>' : ''}</form>`;
    const form = caja.querySelector('form');
    const error = texto => { const p = caja.querySelector('.hs-error'); p.textContent = texto; p.hidden = !texto; };
    const ocupado = si => form.querySelectorAll('button').forEach(b => { b.disabled = si; });

    function leer() {
      const datos = new FormData(form);
      const dias = datos.getAll('dia').map(Number);
      const partidos = dias.includes(6) && dias.length > 1 && datos.has('partidos');
      const inicioMin = Number(datos.get('de')), finMin = Number(datos.get('a'));
      const visibles = partidos ? dias.filter(d => d !== 6) : dias;
      return {
        dias, inicioMin, finMin, code: String(datos.get('code') || '').trim().toUpperCase(),
        label: visibles.length ? `${jrHorario.largo(jrHorario.codigo(visibles))} · ${rango(inicioMin, finMin)}` : '',
        saturday_note: partidos ? grupo?.saturday_note || NOTA_SABADO : null
      };
    }
    function resumir() {
      const d = leer();
      caja.querySelector('[data-partidos]').hidden = !(d.dias.includes(6) && d.dias.length > 1);
      caja.querySelector('.hs-frase').textContent = d.label;
      error('');
    }
    form.addEventListener('change', event => {
      // Al mover el inicio, la clase conserva su duración.
      if (event.target.name === 'de') {
        const dura = Number(form.dataset.dura);
        const nuevo = Math.min(1320, Number(form.elements.de.value) + dura);
        if ([...form.elements.a.options].some(o => Number(o.value) === nuevo)) form.elements.a.value = nuevo;
      }
      const dura = Number(form.elements.a.value) - Number(form.elements.de.value);
      if (dura > 0) form.dataset.dura = dura;
      resumir();
    });
    form.dataset.dura = a - de;

    form.addEventListener('submit', async event => {
      if (event.submitter?.value === 'no') return;
      event.preventDefault();
      const d = leer();
      if (!d.dias.length) return error('Elige al menos un día.');
      if (d.finMin <= d.inicioMin) return error('La hora de término debe ser después del inicio.');
      if (!d.code) return error('Ponle un nombre al grupo.');
      const repetido = grupos.find(g => g.sede === nombreSede && g.code.toUpperCase() === d.code && g.id !== grupo?.id);
      if (repetido?.is_active) return error(`Ya hay un grupo ${d.code} en esta sede.`);
      if (repetido && grupo) return error(`El nombre ${d.code} era de un grupo cerrado. Usa otro.`);
      ocupado(true);
      const { error: fallo } = await window.supabaseClient.rpc('admin_guardar_grupo', { p_grupo: {
        id: grupo?.id || repetido?.id || null, // un grupo cerrado con ese nombre se vuelve a abrir
        sede: nombreSede, code: d.code, day_pattern: jrHorario.codigo(d.dias),
        starts_at: reloj(d.inicioMin), ends_at: reloj(d.finMin), label: d.label, saturday_note: d.saturday_note
      } });
      ocupado(false);
      if (fallo) return error(mensaje(fallo));
      terminar(grupo ? 'Horario actualizado' : `Grupo ${d.code} creado`);
    });

    caja.querySelector('.hs-cerrar')?.addEventListener('click', async event => {
      if (conAlumnos) return error(`Primero pasa a ${conAlumnos === 1 ? 'su alumno' : `sus ${conAlumnos} alumnos`} a otro grupo, desde «Alumnos».`);
      const boton = event.currentTarget;
      if (!boton.dataset.seguro) { boton.dataset.seguro = '1'; boton.textContent = 'Toca otra vez para cerrarlo'; return; }
      ocupado(true);
      const { error: fallo } = await window.supabaseClient.rpc('admin_cerrar_grupo', { p_id: grupo.id });
      ocupado(false);
      if (fallo) return error(mensaje(fallo));
      terminar(`Grupo ${grupo.code} cerrado`);
    });

    function terminar(texto) {
      caja.close();
      showToast(texto);
      cargar();
      window.inscripcionCatalogo?.load?.().catch(() => {}); // El formulario de inscripción ya lo ofrece.
    }
    resumir();
    caja.showModal();
  }

  function mensaje(fallo) {
    console.error('Horarios:', fallo);
    if (['PGRST202', '42883'].includes(fallo.code)) return 'Falta activar esta función en Supabase.';
    if (['22023', '23505'].includes(fallo.code)) return fallo.code === '23505' ? 'Ya existe un grupo con ese nombre.' : fallo.message;
    return 'No se guardó. Revisa tu internet e inténtalo otra vez.';
  }

  el('page-horarios').addEventListener('click', event => {
    const b = event.target.closest('button');
    if (!b) return;
    if (b.dataset.horariosSede) { sede = b.dataset.horariosSede; pintar(); }
    else if (b.dataset.grupo) abrir(grupos.find(g => String(g.id) === b.dataset.grupo));
    else if (b.dataset.hora) abrir(null, Number(b.dataset.dia), Number(b.dataset.hora));
    else if (b.id === 'horarios-nuevo' && sede) abrir(null);
    else if ('horariosReintentar' in b.dataset) cargar();
  });

  window.loadHorarios = cargar;
  if (el('page-horarios').classList.contains('active')) cargar();
})();
