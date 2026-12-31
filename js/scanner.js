// Kiosko de asistencia: el alumno muestra su QR o acerca su medallón y se marca solo.
// La lectura (cámara, medallón y lector USB) es la misma de los paneles: jr-escaner.js.
(() => {
  const el = id => document.getElementById(id);
  const { conTiempo, fallaDeRed, sonar, codigoDe } = window.jrEscaner;
  const cliente = window.supabaseClient;
  const LIMA = { timeZone: 'America/Lima' };
  const hoy = () => new Intl.DateTimeFormat('en-CA', LIMA).format(new Date());
  const igual = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

  // ── Reloj
  function reloj() {
    const ahora = new Date();
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { ...LIMA, hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(ahora).map(x => [x.type, x.value]));
    el('hora').innerHTML = `${p.hour}:${p.minute}<small>${p.dayPeriod === 'AM' ? 'a. m.' : 'p. m.'}</small>`;
    const f = ahora.toLocaleDateString('es-PE', { ...LIMA, weekday: 'long', day: 'numeric', month: 'long' });
    el('fecha').textContent = f[0].toUpperCase() + f.slice(1);
  }
  reloj();
  setInterval(reloj, 1000);

  let avisoTimer;
  function avisar(texto, dura = 3500) {
    el('aviso').textContent = texto;
    el('aviso').hidden = false;
    clearTimeout(avisoTimer);
    avisoTimer = setTimeout(() => { el('aviso').hidden = true; }, dura);
  }

  // ── Quién abrió el kiosko: administración (sesión) o un entrenador (su acceso guardado).
  let admin = false;
  function tokenEntrenador() { try { return localStorage.getItem('jr_entrenador_token') || ''; } catch { return ''; } }
  async function revisarAcceso() {
    try { admin = Boolean((await cliente.auth.getSession()).data?.session); } catch { admin = false; }
    const listo = admin || Boolean(tokenEntrenador());
    el('acceso').hidden = listo;
    return listo;
  }

  // ── Días sin clases: sin sede = toda la academia.
  let cierres = [], diaCierres = '';
  async function cargarCierres() {
    const dia = hoy();
    if (dia !== diaCierres) cierres = [];
    try {
      const { data, error } = await conTiempo(cliente.from('dias_sin_clase').select('fecha, sede').eq('fecha', dia));
      if (error) throw error;
      cierres = data || [];
      diaCierres = dia;
    } catch (e) { console.warn('Días sin clases:', e?.message || e); }
    const cerrado = sinClases();
    el('guia').classList.toggle('cerrado', cerrado);
    el('guia').querySelector('h1').textContent = cerrado ? 'Hoy no hay clases' : 'Marca tu asistencia';
    el('guia').querySelectorAll('p').forEach(p => { p.hidden = cerrado; });
  }
  const sinClases = sede => diaCierres === hoy() && cierres.some(c => !c.sede || (sede && igual(c.sede, sede)));

  // ── Resultado
  const FESTEJOS = ['celebra', 'accion', 'saludo'];
  let festejo = 0, resultadoTimer;
  const VISTAS = {
    ok: { tono: 'ok', suena: 'ok', titulo: 'Asistencia registrada', detalle: '¡A entrenar!', dura: 2400 },
    duplicado: { tono: 'ojo', suena: 'ojo', titulo: 'Tu asistencia ya está registrada', detalle: '¡A entrenar!', jota: 'saludo', dura: 2600 },
    // El motivo no se muestra: la pantalla la ven todos. El personal lo revisa en su panel.
    recepcion: { tono: 'aparte', suena: 'ojo', titulo: 'Acércate a recepción', detalle: 'Te ayudarán a registrar tu asistencia.', jota: 'pregunta', dura: 4000 },
    desconocido: { tono: 'aparte', suena: 'no', titulo: 'Código no reconocido', detalle: 'Acércate a recepción.', jota: 'pregunta', dura: 4000 },
    cerrado: { tono: 'aparte', suena: 'ojo', titulo: 'Hoy no hay clases', detalle: 'No se registra asistencia.', jota: 'saludo', dura: 4000 },
    red: { tono: 'ojo', suena: 'no', titulo: 'No se registró', detalle: 'No hay internet. Avisa a tu entrenador.', jota: 'pregunta', dura: 4000 },
    error: { tono: 'ojo', suena: 'no', titulo: 'No se registró', detalle: 'Pásalo otra vez.', jota: 'pregunta', dura: 3500 }
  };
  FESTEJOS.concat('pregunta').forEach(p => { new Image().src = `../img/jota-${p}.webp`; });

  // Si una pose no carga, se usa la que ya está en pantalla.
  el('r-jota').onerror = () => { if (!el('r-jota').src.endsWith('jota-saludo.webp')) el('r-jota').src = '../img/jota-saludo.webp'; };

  function mostrar(estado, alumno = {}) {
    const v = VISTAS[estado], caja = el('resultado');
    sonar(v.suena);
    clearTimeout(resultadoTimer);
    caja.hidden = true;
    el('aviso').hidden = true;
    caja.dataset.tono = v.tono;
    caja.style.setProperty('--dura', v.dura + 'ms');
    el('r-jota').src = `../img/jota-${v.jota || FESTEJOS[festejo++ % FESTEJOS.length]}.webp`;
    el('r-titulo').lastElementChild.textContent = v.titulo;
    el('r-nombre').textContent = alumno.nombre || '';
    el('r-nombre').classList.toggle('largo', (alumno.nombre || '').length > 22);
    el('r-detalle').textContent = estado === 'ok' && alumno.grupo ? `Grupo ${alumno.grupo} · ${v.detalle}` : v.detalle;
    void caja.offsetWidth; // reinicia la animación cuando llega otro alumno enseguida
    caja.hidden = false;
    resultadoTimer = setTimeout(() => { caja.hidden = true; }, v.dura);
  }

  // ── Marcar
  const sinPermiso = e => e?.code === '42501';
  async function rpc(nombre, datos) {
    const { data, error } = await conTiempo(cliente.rpc(nombre, datos));
    if (error) throw error;
    return data;
  }

  async function marcarComoAdmin(codigo) {
    let ficha = null;
    try {
      // Grupo y sede: solo para mostrar el grupo y respetar los cierres de una sede.
      const { data } = await conTiempo(cliente.from('credentials').select('students(sede, grupo)').eq('code', codigo).eq('is_active', true).limit(1), 5000);
      ficha = data?.[0]?.students || null;
    } catch {}
    if (sinClases(ficha?.sede)) return ['cerrado'];
    const r = await rpc('admin_marcar_asistencia', { p_code: codigo });
    const alumno = { nombre: r?.student_name, grupo: ficha?.grupo };
    return [{ ok: 'ok', duplicado: 'duplicado', debe: 'recepcion', inactivo: 'recepcion', no_encontrado: 'desconocido' }[r?.status] || 'error', alumno];
  }

  async function marcarComoEntrenador(codigo, origen) {
    const p_token = tokenEntrenador();
    const r = await rpc('entrenador_lookup', { p_token, p_code: codigo });
    if (!r?.found || !r.student) return ['desconocido'];
    const a = r.student, alumno = { nombre: a.full_name, grupo: a.grupo };
    if (sinClases(a.sede)) return ['cerrado'];
    const vencidos = a.valid_until ? (Date.parse(hoy()) - Date.parse(String(a.valid_until).slice(0, 10))) / 864e5 : 0;
    if (a.is_active === false || vencidos > 15) return ['recepcion', alumno];
    const m = await rpc('entrenador_marcar_asistencia', { p_token, p_student_id: a.id, p_credential_id: r.credential_id || null, p_fecha: hoy(), p_source: origen });
    return [{ ok: 'ok', duplicado: 'duplicado' }[m?.status] || 'error', alumno];
  }

  async function leer(codigo, origen) {
    try {
      if (navigator.onLine === false) mostrar('red');
      else if (sinClases()) mostrar('cerrado');
      else {
        let salida;
        try { salida = await (admin ? marcarComoAdmin(codigo) : marcarComoEntrenador(codigo, origen)); }
        catch (e) {
          // La sesión de administración terminó, pero el equipo también tiene acceso de entrenador.
          if (!admin || !sinPermiso(e) || !tokenEntrenador()) throw e;
          admin = false;
          salida = await marcarComoEntrenador(codigo, origen);
        }
        mostrar(...salida);
      }
    } catch (e) {
      console.error('Kiosko:', e?.message || e);
      if (sinPermiso(e)) { sonar('no'); escaner.detener(); el('acceso').hidden = false; return; }
      mostrar(fallaDeRed(e) || navigator.onLine === false ? 'red' : 'error');
    }
    await new Promise(si => setTimeout(si, 900)); // el siguiente alumno no tapa este resultado
  }

  // ── Arranque
  const escaner = window.jrEscaner.crear({
    visor: el('reader'), nfc: el('nfc'), activo: () => el('acceso').hidden, alLeer: leer, avisar,
    lado: 'user', claveLado: 'jr_kiosko_lado', conTeclado: false
  });

  // Nadie atiende el kiosko: si la cámara se corta, vuelve a intentarlo sola.
  setInterval(() => {
    if (!document.hidden && el('acceso').hidden && el('reader').dataset.estado === 'parada') el('reader').querySelector('.visor-encender').click();
  }, 20000);

  // La pantalla no se apaga aunque se use solo el medallón.
  const despertar = () => { if (!document.hidden) { try { navigator.wakeLock?.request('screen').catch(() => {}); } catch {} } };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { despertar(); cargarCierres(); } });

  // El primer toque llena la pantalla.
  document.addEventListener('click', ev => {
    if (ev.target.closest('a') || document.fullscreenElement || matchMedia('(display-mode: fullscreen)').matches) return;
    document.documentElement.requestFullscreen?.().catch(() => {});
  }, { once: true });

  // Salir: mantener presionado el escudo, para que un niño no salga sin querer.
  let salida;
  const irse = () => { location.href = admin ? '../admin/' : '../entrenador/'; };
  const soltar = () => clearTimeout(salida);
  el('salir').addEventListener('pointerdown', () => { soltar(); salida = setTimeout(irse, 1800); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => el('salir').addEventListener(t, soltar));
  el('salir').addEventListener('click', ev => { if (ev.detail === 0) irse(); }); // teclado
  document.addEventListener('contextmenu', ev => ev.preventDefault());

  (async () => {
    // Un medallón que abrió esta página trae su código en la dirección.
    const pendiente = /[?&]code=/i.test(location.search) ? codigoDe(location.href) : '';
    if (location.search) history.replaceState(null, '', location.pathname);
    const listo = await revisarAcceso();
    despertar();
    if (!listo) return;
    await cargarCierres();
    setInterval(cargarCierres, 5 * 60 * 1000);
    escaner.iniciar();
    if (pendiente) escaner.escribir(pendiente);
    else avisar('Para salir, mantén presionado el escudo.', 5000);
  })();

  // ── Versión nueva: se aplica sola, sin cortar un resultado.
  if ('serviceWorker' in navigator) {
    const habia = Boolean(navigator.serviceWorker.controller);
    let recargando = false;
    navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).then(reg => {
      const revisar = () => reg.update().catch(() => {});
      setInterval(revisar, 5 * 60 * 1000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) revisar(); });
    }).catch(e => console.warn('PWA:', e.message));
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!habia || recargando) return;
      recargando = true;
      const recargar = () => el('resultado').hidden && !el('reader').classList.contains('leido') ? location.reload() : setTimeout(recargar, 1000);
      recargar();
    });
  }
})();
