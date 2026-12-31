// admin-horarios.js — El horario por grupos: un grupo por fila, los días en columnas y los años de nacimiento en cada cuadro.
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

  // Hora completa para la tabla: «8:00 – 9:00» y aparte «a. m.»
  const exacta = min => `${Math.floor(min / 60) % 12 || 12}:${String(min % 60).padStart(2, '0')}`;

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

  // ── El horario: un grupo por fila y los días en columnas; los días iguales van juntos ──
  const MESA = [1, 2, 3, 4, 5, 6, 0];
  const deCelda = (g, dia) => categorias.filter(c => c.group_id === g.id && c.dia === dia).sort((a, b) => a.anio - b.anio);
  const diasDe = g => jrHorario.dias(g.day_pattern) || [];
  const icono = (nombre, clase = '') => `<svg class="admin-icon ${clase}" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="../img/admin-icons.svg?v=20261214a#${nombre}"></use></svg>`;
  const NOMBRES = { competencia: 'Competencia', formativo: 'Formativo', partido: 'Partidos', opcional: 'Opcional' };
  const claseDe = c => c.opcional ? 'opcional' : c.tipo;
  const juntar = lista => lista.length < 2 ? lista.join('') : `${lista.slice(0, -1).join(', ')} y ${lista[lista.length - 1]}`;
  const nombres = dias => juntar(dias.map((d, i) => i ? DIAS[d].toLowerCase() : DIAS[d]));
  const hoyAnio = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric' }).format(new Date()));

  function hojas() {
    const mapa = new Map();
    deSede().forEach(g => {
      const base = diasDe(g).filter(d => d !== 6);
      const clave = base.join();
      if (!mapa.has(clave)) mapa.set(clave, { base, grupos: [] });
      mapa.get(clave).grupos.push(g);
    });
    return [...mapa.values()].sort((a, b) => MESA.indexOf(a.base[0] ?? 6) - MESA.indexOf(b.base[0] ?? 6) || a.base.length - b.base.length)
      .map(h => ({
        dias: MESA.filter(d => h.base.includes(d) || (d === 6 && h.grupos.some(g => diasDe(g).includes(6)))),
        grupos: h.grupos.sort((a, b) => a.de - b.de || a.code.localeCompare(b.code))
      }));
  }

  function cuadro(g, dia) {
    const abre = `type="button" data-cuadro="${esc(g.id)}" data-dia="${dia}"`;
    const donde = `Grupo ${esc(g.code)}, ${DIAS[dia].toLowerCase()}`;
    if (!diasDe(g).includes(dia)) return `<button ${abre} class="hoja-nada" title="Sin clase" aria-label="${donde}: sin clase. Editar">${icono('ban')}</button>`;
    const filas = deCelda(g, dia);
    if (!filas.length) return `<button ${abre} class="hoja-vacia" title="Agregar años" aria-label="${donde}: agregar años">${icono('plus')}</button>`;
    const partes = Object.keys(NOMBRES).map(clase => [clase, filas.filter(c => claseDe(c) === clase).map(c => c.anio)]).filter(([, anios]) => anios.length);
    return `<button ${abre} class="hoja-anos" aria-label="${donde}. ${partes.map(([clase, anios]) => `${NOMBRES[clase]}: ${anios.join(', ')}`).join('. ')}. Editar">${partes.map(([clase, anios]) => anios.map(y => `<b class="hoja-${clase}">${y}</b>`).join('')).join('')}</button>`;
  }

  function pintar() {
    el('horarios-sedes').innerHTML = sedes.map(s => `<button type="button" data-horarios-sede="${esc(s.nombre)}" aria-pressed="${s.nombre === sede}">${esc(alias(s.nombre))}</button>`).join('');
    const todas = hojas();
    if (!todas.length) { semana.innerHTML = '<div class="ux-empty"><strong>Esta sede todavía no tiene grupos</strong></div>'; return; }
    semana.innerHTML = `${sinTabla ? '<p class="asis-alerta">Para guardar los años falta pegar la consulta en Supabase.</p>' : ''}${todas.map(h => `<section class="hoja ${h.dias.length > 3 ? 'hoja-ancha' : ''}" style="--hoja-dias:${h.dias.length}" aria-label="${nombres(h.dias)}">
        <div class="hoja-tabla"><div class="hoja-fila hoja-cabeza"><span>Grupo</span>${h.dias.map(d => `<span>${DIAS[d]}</span>`).join('')}</div>
        ${[['Mañana', h.grupos.filter(g => g.de < 720)], ['Tarde', h.grupos.filter(g => g.de >= 720)]].filter(([, l]) => l.length).map(([titulo, lista]) => `<h3>${titulo}</h3>${lista.map(g => {
          const n = alumnosDe(g).length;
          return `<div class="hoja-fila"><button type="button" class="hoja-grupo" data-grupo="${esc(g.id)}" aria-label="Grupo ${esc(g.code)}, ${rango(g.de, g.a)}, ${n} alumnos. Cambiar hora o días">
            <strong>${esc(g.code)}</strong><span title="Alumnos">${icono('users')}${n}</span><b>${exacta(g.de)}&thinsp;–&thinsp;${exacta(g.a)} <small>${parte(g.a)}</small></b></button>${h.dias.map(d => cuadro(g, d)).join('')}</div>`;
        }).join('')}`).join('')}</div></section>`).join('')}
      <div class="hoja-leyenda">${Object.keys(NOMBRES).map(c => `<span><b class="hoja-${c}"></b>${NOMBRES[c]}</span>`).join('')}<span>${icono('ban')}Sin clase</span></div>`;
  }

  // ── Cambiar un cuadro: se elige la categoría y se tocan los años ──
  function abrirCuadro(g, dia) {
    const caja = el('horarios-dialogo');
    const sabado = dia === 6;
    const habia = diasDe(g).includes(dia);
    const elegidos = new Map(deCelda(g, dia).map(c => [c.anio, { tipo: c.tipo, opcional: c.opcional }]));
    const normal = sabado ? 'partido' : 'formativo';
    const modos = sabado ? ['partido', 'opcional'] : ['formativo', 'competencia', 'opcional'];
    let modo = normal;
    const anios = new Set(elegidos.keys());
    for (let y = hoyAnio - 16; y <= hoyAnio - 3; y++) anios.add(y);
    const opciones = sabado ? [] : MESA.filter(d => diasDe(g).includes(d));
    const cuantos = alumnosDe(g).length;
    caja.innerHTML = `<form method="dialog" novalidate><h2>Grupo ${esc(g.code)}</h2>
      <p class="asis-dia">${sabado ? 'Sábado, partidos' : `${exacta(g.de)} – ${exacta(g.a)} ${parte(g.a)}`} · ${esc(alias(g.sede))}</p>
      ${opciones.length > 1 ? `<fieldset><legend>Días</legend>${opciones.map(d => `<label><input type="checkbox" name="dia" value="${d}" ${d === dia ? 'checked' : ''}><span>${DIAS[d]}</span></label>`).join('')}</fieldset>` : ''}
      <div data-con-clase>
        <fieldset><legend>Categoría</legend>${modos.map(t => `<label><input type="radio" name="modo" value="${t}" ${t === modo ? 'checked' : ''}><span class="modo-${t}">${NOMBRES[t]}</span></label>`).join('')}</fieldset>
        <fieldset class="hoja-anios"><legend>Año de nacimiento</legend>${[...anios].sort((a, b) => a - b).map(y => `<button type="button" data-anio="${y}">${y}</button>`).join('')}</fieldset>
      </div>
      <label class="asis-quitar"><input type="checkbox" name="nohay" ${habia ? '' : 'checked'}> <span data-nohay></span></label>
      <p class="asis-alerta" data-aviso hidden>${cuantos === 1 ? 'Su alumno deja' : `Sus ${cuantos} alumnos dejan`} de tener clase esos días.</p>
      <p class="hs-error" role="alert" hidden></p>
      <div class="asis-botones"><button value="no">Cancelar</button><button value="si" class="principal">Guardar</button></div></form>`;
    const form = caja.querySelector('form');
    const error = texto => { const p = caja.querySelector('.hs-error'); p.textContent = texto; p.hidden = !texto; };
    const marcados = () => opciones.length > 1 ? [...form.querySelectorAll('[name=dia]:checked')].map(i => Number(i.value)) : [dia];
    function repintar() {
      const nohay = form.elements.nohay.checked;
      const cuales = marcados();
      caja.querySelector('[data-con-clase]').hidden = nohay;
      caja.querySelector('[data-aviso]').hidden = !(nohay && habia && cuantos);
      caja.querySelector('[data-nohay]').textContent = `Sin clase${cuales.length ? ` el ${nombres(cuales).toLowerCase()}` : ''}`;
      caja.querySelectorAll('[data-anio]').forEach(b => {
        const v = elegidos.get(Number(b.dataset.anio));
        b.className = v ? `hoja-${claseDe(v)}` : '';
        b.setAttribute('aria-pressed', Boolean(v));
        b.setAttribute('aria-label', `${b.dataset.anio}${v ? `, ${NOMBRES[claseDe(v)]}` : ''}`);
      });
      error('');
    }
    form.addEventListener('click', event => {
      const b = event.target.closest('[data-anio]');
      if (!b) return;
      const y = Number(b.dataset.anio), v = elegidos.get(y);
      if (v && claseDe(v) === modo) elegidos.delete(y);
      else elegidos.set(y, modo === 'opcional' ? { tipo: v?.tipo || normal, opcional: true } : { tipo: modo, opcional: false });
      repintar();
    });
    form.addEventListener('change', event => { if (event.target.name === 'modo') modo = event.target.value; else repintar(); });
    form.addEventListener('submit', async event => {
      if (event.submitter?.value === 'no') return;
      event.preventDefault();
      const nohay = form.elements.nohay.checked;
      const cuales = marcados();
      if (nohay && !habia) return caja.close();
      if (!cuales.length) return error('Elige al menos un día.');
      if (!nohay && !elegidos.size) return error('Elige al menos un año o marca «Sin clase».');
      const quedan = nohay ? diasDe(g).filter(d => !cuales.includes(d)) : [...new Set([...diasDe(g), ...cuales])];
      if (!quedan.length) return error(`El grupo se queda sin días. Para quitarlo, toca ${g.code} y luego «Cerrar este grupo».`);
      const botones = form.querySelectorAll('button');
      botones.forEach(b => { b.disabled = true; });
      const { error: fallo } = await window.supabaseClient.rpc('admin_guardar_categorias', { p_datos: {
        grupo_id: g.id, dias: cuales,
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

  // ── Compartir: el horario como imagen para redes o para una hoja A4 ──
  function abrirCompartir() {
    const caja = el('horarios-dialogo');
    const conAnios = g => categorias.some(c => c.group_id === g.id);
    const faltan = deSede().filter(g => !conAnios(g)).map(g => g.code);
    const tablas = hojas().map(h => {
      const lista = h.grupos.filter(conAnios);
      const dias = h.dias.filter(d => lista.some(g => diasDe(g).includes(d)));
      return { titulo: nombres(dias), dias: dias.map(d => DIAS[d]), filas: lista.map(g => ({
        turno: g.de < 720 ? 'Mañana' : 'Tarde', code: g.code, hora: `${exacta(g.de)} – ${exacta(g.a)}`, parte: parte(g.a),
        celdas: dias.map(d => diasDe(g).includes(d) ? deCelda(g, d).map(c => ({ anio: c.anio, clase: claseDe(c) })) : null)
      })) };
    }).filter(t => t.filas.length);
    if (!tablas.length) return showToast('Primero agrega los años de nacimiento de esta sede', 'error');
    const partes = tablas.length > 1 ? [{ titulo: 'Todos los horarios', boton: 'Toda la sede', tablas }] : [];
    tablas.forEach(t => partes.push({ titulo: t.titulo, boton: t.titulo, tablas: [t] }));

    caja.innerHTML = `<form method="dialog" class="hoja-compartir" novalidate><h2>Compartir horario</h2>
      <p class="asis-dia">${esc(alias(sede))}</p>
      <fieldset><legend>Días</legend>${partes.map((p, i) => `<label><input type="radio" name="parte" value="${i}" ${i ? '' : 'checked'}><span>${p.boton}</span></label>`).join('')}</fieldset>
      <fieldset><legend>Formato</legend><label><input type="radio" name="formato" value="redes" checked><span>Redes sociales</span></label><label><input type="radio" name="formato" value="a4"><span>Hoja A4</span></label></fieldset>
      ${faltan.length ? `<p class="asis-alerta">No ${faltan.length === 1 ? 'aparece el grupo' : 'aparecen los grupos'} ${esc(juntar(faltan))}: falta agregar sus años.</p>` : ''}
      <div class="hoja-previa" aria-busy="true"><img alt="" hidden></div>
      <p class="hs-error" role="alert" hidden></p>
      <div class="asis-botones hoja-acciones"><button type="button" class="principal" data-hacer="compartir" hidden>Compartir</button><button type="button" data-hacer="imprimir" hidden>Imprimir</button><button type="button" data-hacer="descargar">Descargar</button><button value="no">Cerrar</button></div></form>`;
    const form = caja.querySelector('form'), previa = caja.querySelector('.hoja-previa'), img = previa.querySelector('img');
    const boton = que => caja.querySelector(`[data-hacer="${que}"]`);
    const error = texto => { const p = caja.querySelector('.hs-error'); p.textContent = texto; p.hidden = !texto; };
    let pedido = 0, url = '', archivo = null;

    async function preparar() {
      const mio = ++pedido, elegida = partes[form.elements.parte.value], formato = form.elements.formato.value;
      archivo = null;
      error('');
      previa.setAttribute('aria-busy', 'true');
      previa.dataset.formato = formato;
      caja.querySelectorAll('[data-hacer]').forEach(b => { b.disabled = true; });
      try {
        const blob = await jrHorarioImagen({ sede: alias(sede), titulo: elegida.titulo, tablas: elegida.tablas }, formato);
        if (mio !== pedido) return;
        const nombre = `horario ${alias(sede)} ${elegida.boton} ${formato}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
        archivo = new File([blob], `${nombre}.png`, { type: 'image/png' });
        if (url) URL.revokeObjectURL(url);
        url = img.src = URL.createObjectURL(blob);
        img.alt = `Horario de ${alias(sede)}: ${elegida.titulo}`;
        img.hidden = false;
        let puede = false;
        try { puede = Boolean(navigator.canShare?.({ files: [archivo] })); } catch { /* sin menú de compartir */ }
        boton('compartir').hidden = !puede;
        boton('imprimir').hidden = formato !== 'a4';
        boton('imprimir').classList.toggle('principal', formato === 'a4');
        boton('compartir').classList.toggle('principal', formato !== 'a4');
        boton('descargar').classList.toggle('principal', formato !== 'a4' && !puede);
        previa.setAttribute('aria-busy', 'false');
        caja.querySelectorAll('[data-hacer]').forEach(b => { b.disabled = false; });
      } catch (fallo) {
        if (mio !== pedido) return;
        console.error('Imagen del horario:', fallo);
        previa.setAttribute('aria-busy', 'false');
        error('No se pudo crear la imagen. Elige otra vez el formato.');
      }
    }
    form.addEventListener('change', preparar);
    form.addEventListener('click', async event => {
      const que = event.target.closest('[data-hacer]')?.dataset.hacer;
      if (!que || !archivo) return;
      if (que === 'compartir') {
        try { await navigator.share({ files: [archivo] }); }
        catch (fallo) { if (fallo?.name !== 'AbortError') error('No se pudo compartir. Usa «Descargar».'); }
      } else if (que === 'descargar') {
        const a = document.createElement('a');
        a.href = url;
        a.download = archivo.name;
        document.body.append(a);
        a.click();
        a.remove();
        showToast('Imagen descargada');
      } else {
        document.querySelector('.hoja-impresa')?.remove();
        const hoja = document.createElement('div');
        hoja.className = 'hoja-impresa';
        // La hoja vive mientras la ventana está abierta: en Android la impresión sigue después de print().
        hoja.innerHTML = '<style>@page { size: A4 portrait; margin: 0; }</style><img alt="">';
        document.body.append(hoja);
        const copia = hoja.querySelector('img');
        copia.src = url;
        try { await copia.decode(); window.print(); } catch { error('No se pudo abrir la impresión. Usa «Descargar».'); }
      }
    });
    caja.addEventListener('close', () => {
      pedido++;
      document.querySelector('.hoja-impresa')?.remove();
      if (url) URL.revokeObjectURL(url);
    }, { once: true });
    preparar();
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
      <fieldset class="hs-dias"><legend>Días</legend>${ORDEN.map(d => `<label><input type="checkbox" name="dia" value="${d}" aria-label="${DIAS[d]}" ${elegidos.includes(d) ? 'checked' : ''}><span>${DIAS[d].slice(0, 3)}</span></label>`).join('')}</fieldset>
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
    else if (b.id === 'horarios-compartir' && grupos.length) abrirCompartir();
    else if ('horariosReintentar' in b.dataset) cargar();
  });

  window.loadHorarios = cargar;
  if (el('page-horarios').classList.contains('active')) cargar();
})();
