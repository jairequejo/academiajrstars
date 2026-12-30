// Ficha de solo consulta y cambio de estado con confirmación explícita.
(() => {
  const TZ = 'America/Lima';
  const dialog = document.getElementById('alumno-ficha');
  const content = document.getElementById('ficha-content');
  const qrButton = document.getElementById('ficha-ver-qr');
  const editButton = document.getElementById('ficha-editar-alumno');
  const confirmation = document.getElementById('alumno-estado-confirmacion');
  const confirmForm = document.getElementById('estado-confirm-form');
  const confirmCheck = document.getElementById('estado-confirm-check');
  const confirmSubmit = document.getElementById('estado-confirm-submit');
  const confirmCancel = document.getElementById('estado-confirm-cancel');
  const confirmError = document.getElementById('estado-confirm-error');

  const deleteBtn = document.getElementById('edit-eliminar-btn');
  const deleteDialog = document.getElementById('alumno-eliminar-confirmacion');
  const deleteForm = document.getElementById('eliminar-confirm-form');
  const deleteNameEl = document.getElementById('eliminar-confirm-name');
  const deleteCheck = document.getElementById('eliminar-confirm-check');
  const deleteInput = document.getElementById('eliminar-confirm-input');
  const deleteSubmit = document.getElementById('eliminar-confirm-submit');
  const deleteCancel = document.getElementById('eliminar-confirm-cancel');
  const deleteError = document.getElementById('eliminar-confirm-error');

  const photoImg = document.getElementById('edit-photo-img');
  const photoPlaceholder = document.getElementById('edit-photo-placeholder');
  const photoStatusEl = document.getElementById('edit-photo-status');
  const photoCamBtn = document.getElementById('edit-photo-camera-btn');
  const photoFileBtn = document.getElementById('edit-photo-file-btn');
  const photoRemoveBtn = document.getElementById('edit-photo-remove-btn');
  const photoCamInput = document.getElementById('edit-photo-camera-input');
  const photoFileInput = document.getElementById('edit-photo-file-input');
  const photoConsentWrap = document.getElementById('edit-photo-consent-wrap');
  const photoConsentCheck = document.getElementById('edit-photo-consent');

  let currentStudent = null;
  let request = 0;
  let stateChange = null;
  let saving = false;
  let deleteTarget = null;
  let deleting = false;

  const editPhotoState = {
    token: 0,
    studentId: null,
    serverDataUrl: '',
    pendingDataUrl: '',
    mode: 'keep' // 'keep' | 'save' | 'remove'
  };
  const escape = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function dayKey(value) {
    if (!value) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  }

  function dateLabel(value) {
    const key = dayKey(value);
    if (!key) return 'Sin registrar';
    return new Intl.DateTimeFormat('es-PE', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(key + 'T12:00:00Z'));
  }

  function ageLabel(value) {
    const birth = dayKey(value), today = dayKey(new Date());
    if (!birth || birth > today) return 'Sin registrar';
    const [y, m, d] = birth.split('-').map(Number);
    const [ty, tm, td] = today.split('-').map(Number);
    const years = ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
    return `${years} ${years === 1 ? 'año' : 'años'}`;
  }

  function tenure(value) {
    const start = dayKey(value), today = dayKey(new Date());
    if (!start || start > today) return 'Sin registrar';
    const [y, m, d] = start.split('-').map(Number), [ty, tm, td] = today.split('-').map(Number);
    const months = (ty - y) * 12 + tm - m - (td < d ? 1 : 0);
    if (months < 1) {
      const days = Math.floor((Date.parse(today) - Date.parse(start)) / 86400000);
      return days === 0 ? 'Hoy' : `${days} ${days === 1 ? 'día' : 'días'}`;
    }
    const years = Math.floor(months / 12), rest = months % 12;
    return [years ? `${years} ${years === 1 ? 'año' : 'años'}` : '', rest ? `${rest} ${rest === 1 ? 'mes' : 'meses'}` : ''].filter(Boolean).join(' y ');
  }

  // ── Ficha: arriba lo urgente (contacto y pago), abajo el detalle por pestañas ──
  const soles = n => `S/ ${Number(n || 0).toFixed(2)}`;
  const vacio = texto => `<p class="ficha-message">${texto}</p>`;
  const vigente = token => token === request && dialog.open;
  const pestana = (id, texto, activa) => `<button type="button" role="tab" id="ficha-tab-${id}" data-ficha-tab="${id}" aria-controls="ficha-panel-${id}" aria-selected="${activa}" ${activa ? '' : 'tabindex="-1"'}>${texto}</button>`;
  const WSP = '<svg class="admin-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="../img/admin-icons.svg?v=20261214a#message"></use></svg>';

  function verPestana(id) {
    content.querySelectorAll('[data-ficha-tab]').forEach(b => { const si = b.dataset.fichaTab === id; b.setAttribute('aria-selected', si); b.tabIndex = si ? 0 : -1; });
    content.querySelectorAll('.ficha-panel').forEach(p => { p.hidden = p.id !== `ficha-panel-${id}`; });
  }

  function contacto(a) {
    const saludo = `Hola${a.parent_name ? ` ${a.parent_name}` : ''}, te escribimos de la Academia JR Stars por ${a.full_name || 'tu hijo'}.`;
    const quien = escape(a.parent_name || 'el apoderado');
    const fila = (numero, extra) => {
      const digitos = String(numero).replace(/\D/g, '');
      const wsp = normalizePeruPhone(numero);
      const visto = digitos.length === 9 ? digitos.replace(/(\d{3})(?=\d)/g, '$1 ') : escape(numero);
      return `<div class="ficha-contacto${extra ? ' otro' : ''}">
        <div><strong>${extra ? 'Otro número' : escape(a.parent_name || 'Apoderado')}</strong><span>${visto}</span></div>
        <a class="ficha-llamar" href="tel:${wsp ? `+${wsp}` : digitos}" aria-label="Llamar a ${quien}">${adminIcon('phone')} Llamar</a>
        ${wsp ? `<a class="ficha-wsp" href="https://api.whatsapp.com/send?phone=${wsp}&text=${encodeURIComponent(saludo)}" target="_blank" rel="noopener noreferrer" aria-label="Escribir por WhatsApp a ${quien}">${WSP} WhatsApp</a>` : ''}</div>`;
    };
    const numeros = [a.parent_phone, a.parent_phone_secondary].filter(n => String(n || '').replace(/\D/g, '').length >= 6);
    if (!numeros.length) return `<div class="ficha-contacto"><div><strong>${escape(a.parent_name || 'Apoderado')}</strong><span>Sin celular registrado</span></div><button type="button" class="ficha-llamar" data-ficha-editar>${adminIcon('plus')} Agregar</button></div>`;
    return numeros.map((n, i) => fila(n, i > 0)).join('');
  }

  function pago(a, deuda = 0) {
    const vence = dayKey(a.valid_until), alDia = Boolean(vence) && vence >= dayKey(new Date());
    const becado = a.tarifa_mensual != null && Number(a.tarifa_mensual) === 0;
    const bien = becado || alDia;
    const titulo = becado ? 'Becado' : alDia ? 'Al día' : 'Falta pagar';
    const detalle = becado ? 'No paga mensualidad' : alDia ? `Hasta el ${dateLabel(vence)}` : vence ? `Venció el ${dateLabel(vence)}` : 'Sin pagos registrados';
    return `<div class="ficha-pago ${bien && !deuda ? 'bien' : 'falta'}">
      <div><strong>${titulo}</strong><span>${detalle}${deuda > 0 ? ` · Debe ${soles(deuda)} aparte` : ''}</span></div>
      ${(!bien || deuda > 0) && normalizePeruPhone(a.parent_phone) ? '<button type="button" data-ficha-avisar>Avisar por WhatsApp</button>' : ''}</div>`;
  }

  function renderStudent(a) {
    const iniciales = (a.full_name || 'Alumno').trim().split(/\s+/).slice(0, 2).map(s => s[0]).join('').toUpperCase();
    const sede = window.adminSedes?.getAlias?.(a.sede) || a.sede;
    const edad = ageLabel(a.fecha_nacimiento);
    const linea = [edad === 'Sin registrar' ? '' : edad, a.grupo && `Grupo ${a.grupo}`, sede].filter(Boolean).map(escape).join(' · ');
    document.getElementById('ficha-title').textContent = a.full_name || 'Alumno';
    document.getElementById('ficha-linea').innerHTML = linea + (a.is_active === true ? '' : ' <b>Inactivo</b>');
    document.getElementById('ficha-foto').textContent = iniciales;
    const datos = [
      ['DNI', a.dni], ['Nacimiento', a.fecha_nacimiento && dateLabel(a.fecha_nacimiento)], ['Edad', a.fecha_nacimiento && edad], ['Categoría', a.categoria],
      ['Sede', sede], ['Grupo', a.grupo], ['Días', jrHorario.largo(a.horario)], ['Turno', a.turno],
      ['Empezó', dateLabel(a.fecha_inicio || a.created_at)], ['En la academia', tenure(a.fecha_inicio || a.created_at)],
      ['Apoderado', a.parent_name], ['Celular', a.parent_phone], ['Otro celular', a.parent_phone_secondary], ['Código', a.codigo_legacy]
    ].map(([k, v]) => [k, v === 'Sin registrar' ? '' : v]);
    const faltan = datos.filter(([k, v]) => !v && k !== 'Otro celular' && k !== 'Código').map(([k]) => k.toLowerCase());
    const tarifa = a.tarifa_mensual == null ? soles(80) : Number(a.tarifa_mensual) === 0 ? 'Becado' : soles(a.tarifa_mensual);
    content.innerHTML = `
      <div class="ficha-arriba">
        <section aria-label="Apoderado">${contacto(a)}</section>
        <section aria-label="Pago" id="ficha-pago">${pago(a)}</section>
      </div>
      ${a.notes ? `<p class="ficha-nota"><strong>Nota:</strong> ${escape(a.notes)}</p>` : ''}
      <div class="ficha-tabs" role="tablist" aria-label="Detalle del alumno">${pestana('asistencia', 'Asistencia', true)}${pestana('pagos', 'Pagos')}${pestana('uniforme', 'Uniforme')}${pestana('datos', 'Datos')}</div>
      <div class="ficha-panel" role="tabpanel" id="ficha-panel-asistencia" aria-labelledby="ficha-tab-asistencia"><div class="esq esq--barras">Cargando…</div></div>
      <div class="ficha-panel" role="tabpanel" id="ficha-panel-pagos" aria-labelledby="ficha-tab-pagos" hidden>
        <div class="ficha-cifras"><div><strong>${tarifa}</strong><span>al mes</span></div><div><strong>${a.enrollment_amount == null ? '—' : soles(a.enrollment_amount)}</strong><span>matrícula</span></div><div><strong>${Number(a.batido_credits ?? 0)}</strong><span>batidos a favor</span></div></div>
        <div class="ficha-sub"><h3>Deudas</h3><button type="button" class="btn btn-outline" id="ficha-add-debt-btn">+ Registrar deuda</button></div>
        <div id="ficha-debts-list" aria-live="polite"><div class="esq esq--mini">Cargando…</div></div>
        <div class="ficha-sub"><h3>Últimos pagos</h3></div><div id="ficha-pagos-lista"><div class="esq esq--mini">Cargando…</div></div>
        <div class="ficha-sub"><h3>Batidos</h3></div><div id="ficha-credit-history"><div class="esq esq--mini">Cargando…</div></div>
      </div>
      <div class="ficha-panel" role="tabpanel" id="ficha-panel-uniforme" aria-labelledby="ficha-tab-uniforme" hidden>
        <div class="ficha-sub"><h3>Uniformes</h3></div><div id="ficha-uniformes"><div class="esq esq--mini">Cargando…</div></div>
        <div class="ficha-sub"><h3>Talla y peso</h3></div><div id="ficha-medidas"><div class="esq esq--mini">Cargando…</div></div>
      </div>
      <div class="ficha-panel" role="tabpanel" id="ficha-panel-datos" aria-labelledby="ficha-tab-datos" hidden>
        ${faltan.length ? `<div class="ficha-incompleta"><span>Falta: ${faltan.join(', ')}</span><button type="button" class="btn btn-outline" data-ficha-editar>Completar</button></div>` : ''}
        <dl class="ficha-datos">${datos.filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${escape(v)}</dd></div>`).join('')}</dl>
        <section class="ficha-qr" id="ficha-qr-panel" hidden><h3>Credencial QR</h3><p id="ficha-qr-message" class="ficha-message" role="status"></p><img id="ficha-qr-image" alt="Código QR del alumno" hidden><a id="ficha-qr-link" target="_blank" rel="noopener" hidden>Abrir imagen QR</a></section>
      </div>`;
  }

  // ── Asistencia: el mes en calendario, con la misma regla que «Asistencia del mes» ──
  let diasVino = new Set();
  let mesFicha = '';
  function pintarMes() {
    const a = currentStudent, caja = document.getElementById('ficha-panel-asistencia');
    if (!a || !caja) return;
    const hoy = dayKey(new Date()), [y, m] = mesFicha.split('-').map(Number);
    const total = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const desde = a.fecha_inicio || dayKey(a.created_at) || '', dias = jrHorario.dias(a.horario);
    let vino = 0, falto = 0;
    const celdas = Array.from({ length: total }, (_, i) => {
      const iso = `${mesFicha}-${String(i + 1).padStart(2, '0')}`, dow = new Date(`${iso}T12:00:00Z`).getUTCDay();
      const leToca = Boolean(dias?.includes(dow)) && iso >= desde;
      const motivo = leToca ? window.adminSinClase?.es(a.sede, iso) : '';
      let clase = '', estado = 'no le toca';
      if (diasVino.has(iso)) { clase = 'vino'; estado = 'vino'; vino++; }
      else if (motivo) { clase = 'sin'; estado = `sin clases, ${motivo}`; }
      else if (leToca && iso < hoy) { clase = 'falto'; estado = 'faltó'; falto++; }
      else if (leToca) { clase = 'toca'; estado = iso === hoy ? 'hoy, sin marcar' : 'le toca'; }
      const donde = i ? '' : ` style="grid-column:${dow || 7}"`;
      const nombre = `aria-label="${dateLabel(iso)}: ${escape(estado)}"`;
      return iso > hoy ? `<span class="${clase}"${donde} role="img" ${nombre}>${i + 1}</span>`
        : `<button type="button" class="${clase}${iso === hoy ? ' hoy' : ''}"${donde} data-ficha-dia="${iso}" ${nombre}>${i + 1}</button>`;
    });
    const ultimo = [...diasVino].sort().at(-1);
    const nombreMes = new Intl.DateTimeFormat('es-PE', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${mesFicha}-15T12:00:00Z`));
    caja.innerHTML = `
      <div class="ficha-cifras"><div><strong>${vino}<small> de ${vino + falto}</small></strong><span>clases del mes</span></div><div><strong>${diasVino.size}</strong><span>en total</span></div><div><strong class="fecha">${ultimo ? ultimo === hoy ? 'Hoy' : dateLabel(ultimo).replace(/ de |\s\d{4}$/g, ' ').trim() : '—'}</strong><span>última vez</span></div></div>
      <div class="ficha-mes"><button type="button" data-ficha-mes="-1" aria-label="Mes anterior">‹</button><h3>${nombreMes}</h3><button type="button" data-ficha-mes="1" aria-label="Mes siguiente" ${mesFicha >= hoy.slice(0, 7) ? 'disabled' : ''}>›</button></div>
      <div class="ficha-cal">${['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'].map(d => `<b>${d}</b>`).join('')}${celdas.join('')}</div>
      <p class="ficha-leyenda"><i class="vino"></i> Vino <i class="falto"></i> Faltó <span>Toca un día para corregirlo.</span></p>`;
  }

  async function loadAttendance(studentId, token) {
    const rows = [];
    try {
      await window.adminSinClase?.cargar?.();
      // Paginar evita truncar el historial de los alumnos con más registros.
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await window.supabaseClient.from('attendance').select('id, created_at')
          .eq('student_id', studentId).order('created_at', { ascending: false }).order('id', { ascending: false }).range(offset, offset + 999);
        if (!vigente(token)) return;
        if (error) throw error;
        rows.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      diasVino = new Set(rows.map(r => dayKey(r.created_at)).filter(Boolean));
      mesFicha = dayKey(new Date()).slice(0, 7);
      pintarMes();
    } catch {
      if (!vigente(token)) return;
      document.getElementById('ficha-panel-asistencia').innerHTML = `${vacio('No se pudo cargar la asistencia.')}<button type="button" class="ficha-retry" data-ficha-reintentar>Reintentar</button>`;
    }
  }

  // ── Pagos ──
  async function loadStudentDebts(studentId, token) {
    const wrap = document.getElementById('ficha-debts-list');
    if (!wrap) return;
    const recargar = () => { if (vigente(token)) loadStudentDebts(studentId, token); };
    document.getElementById('ficha-add-debt-btn').onclick = () => typeof window.abrirNuevaDeudaModal === 'function'
      ? window.abrirNuevaDeudaModal(studentId, { onSaved: recargar })
      : showToast('Módulo de deudas no disponible.', 'error');
    const { data, error } = await window.supabaseClient.from('student_debts').select('*')
      .eq('student_id', studentId).neq('status', 'anulado').order('created_at', { ascending: false });
    if (!vigente(token)) return;
    if (error) { console.warn('Deudas:', error); wrap.innerHTML = vacio('No se pudieron cargar las deudas.'); return; }
    const filas = (data || []).map(d => {
      const total = Number(d.total_amount ?? 0), pagado = Number(d.paid_amount ?? 0);
      const debe = d.status === 'pagado' ? 0 : Math.max(0, d.remaining_amount != null ? Number(d.remaining_amount) : total - pagado);
      return { ...d, total, pagado, debe };
    });
    document.getElementById('ficha-pago').innerHTML = pago(currentStudent, filas.reduce((s, d) => s + d.debe, 0));
    wrap.innerHTML = filas.length ? filas.map(d => `<div class="ficha-fila"><div><strong>${escape(d.concept || 'Saldo pendiente')}</strong>
        <span>${d.debe ? `Debe ${soles(d.debe)} de ${soles(d.total)}` : `Pagado · ${soles(d.total)}`}</span>${d.notes ? `<span>${escape(d.notes)}</span>` : ''}</div>
        ${d.debe ? `<button type="button" class="btn btn-gold" data-ficha-abonar-debt="${escape(d.id)}">Cobrar</button>` : ''}</div>`).join('') : vacio('No debe nada.');
    wrap.querySelectorAll('[data-ficha-abonar-debt]').forEach(btn => btn.addEventListener('click', () => {
      const deuda = data.find(r => String(r.id) === btn.dataset.fichaAbonarDebt);
      if (deuda && typeof window.abrirAbonoDeudaModal === 'function') window.abrirAbonoDeudaModal(deuda, { studentRecord: currentStudent, onSaved: recargar });
      else showToast('Módulo de cobro de deudas no disponible.', 'error');
    }));
  }

  // Cada lista llega por su cuenta: si una falla, las demás se ven igual.
  async function cargarLista(id, token, consulta, fila, nada) {
    const caja = document.getElementById(id);
    let data = null;
    try { const r = await consulta; if (!r.error) data = r.data || []; else console.warn(id, r.error); } catch (e) { console.warn(id, e); }
    if (!vigente(token) || !caja) return;
    caja.innerHTML = !data ? vacio('No se pudo cargar.') : data.length ? data.map(fila).join('') : vacio(nada);
  }
  const filaSimple = (titulo, detalle, dato) => `<div class="ficha-fila"><div><strong>${titulo}</strong><span>${detalle}</span></div><b>${dato}</b></div>`;

  function cargarDetalle(id, token) {
    const tabla = t => window.supabaseClient.from(t).select('*').eq('student_id', id).order('created_at', { ascending: false });
    const TIPOS = { completo: 'Uniforme completo', polo: 'Polo', short: 'Short', medias: 'Medias' };
    const ETAPAS = { pendiente: 'Registrado', en_confeccion: 'Pedido', entregado: 'Entregado' };
    const COLORES = { salmon_granate: 'Salmón', rojo_azul: 'Rojo' };
    cargarLista('ficha-pagos-lista', token, tabla('mensualidades').limit(12), p => filaSimple(soles(p.monto),
      [dateLabel(p.created_at), p.metodo_pago, p.fecha_vencimiento && `cubre hasta el ${dateLabel(p.fecha_vencimiento)}`].filter(Boolean).map(escape).join(' · '), ''), 'Sin pagos registrados.');
    cargarLista('ficha-uniformes', token, tabla('uniform_orders').limit(12), u => filaSimple(escape([TIPOS[u.uniform_type] || u.uniform_type, COLORES[u.color_variant]].filter(Boolean).join(' · ')),
      [u.size && `Talla ${u.size}`, u.dorsal_number != null && `N.º ${u.dorsal_number}`, u.dorsal_name, u.is_paid ? 'Pagado' : 'Falta pagar'].filter(Boolean).map(escape).join(' · '), ETAPAS[u.status] || escape(u.status)), 'Todavía no tiene uniforme.');
    cargarLista('ficha-medidas', token, tabla('biometria').limit(6), b => filaSimple([b.talla && `${escape(b.talla)} cm`, b.peso && `${escape(b.peso)} kg`].filter(Boolean).join(' · ') || '—',
      dateLabel(b.fecha || b.created_at), ''), 'Sin medidas todavía.');
    cargarLista('ficha-credit-history', token, Promise.resolve(window.fetchStudentCreditHistory?.(id, 10) || []).then(data => ({ data })),
      c => filaSimple(escape(c.concept), escape(c.dateLabel), `${c.delta > 0 ? '+' : ''}${Number(c.delta)}`), 'Sin movimientos.');
  }

  content.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || !currentStudent) return;
    if (b.dataset.fichaTab) verPestana(b.dataset.fichaTab);
    else if (b.dataset.fichaMes) {
      const d = new Date(`${mesFicha}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + Number(b.dataset.fichaMes));
      mesFicha = d.toISOString().slice(0, 7);
      pintarMes();
      const otra = content.querySelector(`[data-ficha-mes="${b.dataset.fichaMes}"]`);
      (otra.disabled ? content.querySelector('[data-ficha-mes="-1"]') : otra).focus({ preventScroll: true });
    } else if (b.dataset.fichaDia) {
      const nombre = currentStudent.full_name || '';
      dialog.close();
      window.adminAsistencia?.abrir(b.dataset.fichaDia, nombre);
    } else if ('fichaAvisar' in b.dataset) sendSmartStudentWhatsApp(currentStudent);
    else if ('fichaEditar' in b.dataset) editButton.click();
    else if ('fichaReintentar' in b.dataset) openStudent(currentStudent.id);
  });
  content.addEventListener('keydown', e => {
    if (!e.target.dataset.fichaTab || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const todas = [...content.querySelectorAll('[data-ficha-tab]')];
    const otra = todas[(todas.indexOf(e.target) + (e.key === 'ArrowRight' ? 1 : todas.length - 1)) % todas.length];
    verPestana(otra.dataset.fichaTab); otra.focus();
  });

  async function loadPhoto(id, token) {
    try {
      const { data, error } = await window.supabaseClient.rpc('admin_foto_alumno', { p_student_id: id });
      if (error || !vigente(token) || typeof data !== 'string' ||
          data.length > 250000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(data)) return;
      const image = new Image();
      image.src = data;
      image.alt = 'Foto carné del alumno';
      document.getElementById('ficha-foto').replaceChildren(image);
    } catch { /* La foto es opcional: la ficha funciona sin la migración. */ }
  }

  async function openStudent(id) {
    let student = (Array.isArray(window.getAlumnosCache?.()) ? window.getAlumnosCache() : []).find(a => a.id === id)
      || (Array.isArray(window.getCobranzasCache?.()) ? window.getCobranzasCache() : []).find(a => a.id === id);
    if (!student && window.supabaseClient) {
      try {
        const { data } = await window.supabaseClient.from('students').select('*').eq('id', id).maybeSingle();
        if (data) student = data;
      } catch {}
    }
    if (!student) return showToast('Alumno no encontrado. Recarga el directorio.', 'error');
    currentStudent = student;
    const token = ++request;
    qrButton.disabled = false;
    qrButton.innerHTML = adminIcon('qr') + ' Ver QR';
    renderStudent(student);
    if (!dialog.open) dialog.showModal();
    content.scrollTop = 0;
    loadAttendance(id, token);
    loadPhoto(id, token);
    loadStudentDebts(id, token);
    cargarDetalle(id, token);
  }

  document.getElementById('alumnos-list').addEventListener('click', e => {
    const button = e.target.closest('[data-alumno-action]');
    if (!button) return;
    const id = decodeURIComponent(button.dataset.alumnoId);
    if (button.dataset.alumnoAction === 'ver') openStudent(id);
    else abrirModalEdicion(id);
  });
  document.querySelectorAll('[data-cerrar-ficha]').forEach(button => button.addEventListener('click', () => dialog.close()));
  dialog.addEventListener('close', () => { request++; currentStudent = null; });

  qrButton.addEventListener('click', async () => {
    if (!currentStudent) return;
    const token = request, id = currentStudent.id;
    const panel = document.getElementById('ficha-qr-panel');
    const message = document.getElementById('ficha-qr-message');
    const image = document.getElementById('ficha-qr-image');
    const link = document.getElementById('ficha-qr-link');
    verPestana('datos');
    panel.hidden = false;
    image.hidden = true;
    link.hidden = true;
    message.textContent = 'Cargando código QR…';
    qrButton.disabled = true;
    panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const url = await verQR(id, true);
    if (token !== request || !dialog.open) return;
    qrButton.disabled = false;
    if (!url) { message.textContent = 'No se pudo cargar el QR. Pulsa Ver QR para reintentar.'; return; }
    link.href = url;
    link.hidden = false;
    image.onload = () => {
      if (token !== request) return;
      image.hidden = false;
      message.textContent = 'Credencial del alumno';
      panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    image.onerror = () => { if (token !== request) return; message.textContent = 'No se pudo mostrar la imagen. Abre el QR o vuelve a intentarlo.'; };
    image.src = url;
  });

  document.getElementById('ficha-cobrar')?.addEventListener('click', () => {
    const student = currentStudent;
    if (!student) return;
    dialog.close();
    window.abrirPagoAlumno?.(student.id, student.full_name || '');
  });

  editButton?.addEventListener('click', () => {
    const id = currentStudent?.id;
    if (!id) return;
    dialog.close();
    if (typeof window.abrirModalEdicion === 'function') {
      window.abrirModalEdicion(id);
    }
  });

  // ── FOTO EN EDICIÓN DE ALUMNO ─────────────────────────────────────────────
  function isValidJpegDataUrl(src) {
    return typeof src === 'string' && src.length <= 250000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(src);
  }

  function renderEditPhotoUi() {
    if (!photoImg || !photoPlaceholder || !photoStatusEl) return;
    const activeSrc = editPhotoState.mode === 'save'
      ? editPhotoState.pendingDataUrl
      : (editPhotoState.mode === 'remove' ? '' : editPhotoState.serverDataUrl);

    if (activeSrc && isValidJpegDataUrl(activeSrc)) {
      photoImg.src = activeSrc;
      photoImg.hidden = false;
      photoPlaceholder.hidden = true;
    } else {
      photoImg.removeAttribute('src');
      photoImg.hidden = true;
      photoPlaceholder.hidden = false;
    }

    if (editPhotoState.mode === 'save') {
      photoStatusEl.textContent = 'Nueva foto lista. Marca la autorización y pulsa Guardar Cambios.';
      if (photoConsentWrap) photoConsentWrap.hidden = false;
      if (photoRemoveBtn) photoRemoveBtn.hidden = false;
    } else if (editPhotoState.mode === 'remove') {
      photoStatusEl.textContent = 'La foto se eliminará al pulsar Guardar Cambios.';
      if (photoConsentWrap) photoConsentWrap.hidden = true;
      if (photoRemoveBtn) photoRemoveBtn.hidden = true;
    } else if (editPhotoState.serverDataUrl) {
      photoStatusEl.textContent = 'Foto carné actual cargada. Puedes tomar o subir otra para reemplazarla.';
      if (photoConsentWrap) photoConsentWrap.hidden = true;
      if (photoRemoveBtn) photoRemoveBtn.hidden = false;
    } else {
      photoStatusEl.textContent = 'Sin foto cargada. Toma o sube una foto carné (opcional).';
      if (photoConsentWrap) photoConsentWrap.hidden = true;
      if (photoRemoveBtn) photoRemoveBtn.hidden = true;
    }
  }

  function resetEditPhoto() {
    editPhotoState.token += 1;
    editPhotoState.studentId = null;
    editPhotoState.serverDataUrl = '';
    editPhotoState.pendingDataUrl = '';
    editPhotoState.mode = 'keep';
    if (photoConsentCheck) photoConsentCheck.checked = false;
    if (photoCamInput) photoCamInput.value = '';
    if (photoFileInput) photoFileInput.value = '';
    renderEditPhotoUi();
  }

  async function loadEditPhoto(student) {
    resetEditPhoto();
    if (!student?.id) return;
    const token = ++editPhotoState.token;
    editPhotoState.studentId = student.id;

    const cached = window._alumnosFotosMap instanceof Map ? window._alumnosFotosMap.get(student.id) : '';
    if (cached && isValidJpegDataUrl(cached)) {
      editPhotoState.serverDataUrl = cached;
      renderEditPhotoUi();
      return;
    }

    if (!window.supabaseClient?.rpc) return;
    try {
      const { data, error } = await window.supabaseClient.rpc('admin_foto_alumno', { p_student_id: student.id });
      if (token !== editPhotoState.token || error) return;
      if (isValidJpegDataUrl(data)) {
        editPhotoState.serverDataUrl = data;
        if (window._alumnosFotosMap instanceof Map) window._alumnosFotosMap.set(student.id, data);
        renderEditPhotoUi();
      }
    } catch { /* La foto sigue siendo opcional si la RPC no está disponible */ }
  }

  function compressPhotoFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\/(jpeg|jpg|png|webp)$/i.test(file.type || '')) {
        reject(new Error('Elige una imagen JPG, PNG o WebP.'));
        return;
      }
      if (file.size > 15 * 1024 * 1024) {
        reject(new Error('La imagen pesa demasiado (máximo 15 MB).'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Archivo de imagen inválido.'));
        img.onload = () => {
          const targetW = 480;
          const targetH = 640;
          const targetRatio = targetW / targetH;
          const srcW = img.naturalWidth || img.width;
          const srcH = img.naturalHeight || img.height;
          if (!srcW || !srcH) {
            reject(new Error('No se pudieron leer las dimensiones de la foto.'));
            return;
          }
          const srcRatio = srcW / srcH;
          let sx = 0, sy = 0, sw = srcW, sh = srcH;
          if (srcRatio > targetRatio) {
            sw = srcH * targetRatio;
            sx = (srcW - sw) / 2;
          } else if (srcRatio < targetRatio) {
            sh = srcW / targetRatio;
            sy = (srcH - sh) * 0.25;
          }

          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);

          const qualities = [0.84, 0.76, 0.68, 0.58, 0.48, 0.38];
          for (const q of qualities) {
            const out = canvas.toDataURL('image/jpeg', q);
            if (isValidJpegDataUrl(out)) {
              resolve(out);
              return;
            }
          }
          reject(new Error('No se pudo comprimir la foto al tamaño permitido.'));
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  async function handleEditPhotoSelection(file) {
    if (!file) return;
    const token = ++editPhotoState.token;
    const targetStudentId = editPhotoState.studentId;
    try {
      if (photoStatusEl) photoStatusEl.textContent = 'Procesando foto…';
      const dataUrl = await compressPhotoFile(file);
      if (token !== editPhotoState.token || targetStudentId !== editPhotoState.studentId) return;
      editPhotoState.pendingDataUrl = dataUrl;
      editPhotoState.mode = 'save';
      if (photoConsentCheck) photoConsentCheck.checked = false;
      renderEditPhotoUi();
    } catch (err) {
      if (token !== editPhotoState.token || targetStudentId !== editPhotoState.studentId) return;
      showToast(err?.message || 'No se pudo procesar la foto.', 'error');
      renderEditPhotoUi();
    } finally {
      if (photoCamInput) photoCamInput.value = '';
      if (photoFileInput) photoFileInput.value = '';
    }
  }

  photoCamBtn?.addEventListener('click', () => photoCamInput?.click());
  photoFileBtn?.addEventListener('click', () => photoFileInput?.click());
  photoCamInput?.addEventListener('change', (e) => handleEditPhotoSelection(e.target.files?.[0]));
  photoFileInput?.addEventListener('change', (e) => handleEditPhotoSelection(e.target.files?.[0]));
  photoRemoveBtn?.addEventListener('click', () => {
    if (editPhotoState.mode === 'save') {
      editPhotoState.pendingDataUrl = '';
      editPhotoState.mode = 'keep';
      if (photoConsentCheck) photoConsentCheck.checked = false;
    } else if (editPhotoState.serverDataUrl) {
      editPhotoState.mode = 'remove';
    }
    renderEditPhotoUi();
  });

  function validateEditPhoto() {
    if (editPhotoState.mode === 'save' && !photoConsentCheck?.checked) {
      showToast('Marca la autorización del apoderado para guardar la foto.', 'error');
      photoConsentCheck?.focus();
      return false;
    }
    return true;
  }

  async function saveEditPhoto(studentId) {
    if (!studentId || !window.supabaseClient?.rpc) return { status: 'skip' };
    if (editPhotoState.mode === 'save' && editPhotoState.pendingDataUrl) {
      const { error } = await window.supabaseClient.rpc('admin_guardar_foto_alumno', {
        p_student_id: studentId,
        p_foto: editPhotoState.pendingDataUrl,
        p_consent_at: new Date().toISOString()
      });
      if (error) throw error;
      if (window._alumnosFotosMap instanceof Map) {
        window._alumnosFotosMap.set(studentId, editPhotoState.pendingDataUrl);
      }
      return { status: 'saved' };
    }
    if (editPhotoState.mode === 'remove') {
      const { error } = await window.supabaseClient.rpc('admin_eliminar_foto_alumno', {
        p_student_id: studentId
      });
      if (error) {
        const msg = `${error.message || ''} ${error.code || ''}`;
        if (error.code === 'PGRST202' || error.code === '42883' || /admin_eliminar_foto_alumno|could not find/i.test(msg)) {
          return { status: 'missing_rpc' };
        }
        throw error;
      }
      if (window._alumnosFotosMap instanceof Map) {
        window._alumnosFotosMap.delete(studentId);
      }
      return { status: 'removed' };
    }
    return { status: 'unchanged' };
  }

  // ── ELIMINACIÓN PERMANENTE CON DOBLE CONFIRMACIÓN ─────────────────────────
  function isMissingFunctionError(error) {
    const msg = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`;
    const code = String(error?.code || '');
    return code === 'PGRST202' || code === '42883' || /admin_eliminar_alumno|could not find the function/i.test(msg);
  }

  function findStudentRecord(id) {
    const targetId = String(id ?? '');
    if (!targetId) return null;
    if (typeof alumnosData !== 'undefined' && Array.isArray(alumnosData)) {
      const fromAlumnos = alumnosData.find(a => String(a.id) === targetId);
      if (fromAlumnos) return fromAlumnos;
    }
    if (currentStudent && String(currentStudent.id) === targetId) {
      return currentStudent;
    }
    const cobranzas = typeof window.getCobranzasCache === 'function' ? window.getCobranzasCache() : null;
    if (Array.isArray(cobranzas)) {
      const fromCobranzas = cobranzas.find(a => String(a.id) === targetId);
      if (fromCobranzas) return fromCobranzas;
    }
    return null;
  }

  function syncDeleteSubmitState() {
    if (!deleteSubmit || !deleteCheck || !deleteInput) return;
    const confirmedWord = deleteInput.value.trim().toUpperCase() === 'ELIMINAR';
    deleteSubmit.disabled = deleting || !(deleteCheck.checked && confirmedWord);
  }

  function confirmDelete(id) {
    const student = findStudentRecord(id);
    if (!student || deleting || !deleteDialog) return;
    deleteTarget = { id, fullName: student.full_name || 'Alumno' };
    if (deleteNameEl) deleteNameEl.textContent = deleteTarget.fullName;
    if (deleteCheck) deleteCheck.checked = false;
    if (deleteInput) deleteInput.value = '';
    if (deleteError) deleteError.hidden = true;
    if (deleteCancel) deleteCancel.disabled = false;
    if (deleteSubmit) deleteSubmit.textContent = 'Sí, eliminar permanentemente';
    syncDeleteSubmitState();
    if (!deleteDialog.open) deleteDialog.showModal();
  }

  deleteCheck?.addEventListener('change', syncDeleteSubmitState);
  deleteInput?.addEventListener('input', syncDeleteSubmitState);
  deleteCancel?.addEventListener('click', () => { if (!deleting && deleteDialog?.open) deleteDialog.close(); });
  deleteDialog?.addEventListener('cancel', (e) => { if (deleting) e.preventDefault(); });
  deleteDialog?.addEventListener('close', () => {
    deleteTarget = null;
    deleteForm?.reset();
    syncDeleteSubmitState();
  });

  deleteForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (deleting || !deleteTarget) return;
    if (!deleteCheck?.checked || deleteInput?.value.trim().toUpperCase() !== 'ELIMINAR') return;
    const { id } = deleteTarget;
    deleting = true;
    deleteCancel.disabled = true;
    deleteCheck.disabled = true;
    deleteInput.disabled = true;
    deleteSubmit.disabled = true;
    deleteSubmit.textContent = 'Eliminando…';
    if (deleteError) deleteError.hidden = true;

    try {
      const { error } = await window.supabaseClient.rpc('admin_eliminar_alumno', { p_student_id: id });
      if (error) {
        if (isMissingFunctionError(error)) {
          throw new Error('Falta aplicar la migración supabase/migrations/20261214_admin_eliminar_alumno_y_foto.sql en Supabase para eliminar alumnos de forma atómica.');
        }
        throw error;
      }
      if (window._alumnosFotosMap instanceof Map) {
        window._alumnosFotosMap.delete(id);
      }
      window.eliminarSnapshotMatriculaHistorial?.(id);
      deleteDialog.close();
      if (typeof window.cerrarModalEdicion === 'function') window.cerrarModalEdicion();
      if (dialog.open) dialog.close();
      showToast('Alumno eliminado permanentemente.');
      await loadAlumnos();
      aplicarFiltros();
      window.loadHistorial?.();
      if (typeof loadStats === 'function' && paginaActual === 'stats') loadStats();
      if (typeof loadCobranzas === 'function') loadCobranzas();
      if (typeof loadUniformes === 'function') loadUniformes();
      if (typeof window.refreshAdminNotifications === 'function') window.refreshAdminNotifications();
    } catch (err) {
      if (deleteError) {
        deleteError.textContent = err?.message || 'No se pudo eliminar al alumno. Verifica permisos o historial.';
        deleteError.hidden = false;
      }
    } finally {
      deleting = false;
      if (deleteCancel) deleteCancel.disabled = false;
      if (deleteCheck) deleteCheck.disabled = false;
      if (deleteInput) deleteInput.disabled = false;
      if (deleteSubmit) deleteSubmit.textContent = 'Sí, eliminar permanentemente';
      syncDeleteSubmitState();
    }
  });

  function updateEditState(student) {
    const active = student.is_active === true;
    const button = document.getElementById('edit-estado-btn');
    button.textContent = active ? 'Desactivar alumno' : 'Reactivar alumno';
    button.dataset.action = active ? 'desactivar' : 'reactivar';
    button.onclick = () => confirmState(student.id, !active);
    if (deleteBtn) deleteBtn.onclick = () => confirmDelete(student.id);
    document.getElementById('edit-estado-description').textContent = active
      ? 'Alumno activo. Para desactivarlo tendrás que confirmar la acción.'
      : 'Alumno inactivo. Sus datos e historial se conservan.';
  }

  function confirmState(id, active) {
    const student = findStudentRecord(id);
    if (!student || saving) return;
    stateChange = { id, active };
    document.getElementById('estado-confirm-title').textContent = active ? 'Reactivar alumno' : 'Desactivar alumno';
    document.getElementById('estado-confirm-name').textContent = student.full_name;
    document.getElementById('estado-confirm-description').textContent = active
      ? 'Volverá a figurar como alumno activo. Sus pagos e historial se conservarán.'
      : 'El alumno quedará inactivo y no podrá registrar asistencia. Sus datos, pagos e historial se conservarán.';
    confirmCheck.checked = false;
    confirmCheck.required = !active;
    document.getElementById('estado-confirm-check-wrap').hidden = active;
    confirmSubmit.textContent = active ? 'Sí, reactivar alumno' : 'Sí, desactivar alumno';
    confirmSubmit.disabled = !active;
    confirmSubmit.classList.toggle('btn-danger-soft', !active);
    confirmSubmit.classList.toggle('btn-gold', active);
    confirmCancel.disabled = false;
    confirmError.hidden = true;
    if (!confirmation.open) confirmation.showModal();
  }

  confirmCheck.addEventListener('change', () => {
    confirmSubmit.disabled = saving || (!stateChange?.active && !confirmCheck.checked);
  });
  confirmCancel.addEventListener('click', () => { if (!saving) confirmation.close(); });
  confirmation.addEventListener('cancel', e => { if (saving) e.preventDefault(); });
  confirmation.addEventListener('close', () => { stateChange = null; confirmForm.reset(); });

  confirmForm.addEventListener('submit', async e => {
    e.preventDefault();
    if (saving || !stateChange || (!stateChange.active && !confirmCheck.checked)) return;
    const { id, active } = stateChange;
    saving = true;
    confirmSubmit.disabled = true;
    confirmCancel.disabled = true;
    confirmCheck.disabled = true;
    confirmSubmit.textContent = 'Guardando…';
    confirmError.hidden = true;
    try {
      const { data, error } = await window.supabaseClient.from('students').update({ is_active: active }).eq('id', id).select('id, is_active').single();
      if (error || !data || data.is_active !== active) throw error || new Error('No se actualizó el estado.');
      const student = findStudentRecord(id);
      if (student) { student.is_active = active; updateEditState(student); }
      if (currentStudent && String(currentStudent.id) === String(id)) {
        currentStudent.is_active = active;
      }
      confirmation.close();
      showToast(active ? 'Alumno reactivado.' : 'Alumno desactivado.');
      await loadAlumnos();
      aplicarFiltros();
    } catch {
      confirmError.textContent = 'No se pudo cambiar el estado. No se ha confirmado la actualización. Inténtalo de nuevo.';
      confirmError.hidden = false;
    } finally {
      saving = false;
      confirmCancel.disabled = false;
      confirmCheck.disabled = false;
      confirmSubmit.disabled = !active && !confirmCheck.checked;
      confirmSubmit.textContent = active ? 'Sí, reactivar alumno' : 'Sí, desactivar alumno';
    }
  });

  window.adminAlumnoUI = {
    abrir: openStudent,
    actualizarEstado: updateEditState,
    confirmarEstado: confirmState,
    confirmarEliminar: confirmDelete,
    cargarFotoEdicion: loadEditPhoto,
    validarFotoEdicion: validateEditPhoto,
    guardarFotoEdicion: saveEditPhoto,
    limpiarFotoEdicion: resetEditPhoto
  };
})();
