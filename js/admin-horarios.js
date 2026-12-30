// admin-horarios.js — El horario como en la hoja: horas en filas, días en columnas y años de nacimiento en cada cuadro.
(() => {
  const el = id => document.getElementById(id);
  const semana = el('horarios-semana');
  if (!semana) return;

  const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const ORDEN = [1, 2, 3, 4, 5, 6, 0];
  const NOTA_SABADO = 'Sábado: partidos de práctica por año de nacimiento.';
  let grupos = [];
  let sedes = [];
  let alumnos = [];
  let categorias = []; // { group_id, dia, anio, tipo, opcional }
  let sinTabla = false;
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
  // Días, etiqueta y nota de un grupo, escritos siempre igual. El sábado con otros días son partidos.
  function textos(dias, de, a, grupo) {
    const partidos = dias.includes(6) && dias.length > 1;
    const visibles = partidos ? dias.filter(d => d !== 6) : dias;
    return {
      day_pattern: jrHorario.codigo(dias),
      label: visibles.length ? `${jrHorario.largo(jrHorario.codigo(visibles))} · ${rango(de, a)}` : '',
      saturday_note: partidos ? grupo?.saturday_note || NOTA_SABADO : null
    };
  }

  async function cargar() {
    const pedido = ++turno;
    if (!grupos.length) semana.innerHTML = '<div class="esq">Cargando…</div>';
    const [g, s, a, c] = await Promise.all([
      window.supabaseClient.from('training_groups').select('*, sedes(nombre)').order('starts_at'),
      window.supabaseClient.from('sedes').select('id, nombre, alias').eq('is_active', true).order('nombre'),
      window.supabaseClient.from('students').select('*').eq('is_active', true),
      window.supabaseClient.from('grupo_categorias').select('*').limit(1000),
      window.adminSedes?.load?.()
    ]);
    if (pedido !== turno) return;
    sinTabla = ['42P01', 'PGRST205'].includes(c.error?.code);
    const fallo = g.error || s.error || a.error || (sinTabla ? null : c.error);
    if (fallo) {
      console.error('Horarios:', fallo);
      semana.innerHTML = '<div class="ux-empty"><strong>No se pudieron cargar los horarios</strong><button type="button" class="btn btn-outline" data-horarios-reintentar>Reintentar</button></div>';
      return;
    }
    grupos = (g.data || []).map(x => ({ ...x, sede: x.sedes?.nombre || '', de: minutos(x.starts_at), a: minutos(x.ends_at) }));
    sedes = s.data || [];
    alumnos = a.data || [];
    categorias = c.data || [];
    if (!sedes.some(x => x.nombre === sede)) sede = sedes[0]?.nombre || '';
    pintar();
  }

  // ── La hoja: una tabla por cada juego de días, horas en filas y días en columnas ──
  const MESA = [1, 2, 3, 4, 5, 6, 0];
  const deCelda = (g, dia) => categorias.filter(c => c.group_id === g.id && c.dia === dia).sort((a, b) => a.anio - b.anio);
  const diasDe = g => jrHorario.dias(g.day_pattern) || [];
  const TIPOS = { formativo: ['F', 'Formativo'], competencia: ['C', 'Competencia'], partido: ['', 'Partidos'] };
  const hoyAnio = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric' }).format(new Date()));

  function hojas() {
    const mapa = new Map();
    deSede().forEach(g => {
      const base = diasDe(g).filter(d => d !== 6);
      const clave = (base.length ? base : [6]).join();
      if (!mapa.has(clave)) mapa.set(clave, { base, grupos: [] });
      mapa.get(clave).grupos.push(g);
    });
    return [...mapa.values()].sort((a, b) => MESA.indexOf(a.base[0] ?? 6) - MESA.indexOf(b.base[0] ?? 6) || a.base.length - b.base.length)
      .map(h => ({ dias: [...h.base.filter(d => d), 6, ...h.base.filter(d => !d)], grupos: h.grupos.sort((a, b) => a.de - b.de || a.code.localeCompare(b.code)) }));
  }

  function cuadro(g, dia) {
    const abre = `type="button" data-cuadro="${esc(g.id)}" data-dia="${dia}"`;
    const donde = `${DIAS[dia]}, ${rango(g.de, g.a)}, grupo ${esc(g.code)}`;
    if (!diasDe(g).includes(dia)) return `<button ${abre} class="hoja-nada" aria-label="${donde}: no hay clase. Cambiar">✕</button>`;
    const filas = deCelda(g, dia);
    if (!filas.length) return `<button ${abre} class="hoja-vacia" aria-label="${donde}: elegir años">+ Años</button>`;
    const bloques = ['competencia', 'formativo', 'partido'].map(tipo => {
      const suyos = filas.filter(c => c.tipo === tipo);
      return suyos.length ? `<span class="hoja-${tipo}">${TIPOS[tipo][0] ? `<b aria-hidden="true">${TIPOS[tipo][0]}</b>` : ''}${suyos.map(c => `<i class="${c.opcional ? 'opcional' : ''}">${c.anio}</i>`).join(' ')}</span>` : '';
    }).join('');
    const leido = filas.map(c => `${c.anio}${c.tipo === 'competencia' ? ' competencia' : ''}${c.opcional ? ' opcional' : ''}`).join(', ');
    return `<button ${abre} aria-label="${donde}: ${leido}. Cambiar">${bloques}</button>`;
  }

  function pintar() {
    el('horarios-sedes').innerHTML = sedes.map(s => `<button type="button" data-horarios-sede="${esc(s.nombre)}" aria-pressed="${s.nombre === sede}">${esc(alias(s.nombre))}</button>`).join('');
    const todas = hojas();
    if (!todas.length) { semana.innerHTML = '<div class="ux-empty"><strong>Esta sede todavía no tiene grupos</strong></div>'; return; }
    semana.innerHTML = `${sinTabla ? '<p class="asis-alerta">Para guardar los años falta pegar la consulta en Supabase.</p>' : ''}
      <p class="hoja-leyenda"><span class="hoja-competencia"><b>C</b> Competencia</span><span class="hoja-formativo"><b>F</b> Formativo</span><span class="hoja-partido">Sábado, partidos</span><span><i class="opcional">2018</i> Opcional</span></p>
      ${todas.map(h => {
        const nombres = h.dias.filter(d => h.grupos.some(g => diasDe(g).includes(d))).map(d => DIAS[d]);
        return `<section class="hoja" style="--hoja-dias:${h.dias.length}" aria-label="${nombres.join(', ')}">
          <h2>${nombres.join(' · ')}</h2>
          <div class="hoja-fila hoja-cabeza"><span>Hora</span>${h.dias.map(d => `<span>${DIAS[d]}</span>`).join('')}</div>
          ${[['Mañana', h.grupos.filter(g => g.de < 720)], ['Tarde', h.grupos.filter(g => g.de >= 720)]].filter(([, l]) => l.length).map(([titulo, lista]) => `<h3>${titulo}</h3>${lista.map(g => {
            const n = alumnosDe(g).length;
            return `<div class="hoja-fila"><button type="button" class="hoja-hora" data-grupo="${esc(g.id)}" aria-label="Grupo ${esc(g.code)}, ${rango(g.de, g.a)}, ${n} alumnos. Cambiar hora o días">
              <strong>${numero(g.de)} a ${numero(g.a)}</strong><span>Grupo ${esc(g.code)}</span><span>${n} ${n === 1 ? 'alumno' : 'alumnos'}</span></button>${h.dias.map(d => cuadro(g, d)).join('')}</div>`;
          }).join('')}`).join('')}</section>`;
      }).join('')}`;
  }

  // ── Cambiar un cuadro: se elige el lápiz y se tocan los años ──
  function abrirCuadro(g, dia) {
    const caja = el('horarios-dialogo');
    const sabado = dia === 6;
    const elegidos = new Map(deCelda(g, dia).map(c => [c.anio, { tipo: c.tipo, opcional: c.opcional }]));
    const firma = d => deCelda(g, d).map(c => `${c.anio}${c.opcional}${d === 6 || sabado ? '' : c.tipo}`).join();
    const anios = new Set([...elegidos.keys()]);
    for (let y = hoyAnio - 16; y <= hoyAnio - 3; y++) anios.add(y);
    const otros = sabado ? [] : hojas().find(h => h.grupos.includes(g)).dias.filter(d => d !== dia && diasDe(g).includes(d));
    const normal = sabado ? 'partido' : 'formativo';
    let lapiz = normal;
    const habia = diasDe(g).includes(dia);
    const cuantos = alumnosDe(g).length;
    caja.innerHTML = `<form method="dialog" novalidate><h2>${DIAS[dia]}, ${rango(g.de, g.a)}</h2>
      <p class="asis-dia">Grupo ${esc(g.code)} · ${esc(alias(g.sede))}</p>
      <div data-con-clase>
        <fieldset><legend>1. ¿Qué marcas?</legend>${(sabado ? ['partido'] : ['formativo', 'competencia']).concat('opcional').map(t => `<label><input type="radio" name="lapiz" value="${t}" ${t === lapiz ? 'checked' : ''}><span class="lapiz-${t}">${t === 'partido' ? 'Viene' : t === 'opcional' ? 'Opcional' : TIPOS[t][1]}</span></label>`).join('')}</fieldset>
        <fieldset class="hoja-anios"><legend>2. Toca los años de nacimiento</legend>${[...anios].sort((a, b) => a - b).map(y => `<button type="button" data-anio="${y}"></button>`).join('')}</fieldset>
        ${otros.length ? `<fieldset><legend>Igual también el</legend>${otros.map(d => `<label><input type="checkbox" name="tambien" value="${d}" ${firma(d) === firma(dia) || !deCelda(g, d).length || (d === 6 && deCelda(g, 6).map(c => c.anio).join() === [...elegidos.keys()].join()) ? 'checked' : ''}><span>${DIAS[d]}</span></label>`).join('')}</fieldset>` : ''}
      </div>
      <label class="asis-quitar"><input type="checkbox" name="nohay" ${habia ? '' : 'checked'}> No hay clase el ${DIAS[dia].toLowerCase()} a esta hora</label>
      <p class="asis-alerta" data-aviso hidden>${cuantos === 1 ? 'Su alumno deja' : `Sus ${cuantos} alumnos dejan`} de tener clase ese día.</p>
      <p class="hs-error" role="alert" hidden></p>
      <div class="asis-botones"><button value="no">Cancelar</button><button value="si" class="principal">Guardar</button></div></form>`;
    const form = caja.querySelector('form');
    const error = texto => { const p = caja.querySelector('.hs-error'); p.textContent = texto; p.hidden = !texto; };
    function repintar() {
      const nohay = form.elements.nohay.checked;
      caja.querySelector('[data-con-clase]').hidden = nohay;
      caja.querySelector('[data-aviso]').hidden = !(nohay && habia && cuantos);
      caja.querySelectorAll('[data-anio]').forEach(b => {
        const v = elegidos.get(Number(b.dataset.anio));
        b.className = v ? `hoja-${v.tipo}` : '';
        b.setAttribute('aria-pressed', Boolean(v));
        b.setAttribute('aria-label', `${b.dataset.anio}${v ? `, ${TIPOS[v.tipo][1].toLowerCase()}${v.opcional ? ', opcional' : ''}` : ''}`);
        b.innerHTML = `<i class="${v?.opcional ? 'opcional' : ''}">${b.dataset.anio}</i>`;
      });
      error('');
    }
    form.addEventListener('click', event => {
      const b = event.target.closest('[data-anio]');
      if (!b) return;
      const y = Number(b.dataset.anio), v = elegidos.get(y);
      if (lapiz === 'opcional') elegidos.set(y, { tipo: v?.tipo || normal, opcional: !v?.opcional });
      else if (v?.tipo === lapiz) elegidos.delete(y);
      else elegidos.set(y, { tipo: lapiz, opcional: v?.opcional || false });
      repintar();
    });
    form.addEventListener('change', event => { if (event.target.name === 'lapiz') lapiz = event.target.value; else repintar(); });
    form.addEventListener('submit', async event => {
      if (event.submitter?.value === 'no') return;
      event.preventDefault();
      const nohay = form.elements.nohay.checked;
      if (nohay && !habia) return caja.close();
      if (!nohay && !elegidos.size) return error('Toca al menos un año, o marca que no hay clase.');
      const tambien = nohay ? [] : [...form.querySelectorAll('[name=tambien]:checked')].map(i => Number(i.value));
      const quedan = nohay ? diasDe(g).filter(d => d !== dia) : [...new Set([...diasDe(g), dia])];
      if (!quedan.length) return error('Es su único día. Para quitarlo, toca la hora y cierra el grupo.');
      const botones = form.querySelectorAll('button');
      botones.forEach(b => { b.disabled = true; });
      const { error: fallo } = await window.supabaseClient.rpc('admin_guardar_categorias', { p_datos: {
        grupo_id: g.id, dias: [dia, ...tambien],
        anios: nohay ? [] : [...elegidos].map(([anio, v]) => ({ anio, tipo: v.tipo, opcional: v.opcional })),
        grupo: nohay === habia ? { id: g.id, sede: g.sede, code: g.code, starts_at: reloj(g.de), ends_at: reloj(g.a), ...textos(quedan, g.de, g.a, g) } : null
      } });
      botones.forEach(b => { b.disabled = false; });
      if (fallo) return error(mensaje(fallo));
      caja.close();
      showToast('Horario guardado');
      cargar();
      if (nohay === habia) window.inscripcionCatalogo?.load?.().catch(() => {});
    });
    repintar();
    caja.showModal();
  }

  // ── Crear o editar ────────────────────────────────────
  function sugerirNombre(nombreSede) {
    const usados = grupos.filter(g => g.sede === nombreSede).map(g => g.code.toUpperCase());
    return [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find(l => !usados.includes(l)) || '';
  }

  function abrir(grupo) {
    const caja = el('horarios-dialogo');
    const nombreSede = grupo?.sede || sede;
    const conAlumnos = grupo ? alumnosDe(grupo).length : 0;
    const elegidos = grupo ? diasDe(grupo) : [];
    const de = grupo?.de ?? 900;
    const a = grupo?.a ?? de + 60;
    const opciones = actual => {
      const lista = new Set([actual]);
      for (let m = 360; m <= 1320; m += 30) lista.add(m);
      return [...lista].sort((x, y) => x - y).map(m => `<option value="${m}" ${m === actual ? 'selected' : ''}>${hora(m)}</option>`).join('');
    };
    caja.innerHTML = `<form method="dialog" novalidate><h2>${grupo ? `Grupo ${esc(grupo.code)}` : 'Nuevo grupo'}</h2>
      <p class="asis-dia">${esc(alias(nombreSede))}</p>
      <fieldset class="hs-dias"><legend>¿Qué días?</legend>${ORDEN.map(d => `<label><input type="checkbox" name="dia" value="${d}" aria-label="${DIAS[d]}" ${elegidos.includes(d) ? 'checked' : ''}><span>${DIAS[d].slice(0, 3)}</span></label>`).join('')}</fieldset>
      <div class="hs-campos"><label>Empieza<select name="de">${opciones(de)}</select></label><label>Termina<select name="a">${opciones(a)}</select></label>
        <label>Nombre<input name="code" maxlength="6" autocomplete="off" value="${esc(grupo?.code || sugerirNombre(nombreSede))}"></label></div>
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
      const inicioMin = Number(datos.get('de')), finMin = Number(datos.get('a'));
      return { dias, inicioMin, finMin, code: String(datos.get('code') || '').trim().toUpperCase(), ...textos(dias, inicioMin, finMin, grupo) };
    }
    function resumir() {
      const d = leer();
      caja.querySelector('.hs-frase').textContent = d.saturday_note ? `${d.label} · Sábados, partidos` : d.label;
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
        sede: nombreSede, code: d.code, day_pattern: d.day_pattern,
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
    else if (b.dataset.cuadro) abrirCuadro(grupos.find(g => String(g.id) === b.dataset.cuadro), Number(b.dataset.dia));
    else if (b.id === 'horarios-nuevo' && sede) abrir(null);
    else if ('horariosReintentar' in b.dataset) cargar();
  });

  window.loadHorarios = cargar;
  if (el('page-horarios').classList.contains('active')) cargar();
})();
