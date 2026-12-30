// admin/admin.js — Panel de administración JR Stars

if (/\/index\.html$/i.test(window.location.pathname)) {
  window.history.replaceState(
    null,
    '',
    window.location.pathname.replace(/index\.html$/i, '') + window.location.search + window.location.hash
  );
}

// ── AUTH ──────────────────────────────────────────────
async function requireAdminSession() {
  try {
    const { data, error } = await window.supabaseClient.auth.getSession();
    const session = data?.session;
    if (error || !session) throw error || new Error('Sesión no disponible');

    document.getElementById('admin-email').textContent = session.user?.email || '';
    return true;
  } catch {
    await window.supabaseClient?.auth?.signOut().catch(() => {});
    window.location.replace('./login');
    return false;
  }
}

const ADMIN_LAST_PAGE_KEY = 'jr_admin_last_page_v1';

function openExternalUrl(url) {
  const target = String(url || '').trim();
  if (!target || target === '#') return false;
  const win = window.open(target, '_blank');
  if (win) {
    try { win.opener = null; } catch {}
    return true;
  }
  const a = document.createElement('a');
  a.href = target;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  return true;
}
window.openExternalUrl = openExternalUrl;

async function logout() {
  try { window.limpiarSnapshotsHistorial?.(); } catch {}
  for (const key of ['jr_admin_enrollment_snapshots_v1', 'jr_admin_notif_seen_v1', ADMIN_LAST_PAGE_KEY]) {
    try { localStorage.removeItem(key); } catch {}
    try { sessionStorage.removeItem(key); } catch {}
  }
  await window.supabaseClient.auth.signOut();
  window.location.replace('./login');
}

function escapeAdminHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  }[char]));
}

function normalizeAdminSearch(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es-PE')
    .trim();
}

// ── SIDEBAR MOBILE ────────────────────────────────────
function syncAdminScrollLock() {
  const sidebarOpen = Boolean(document.getElementById('sidebar')?.classList.contains('open'));
  const editModal = document.getElementById('modal-editar-alumno');
  const editOpen = Boolean(editModal && !editModal.classList.contains('hidden'));
  document.documentElement.classList.toggle('admin-scroll-lock', sidebarOpen || editOpen);
  if (document.body.style.overflow) document.body.style.overflow = '';
}

function syncAdminTopbarHeight() {
  const topbar = document.querySelector('.topbar');
  if (!topbar) return;
  const height = Math.ceil(topbar.getBoundingClientRect().height);
  if (height > 0) {
    document.documentElement.style.setProperty('--admin-topbar-h', `${height}px`);
  }
}

// En tablet y computadora el menú se oculta para dar espacio, y se recuerda cómo quedó.
function syncMenuOculto() {
  document.getElementById('menu-toggle')?.setAttribute('aria-expanded', String(!document.documentElement.classList.contains('menu-oculto')));
}
syncMenuOculto();

function toggleSidebar() {
  if (window.matchMedia('(min-width: 701px)').matches) {
    const oculto = document.documentElement.classList.toggle('menu-oculto');
    try { localStorage.setItem('jr_admin_menu_oculto', oculto ? '1' : '0'); } catch {}
    syncMenuOculto();
    return;
  }
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('sidebar-overlay');
  sidebar.classList.toggle('open');
  overlay.classList.toggle('visible');
  syncAdminScrollLock();
}

function closeSidebar() {
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('sidebar-overlay');
  sidebar.classList.remove('open');
  overlay.classList.remove('visible');
  syncAdminScrollLock();
}

// ── NAVEGACIÓN ────────────────────────────────────────
let paginaActual = 'stats';
let adminNavLista = false;

function goTo(page, ev) {
  const targetPage = document.getElementById(`page-${page}`) ? page : 'stats';
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.sidebar-item').forEach(i => { i.classList.remove('active'); i.removeAttribute('aria-current'); });
  document.getElementById(`page-${targetPage}`).classList.add('active');
  const navItem = document.getElementById(`nav-${targetPage}`);
  if (navItem) { navItem.classList.add('active'); navItem.setAttribute('aria-current', 'page'); }
  setBottomNav(targetPage);

  const cambioDeSeccion = paginaActual !== targetPage;
  paginaActual = targetPage;
  if (cambioDeSeccion) window.scrollTo({ top: 0, behavior: 'instant' });
  if (document.body) document.body.dataset.adminPage = targetPage;
  syncAdminTopbarHeight();
  try { sessionStorage.setItem(ADMIN_LAST_PAGE_KEY, targetPage); } catch {}
  try { localStorage.setItem(ADMIN_LAST_PAGE_KEY, targetPage); } catch {}
  const nextHash = targetPage === 'stats' ? '' : `#${targetPage}`;
  if (window.location.hash !== nextHash) {
    // Con pushState, el botón Atrás del celular vuelve a la sección anterior en vez de salir del panel.
    const metodo = adminNavLista && cambioDeSeccion ? 'pushState' : 'replaceState';
    try {
      window.history[metodo](null, '', window.location.pathname + nextHash);
    } catch {}
  }
  closeSidebar();
  page = targetPage;

  if (page === 'stats') loadStats();
  if (page === 'alumnos') loadAlumnos();
  if (page === 'batidos') loadCreditos();
  if (page === 'rendimiento') resetBioSearch();
  if (page === 'ranking') cargarRanking();
  if (page === 'calendario') loadCalendario();
  if (page === 'horarios') window.loadHorarios?.();
  if (page === 'planes') window.loadPlanes?.();
  if (page === 'entrenadores') loadEntrenadores();
  if (page === 'cobranzas') setTimeout(loadCobranzas, 50);
  if (page === 'uniformes' && typeof loadUniformes === 'function') setTimeout(loadUniformes, 50);
  if (page === 'preinscripciones' && typeof loadPreinscripciones === 'function') setTimeout(loadPreinscripciones, 50);
  if (page === 'historial' && typeof loadHistorial === 'function') setTimeout(loadHistorial, 50);
  if (page === 'configuracion') {
    if (typeof renderAdminNavFields === 'function') renderAdminNavFields();
    if (typeof updateAdminPwaInstallUi === 'function') updateAdminPwaInstallUi();
    if (typeof updateCobranzasAlertsUi === 'function') updateCobranzasAlertsUi();
  }

  if (page === 'scanner') {
      if (window.adminAsistencia) window.adminAsistencia.entrar();
  } else {
      if (typeof stopAdminScanner === 'function') stopAdminScanner();
  }
}

// Barra de navegación inferior (móvil)
function setBottomNav(page) {
  document.querySelectorAll('.bottom-nav-item').forEach(b => { b.classList.remove('active'); b.removeAttribute('aria-current'); });
  // Si la sección no está en la barra, se marca «Más», que es donde vive.
  const btn = document.getElementById(`bnav-${page}`) || document.getElementById('bnav-mas');
  if (btn) { btn.classList.add('active'); btn.setAttribute('aria-current', 'page'); }
}

// ── TOAST ─────────────────────────────────────────────
function showToast(msg, type = 'ok') {
  const t = document.getElementById('toast');
  t.innerHTML = adminIcon(type === 'error' ? 'error' : 'check');
  t.appendChild(document.createTextNode(msg));
  t.className = `toast visible ${type === 'error' ? 'error' : ''}`;
  setTimeout(() => t.classList.remove('visible'), 3000);
}

// ── STATS ─────────────────────────────────────────────
function generate_jrs_code() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const opaqueId = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `STU-${opaqueId}`;
}

function getPortalCredentialUrl(code) {
  const portalUrl = new URL('../portal/', window.location.href);
  portalUrl.searchParams.set('code', code);
  return portalUrl.href;
}

function extractQrCredential(value) {
  let raw = String(value || '').replace(/[\x00-\x1F\x7F-\x9F]/g, '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    raw = url.searchParams.get('code') || raw;
  } catch {
    const match = raw.match(/[?&]code=([^&]+)/i);
    if (match) {
      try { raw = decodeURIComponent(match[1]); } catch { raw = match[1]; }
    }
  }
  return raw.trim();
}

const ADMIN_DIAS_LARGO = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const ADMIN_MESES_LARGO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const ADMIN_MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function formatFechaLargaEs(date = new Date()) {
  const diaSemana = ADMIN_DIAS_LARGO[date.getDay()];
  const dia = date.getDate();
  const mes = ADMIN_MESES_LARGO[date.getMonth()];
  const anio = date.getFullYear();
  return `${diaSemana} ${dia} de ${mes} de ${anio}`;
}

function formatFechaCortaEs(date = new Date()) {
  return `${date.getDate()} ${ADMIN_MESES_CORTOS[date.getMonth()]} ${date.getFullYear()}`;
}

function getSaludoPorHora(date = new Date()) {
  const hora = date.getHours();
  if (hora >= 5 && hora < 12) return '¡Buenos días!';
  if (hora >= 12 && hora < 19) return '¡Buenas tardes!';
  return '¡Buenas noches!';
}

function updateInicioHeader(now = new Date()) {
  const saludoEl = document.getElementById('inicio-saludo');
  const fechaEl = document.getElementById('inicio-fecha');
  const statFechaEl = document.getElementById('s-fecha');
  if (saludoEl) saludoEl.textContent = getSaludoPorHora(now);
  if (fechaEl) fechaEl.textContent = formatFechaLargaEs(now);
  if (statFechaEl) statFechaEl.textContent = formatFechaCortaEs(now);
}

function getAdminLimaParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const get = (type) => Number(parts.find(p => p.type === type)?.value || 0);
  return {
    year: get('year') || date.getFullYear(),
    month: get('month') || (date.getMonth() + 1),
    day: get('day') || date.getDate()
  };
}

function setDashText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = String(text);
}

async function loadStats() {
  const hoy = new Date();
  updateInicioHeader(hoy);
  try {
    const { year, month, day } = getAdminLimaParts(hoy);
    const hoyStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const monthStartIso = `${year}-${String(month).padStart(2, '0')}-01T00:00:00-05:00`;

    const safeQuery = (promise) => Promise.resolve(promise).catch(err => ({ data: null, error: err }));

    const [
      studentsRes,
      attRes,
      mensualidadesRes,
      debtsRes,
      uniformsRes,
      coachesRes,
      sedesRes,
      solicitudes
    ] = await Promise.all([
      safeQuery(window.supabaseClient.from('students').select('*').eq('is_active', true)),
      safeQuery(window.supabaseClient.from('attendance').select('student_id').gte('created_at', `${hoyStr}T00:00:00-05:00`).lte('created_at', `${hoyStr}T23:59:59-05:00`)),
      safeQuery(window.supabaseClient.from('mensualidades').select('monto').gte('created_at', monthStartIso)),
      safeQuery(window.supabaseClient.from('student_debts').select('id, total_amount, paid_amount, remaining_amount, status').in('status', ['pendiente', 'parcial'])),
      safeQuery(window.supabaseClient.from('uniform_orders').select('id').eq('status', 'pendiente')),
      safeQuery(window.supabaseClient.rpc('admin_list_entrenadores')),
      safeQuery(window.supabaseClient.from('sedes').select('nombre, alias').eq('is_active', true).order('nombre')),
      Promise.resolve(window.refreshPreinscripcionesBadge?.()).catch(() => null),
      Promise.resolve(window.adminSinClase?.cargar()).catch(() => null)
    ]);

    // Un fallo de conexión no debe leerse como «0 pendientes».
    const fallos = [
      [studentsRes, 'alumnos'], [attRes, 'asistencia'], [mensualidadesRes, 'pagos'],
      [debtsRes, 'deudas'], [uniformsRes, 'uniformes'], [coachesRes, 'entrenadores']
    ].filter(([res]) => res?.error).map(([, nombre]) => nombre);
    if (typeof solicitudes !== 'number') fallos.push('solicitudes');
    const errorEl = document.getElementById('inicio-error');
    if (errorEl) {
      errorEl.hidden = !fallos.length;
      errorEl.innerHTML = fallos.length
        ? `<div><strong>No se pudo cargar: ${escapeAdminHtml(fallos.join(', '))}</strong><span>Los datos con «—» no están disponibles. Revisa tu conexión y vuelve a intentar.</span></div><button type="button" class="btn btn-outline" onclick="loadStats()">Reintentar</button>`
        : '';
    }

    const activos = Array.isArray(studentsRes?.data) ? studentsRes.data : [];
    const totalAlumnos = activos.length;
    const vinieron = new Set((attRes?.data || []).map(r => r.student_id));
    const { presentes: presentesHoy, faltan: faltanHoy } = jrHorario.resumen(activos, hoyStr, a => vinieron.has(a.id), (sede, iso) => Boolean(window.adminSinClase?.es(sede, iso)));

    const sinAlumnos = Boolean(studentsRes?.error);
    const sinAsistencia = Boolean(attRes?.error);
    setDashText('s-total', sinAlumnos ? '—' : totalAlumnos);
    setDashText('s-presentes', sinAlumnos || sinAsistencia ? '—' : presentesHoy);
    setDashText('s-ausentes', sinAlumnos || sinAsistencia ? '—' : faltanHoy);
    setDashText('s-fecha', formatFechaCortaEs(hoy));

    const alDiaCount = activos.filter(s => isCajaPaidThisMonth(s, hoy)).length;
    const pendientesCount = Math.max(0, totalAlumnos - alDiaCount);
    setDashText('dash-al-dia', sinAlumnos ? '—' : alDiaCount);
    setDashText('dash-pendientes', sinAlumnos ? '—' : pendientesCount);

    const pagosMes = Array.isArray(mensualidadesRes?.data) ? mensualidadesRes.data : [];
    const recaudadoMes = pagosMes.reduce((sum, row) => sum + (Number(row.monto) || 0), 0);
    setDashText('dash-recaudado-mes', mensualidadesRes?.error ? '—' : `S/ ${recaudadoMes.toFixed(2)}`);

    // Deudas abiertas (tolerante si la tabla aún no existe)
    const debtsErrMsg = String(debtsRes?.error?.message || '').toLowerCase();
    const debtsMissing = Boolean(debtsRes?.error) && (
      String(debtsRes?.error?.code || '') === '42P01'
      || String(debtsRes?.error?.code || '') === 'PGRST205'
      || debtsErrMsg.includes('student_debts')
    );
    const openDebts = (!debtsRes?.error && Array.isArray(debtsRes?.data))
      ? debtsRes.data.filter(d => {
        const rem = d.remaining_amount != null
          ? Number(d.remaining_amount)
          : Math.max(0, Number(d.total_amount || 0) - Number(d.paid_amount || 0));
        return rem > 0;
      })
      : [];
    const deudasMonto = openDebts.reduce((sum, d) => {
      const rem = d.remaining_amount != null
        ? Number(d.remaining_amount)
        : Math.max(0, Number(d.total_amount || 0) - Number(d.paid_amount || 0));
      return sum + (Number.isFinite(rem) ? rem : 0);
    }, 0);
    setDashText('dash-deudas-monto', debtsRes?.error ? '—' : `S/ ${deudasMonto.toFixed(2)}`);
    setDashText('dash-deudas-count', debtsMissing
      ? 'Migración pendiente'
      : debtsRes?.error ? 'No disponible' : `${openDebts.length} ${openDebts.length === 1 ? 'pendiente' : 'pendientes'}`);

    // Uniformes por pedir (lote mínimo 6)
    const uniformesPend = (!uniformsRes?.error && Array.isArray(uniformsRes?.data)) ? uniformsRes.data.length : 0;
    setDashText('dash-uniformes-pend', uniformsRes?.error ? '—' : uniformesPend);
    if (uniformsRes?.error) {
      setDashText('dash-uniformes-estado', 'No disponible');
    } else if (uniformesPend >= 6) {
      setDashText('dash-uniformes-estado', `Lote listo (${uniformesPend}/6+)`);
    } else if (uniformesPend > 0) {
      setDashText('dash-uniformes-estado', `Faltan ${6 - uniformesPend} para lote de 6`);
    } else {
      setDashText('dash-uniformes-estado', 'Sin pedidos por pedir');
    }

    // Entrenadores y nómina del mes
    const coachesList = (!coachesRes?.error && Array.isArray(coachesRes?.data)) ? coachesRes.data : [];
    const activeCoaches = coachesList.filter(c => c.is_active !== false);
    const coachesPorPagar = activeCoaches.filter(c => {
      const pactado = Number(c.pago_mensual || 0);
      const pagado = Number(c.pagado_mes_actual || 0);
      return pactado > 0 && pagado < pactado - 0.01;
    });
    const coachesPorPagarTotal = coachesPorPagar.reduce((sum, c) => {
      return sum + Math.max(0, Number(c.pago_mensual || 0) - Number(c.pagado_mes_actual || 0));
    }, 0);
    const coachesPactadoTotal = activeCoaches.reduce((sum, c) => sum + Math.max(0, Number(c.pago_mensual || 0)), 0);

    setDashText('dash-entrenadores-count', coachesRes?.error ? '—' : activeCoaches.length);
    if (coachesRes?.error) {
      setDashText('dash-entrenadores-nomina', 'Nómina no disponible');
    } else if (coachesPorPagarTotal > 0) {
      setDashText('dash-entrenadores-nomina', `S/ ${coachesPorPagarTotal.toFixed(2)} por pagar`);
    } else if (coachesPactadoTotal > 0) {
      setDashText('dash-entrenadores-nomina', 'Nómina del mes al día');
    } else {
      setDashText('dash-entrenadores-nomina', 'Sin sueldo pactado');
    }

    // Alertas accionables
    const alertsEl = document.getElementById('dash-alerts-list');
    if (alertsEl) {
      const alerts = [];
      if (solicitudes > 0) {
        alerts.push({
          tone: '',
          title: `${solicitudes} ${solicitudes === 1 ? 'solicitud por revisar' : 'solicitudes por revisar'}`,
          desc: 'Familias que llenaron el formulario web y esperan respuesta.',
          btnLabel: 'Revisar',
          action: "goTo('preinscripciones')"
        });
      }
      if (pendientesCount > 0) {
        alerts.push({
          tone: 'is-danger',
          title: `${pendientesCount} ${pendientesCount === 1 ? 'alumno falta pagar' : 'alumnos faltan pagar'} este mes`,
          desc: 'Registra el pago o envía un recordatorio por WhatsApp.',
          btnLabel: 'Cobrar',
          action: "window.openCobranzasTab ? window.openCobranzasTab('pendientes') : goTo('cobranzas')"
        });
      }
      if (openDebts.length > 0) {
        alerts.push({
          tone: 'is-danger',
          title: `${openDebts.length} ${openDebts.length === 1 ? 'saldo pendiente' : 'saldos pendientes'} (S/ ${deudasMonto.toFixed(2)})`,
          desc: 'Deudas abiertas por matrícula, uniforme o abonos parciales.',
          btnLabel: 'Ver deudas',
          action: "window.openCobranzasTab ? window.openCobranzasTab('deudas') : goTo('cobranzas')"
        });
      }
      if (uniformesPend >= 6) {
        alerts.push({
          tone: 'is-ok',
          title: `Lote de uniformes listo (${uniformesPend} prendas)`,
          desc: 'Ya alcanzaste el mínimo de 6 prendas para enviar el pedido al proveedor.',
          btnLabel: 'Ver lote',
          action: "goTo('uniformes')"
        });
      } else if (uniformesPend > 0) {
        alerts.push({
          tone: '',
          title: `${uniformesPend} ${uniformesPend === 1 ? 'uniforme por pedir' : 'uniformes por pedir'}`,
          desc: `Faltan ${6 - uniformesPend} prenda(s) para completar el lote mínimo de 6.`,
          btnLabel: 'Ver uniformes',
          action: "goTo('uniformes')"
        });
      }
      if (coachesPorPagar.length > 0) {
        alerts.push({
          tone: 'is-danger',
          title: `${coachesPorPagar.length} ${coachesPorPagar.length === 1 ? 'entrenador por pagar' : 'entrenadores por pagar'} (S/ ${coachesPorPagarTotal.toFixed(2)})`,
          desc: 'Registra pagos de nómina del mes y consulta su historial.',
          btnLabel: 'Ver nómina',
          action: "goTo('entrenadores')"
        });
      }

      if (!alerts.length && fallos.length) {
        alertsEl.innerHTML = '<div class="dash-empty-note">No se pudieron revisar todos los pendientes.</div>';
      } else if (!alerts.length) {
        alertsEl.innerHTML = `
          <div class="dash-alert-card is-ok">
            <div class="dash-alert-copy">
              <strong>Todo al día</strong>
              <span>No hay solicitudes, cobros, saldos ni nómina pendientes.</span>
            </div>
          </div>`;
      } else {
        alertsEl.innerHTML = alerts.map(item => `
          <div class="dash-alert-card ${item.tone}">
            <div class="dash-alert-copy">
              <strong>${escapeAdminHtml(item.title)}</strong>
              <span>${escapeAdminHtml(item.desc)}</span>
            </div>
            <button type="button" class="btn btn-outline" onclick="${item.action}">${escapeAdminHtml(item.btnLabel)}</button>
          </div>`).join('');
      }
    }

    // Resumen por sede
    const sedesGrid = document.getElementById('dash-sedes-grid');
    if (sedesGrid) {
      const sedeMap = new Map();
      if (!sedesRes?.error && Array.isArray(sedesRes?.data)) {
        sedesRes.data.forEach(s => {
          const key = s.nombre || '';
          if (key && !sedeMap.has(key)) {
            sedeMap.set(key, { raw: key, label: s.alias || s.nombre, total: 0, alDia: 0 });
          }
        });
      }
      activos.forEach(st => {
        const key = (st.sede || '').trim() || 'Sin sede';
        if (!sedeMap.has(key)) {
          const alias = key === 'Sin sede' ? 'Sin sede asignada' : (window.adminSedes?.getAlias?.(key) || key);
          sedeMap.set(key, { raw: key === 'Sin sede' ? '' : key, label: alias, total: 0, alDia: 0 });
        }
        const bucket = sedeMap.get(key);
        bucket.total += 1;
        if (isCajaPaidThisMonth(st, hoy)) bucket.alDia += 1;
      });

      const sedeRows = [...sedeMap.values()].filter(b => b.total > 0 || b.raw !== '');
      if (sinAlumnos) {
        sedesGrid.innerHTML = '<div class="dash-empty-note">No se pudo cargar el resumen por sede.</div>';
      } else if (!sedeRows.length) {
        sedesGrid.innerHTML = '<div class="dash-empty-note">Aún no hay alumnos activos asignados a sedes.</div>';
      } else {
        sedesGrid.innerHTML = sedeRows.map(b => {
          const faltan = Math.max(0, b.total - b.alDia);
          const safeArg = escapeAdminHtml(b.raw).replace(/'/g, '&#39;');
          return `
            <article class="dash-sede-card">
              <h3>${escapeAdminHtml(b.label)}</h3>
              <div class="dash-sede-stats">
                <div><strong>${b.total}</strong><span>Activos</span></div>
                <div><strong style="color:#15803d;">${b.alDia}</strong><span>Al día</span></div>
                <div><strong style="color:${faltan > 0 ? '#b91c1c' : '#0f172a'};">${faltan}</strong><span>Faltan pagar</span></div>
              </div>
              <button type="button" class="btn dash-sede-cobros" onclick="window.openCobranzasForSede ? window.openCobranzasForSede('${safeArg}') : goTo('cobranzas')">
                Ver cobros
              </button>
            </article>`;
        }).join('');
      }
    }

    if (typeof window.loadHistorial === 'function') window.loadHistorial();
  } catch (e) { console.error(e); }
}


// ── SCANNER ───────────────────────────────────────────
let _adminScanner = null;
let _adminScannerStarted = false;

function initAdminScanner() {
    if (_adminScannerStarted) return;
    _adminScannerStarted = true;

    const readerEl = document.getElementById('admin-reader');
    if (!readerEl) return;

    _adminScanner = new Html5Qrcode('admin-reader');

    Html5Qrcode.getCameras()
        .then(cameras => {
            if (!cameras || cameras.length === 0) {
                readerEl.innerHTML = '<p style="color:red;font-family:monospace">No se encontró cámara.</p>';
                return;
            }

            // Preferir cámara trasera
            let camId = cameras[0].id;
            const back = cameras.find(c =>
                c.label.toLowerCase().includes('back') ||
                c.label.toLowerCase().includes('rear') ||
                c.label.toLowerCase().includes('environment')
            );
            if (back) camId = back.id;

            return _adminScanner.start(
                camId,
                { fps: 10, qrbox: { width: 250, height: 250 } },
                (decodedText) => onAdminQRScanned(extractQrCredential(decodedText)),
                () => { /* frame sin QR, ignorar */ }
            );
        })
        .catch(err => {
            console.warn('[Admin Scanner] No camera available or permissions denied. Scanner will be dormant.');
            readerEl.innerHTML = `<div style="padding:1rem;color:var(--gray)">No camera detected. Used for QR only if connected.</div>`;
        });

    initNFC();
}

function stopAdminScanner() {
    if (_adminScanner) {
        try {
            _adminScanner.stop().catch(() => {});
        } catch(e) {}
        _adminScanner = null;
        _adminScannerStarted = false;
    }
}


async function onAdminQRScanned(code) {
    if (!code) return;

    const resultEl = document.getElementById('scan-result');
    const historyEl = document.getElementById('scan-history');

    if (resultEl) {
        resultEl.style.display = 'block';
        resultEl.className = 'scan-result';
        resultEl.textContent = 'Procesando...';
    }

    try {
        const {data,error} = await window.supabaseClient.rpc('admin_marcar_asistencia',{p_code:extractAdminScanCode(code)});
        if(error) throw error;
        if(!data || !data.status) throw new Error('El servidor no confirmó la asistencia.');
        const nombre = data.student_name || 'Desconocido';
        const estado = data.status || 'error';
        const mensaje = data.message || data.detail || '';

        if (resultEl) {
            resultEl.className = `scan-result ${estado}`;
            if (estado === 'debe') {
              resultEl.innerHTML = `<svg class="admin-icon" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="../img/admin-icons.svg#ban"></use></svg> <strong>${escapeAdminHtml(nombre)}</strong><br>
                <span style="color:#ff6ec7;font-size:.85rem">MENSUALIDAD VENCIDA</span><br>
                <span style="font-size:.8rem;opacity:.8">${escapeAdminHtml(data.message || data.detalle || '')}</span>`;
            } else {
              resultEl.textContent = mensaje;
            }
        }

        if (historyEl) {
            const hora = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            const li = document.createElement('li');
            li.style.cssText = 'padding:.5rem 0;border-bottom:1px solid var(--border);font-family:var(--font-cond);font-size:.9rem';
            const color = estado === 'debe' ? '#e91e8c' : 'var(--gold)';
            li.innerHTML = `<strong style="color:${color}">${hora}</strong> — ${escapeAdminHtml(nombre || code)}`;
            historyEl.insertBefore(li, historyEl.firstChild);
            if (historyEl.children.length > 10) historyEl.removeChild(historyEl.lastChild);
        }

        setTimeout(() => { if (resultEl) resultEl.style.display = 'none'; }, 3000);

    } catch (e) {
        if (resultEl) {
            resultEl.className = 'scan-result error';
            resultEl.innerHTML = adminIcon('error') + ' Error de conexión';
            setTimeout(() => { resultEl.style.display = 'none'; }, 2000);
        }
    }
}



// ── NFC (Admin Scanner) ───────────────────────────────
// Tabla oficial de prefijos URI del estándar NDEF
const NDEF_URI_PREFIXES_ADMIN = [
  '', 'http://www.', 'https://www.', 'http://', 'https://',
  'tel:', 'mailto:', 'ftp://anonymous:anonymous@', 'ftp://ftp.',
  'ftps://', 'sftp://', 'smb://', 'nfs://', 'ftp://', 'dav://',
  'news:', 'telnet://', 'imap:', 'rtsp://', 'urn:', 'pop:', 'sip:',
  'sips:', 'tftp:', 'btspp://', 'btl2cap://', 'btgoep://',
  'tcpobex://', 'irdaobex://', 'file://', 'urn:epc:id:',
  'urn:epc:tag:', 'urn:epc:pat:', 'urn:epc:raw:', 'urn:epc:', 'urn:nfc:',
];

function _nfcExtractCode(record) {
  let fullText = null;
  try {
    if (record.recordType === 'url') {
      const bytes = new Uint8Array(record.data.buffer, record.data.byteOffset, record.data.byteLength);
      const prefix = NDEF_URI_PREFIXES_ADMIN[bytes[0]] ?? '';
      fullText = prefix + new TextDecoder('utf-8').decode(bytes.slice(1)).trim();
    } else if (record.recordType === 'text') {
      const bytes = new Uint8Array(record.data.buffer, record.data.byteOffset, record.data.byteLength);
      const langLen = bytes[0] & 0x3F;
      const charset = (bytes[0] & 0x80) ? 'utf-16' : 'utf-8';
      fullText = new TextDecoder(charset).decode(bytes.slice(1 + langLen)).trim();
    } else {
      fullText = new TextDecoder(record.encoding || 'utf-8').decode(record.data)
        .replace(/[\x00-\x1F\x7F-\x9F]/g, '').trim();
    }
  } catch { return null; }

  if (!fullText) return null;
  if (fullText.startsWith('http://') || fullText.startsWith('https://')) {
    try {
      const url = new URL(fullText);
      const p = url.searchParams.get('code');
      if (p) return decodeURIComponent(p);
    } catch { /* fallback */ }
    const idx = fullText.indexOf('?code=');
    if (idx !== -1) return decodeURIComponent(fullText.slice(idx + 6));
    return null;
  }
  if (fullText.startsWith('JRS:') || fullText.startsWith('STU-')) return fullText;
  if (fullText.includes('?code=')) return decodeURIComponent(fullText.split('?code=')[1]);
  return null;
}

async function initNFC() {
  if (!('NDEFReader' in window)) return;
  try {
    const ndef = new NDEFReader();
    await ndef.scan();

    // Mostrar badge NFC activo
    const badge = document.getElementById('nfc-badge-admin');
    if (badge) badge.style.display = 'inline-flex';

    ndef.addEventListener('reading', ({ message }) => {
      for (const record of message.records) {
        const code = _nfcExtractCode(record);
        if (!code) continue;
        processAdminScan(code);
        break; // primer record válido — detener loop
      }
    });
  } catch (e) {
    console.warn('NFC no disponible en admin:', e.message);
  }
}



function extractAdminScanCode(value) {
 const raw=String(value||'').trim();
 try{const url=new URL(raw,location.origin);return url.searchParams.get('code')||url.searchParams.get('dni')||raw;}catch{return raw;}
}
async function processAdminScan(code) {
  try {
    const {data:d,error} = await window.supabaseClient.rpc('admin_marcar_asistencia',{p_code:extractAdminScanCode(code)});
    if(error) throw error;
    if(!d || !d.status) throw new Error('El servidor no confirmó la asistencia.');
    const el = document.getElementById('scan-result');
    if (el) {
      el.style.display = 'block';
      el.className = `scan-result ${d.status}`;
      if (d.status === 'debe') {
        el.innerHTML = `<svg class="admin-icon" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="../img/admin-icons.svg#ban"></use></svg> <strong>${escapeAdminHtml(d.student_name)}</strong><br>
          <span style="color:#ff6ec7;font-size:.85rem">MENSUALIDAD VENCIDA</span><br>
          <span style="font-size:.8rem;opacity:.8">${escapeAdminHtml(d.message || d.detalle || '')}</span>`;
      } else {
        el.textContent = d.message || 'No se confirmó la asistencia.';
      }
      setTimeout(() => { el.style.display = 'none'; }, 3000);
    }
    const li = document.createElement('li');
    li.style.cssText = 'padding:.5rem 0;border-bottom:1px solid var(--border);font-family:var(--font-cond);font-size:.9rem';
    const color = d.status === 'debe' ? '#e91e8c' : 'var(--gold)';
    li.innerHTML = `<strong style="color:${color}">${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</strong> <svg class="admin-icon" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="../img/admin-icons.svg#radio"></use></svg> — ${escapeAdminHtml(d.student_name || code)}`;
    document.getElementById('scan-history')?.prepend(li);
  } catch (e) {
    showToast(e.message || 'No se pudo registrar la asistencia.', 'error');
  }
}



// ── ALUMNOS (Registro + Cobro Inicial y Tabla Semáforo) ──
let alumnosData = []; // cache para filtros
let alumnosGrupos = []; // grupos abiertos, los mismos de «Horarios»
const alumnosFiltro = { sede: '', grupo: '', estado: '' };
window._alumnosFotosMap = window._alumnosFotosMap || new Map();
window.getAlumnosCache = () => alumnosData;

function isSafeStudentPhotoUrl(src) {
  return typeof src === 'string' && /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(src.trim());
}

async function loadAlumnosFotos() {
  try {
    if (!window.supabaseClient?.rpc) return;
    const { data, error } = await window.supabaseClient.rpc('admin_fotos_alumnos');
    if (error || !Array.isArray(data)) return;
    window._alumnosFotosMap.clear();
    data.forEach(row => {
      if (row?.student_id && isSafeStudentPhotoUrl(row.image_data)) {
        window._alumnosFotosMap.set(row.student_id, row.image_data.trim());
      }
    });
  } catch {
    /* Si la RPC no está disponible, se muestra el avatar predeterminado. */
  }
}

window.loadAlumnosFotos = loadAlumnosFotos;

function renderAlumnoAvatarHtml(a) {
  const photo = a?.id ? window._alumnosFotosMap?.get(a.id) : '';
  const fullName = escapeAdminHtml(a?.full_name || 'Alumno');
  if (isSafeStudentPhotoUrl(photo)) {
    return `<div class="alumno-avatar has-photo"><img class="alumno-avatar-img" src="${photo}" alt="Foto de ${fullName}" loading="lazy" decoding="async"></div>`;
  }
  return `<div class="alumno-avatar is-default" aria-hidden="true" title="Sin foto cargada"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8.2" r="4"></circle><path d="M4.5 20.5c1.2-3.9 4.2-6 7.5-6s6.3 2.1 7.5 6"></path></svg></div>`;
}
window.renderAlumnoAvatarHtml = renderAlumnoAvatarHtml;

async function loadAlumnos() {
  try {
    const [studentsRes, gruposRes] = await Promise.all([
      window.supabaseClient.from('students').select('*').order('full_name'),
      window.supabaseClient.from('training_groups').select('*, sedes(nombre)').eq('is_active', true).order('starts_at'),
      loadAlumnosFotos(),
      window.adminSedes?.load?.().catch(() => null),
    ]);
    const { data, error } = studentsRes;
    if (error) throw error;
    alumnosData = data || [];
    if (gruposRes.error) console.warn('Grupos:', gruposRes.error);
    else alumnosGrupos = (gruposRes.data || []).map(g => ({ ...g, sede: g.sedes?.nombre || '' }));
    aplicarFiltros();
  } catch(e) {
    console.error(e);
    showToast('Error cargando alumnos', 'error');
  }
}


// Única regla de estado para tarjetas, tabla, filtros y buscador.
// El último día de vigencia todavía cuenta como al día.
function getAlumnoEstado(a, now = new Date()) {
  if (!a?.is_active) return { key: 'inactivo', label: 'Inactivo', pill: 'jr-pill--neutral', row: 'jr-row--inactive', vence: '—' };
  const iso = String(a.valid_until || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return { key: 'vencido', label: 'Sin pago', pill: 'jr-pill--warn', row: 'jr-row--pending', vence: '—' };
  const { year, month, day } = getAdminLimaParts(now);
  const hoy = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const vence = iso.split('-').reverse().join('/');
  return iso >= hoy
    ? { key: 'al-dia', label: 'Al día', pill: 'jr-pill--ok', row: 'jr-row--ok', vence }
    : { key: 'vencido', label: 'Vencido', pill: 'jr-pill--warn', row: 'jr-row--pending', vence };
}
window.getAlumnoEstado = getAlumnoEstado;

// Grupo abierto en el que está el alumno; si su letra ya no existe, cuenta como «Sin grupo».
function grupoDeAlumno(a) {
  const igual = (x, y) => String(x || '').trim().toLowerCase() === String(y || '').trim().toLowerCase();
  return alumnosGrupos.find(g => g.id === a.training_group_id)
    || alumnosGrupos.find(g => igual(g.sede, a.sede) && igual(g.code, a.grupo));
}

function aplicarFiltros() {
  const { sede, estado } = alumnosFiltro;
  const busqueda = normalizeAdminSearch(document.getElementById('filtro-busqueda')?.value);
  const clave = nombre => String(nombre || '').trim().toLowerCase();
  const alias = nombre => window.adminSedes?.getAlias?.(nombre) || nombre;
  const deSede = g => !sede || clave(g.sede) === sede;
  if (alumnosFiltro.grupo && alumnosFiltro.grupo !== 'sin' && !alumnosGrupos.some(g => g.id === alumnosFiltro.grupo && deSede(g))) alumnosFiltro.grupo = '';
  const { grupo } = alumnosFiltro;

  const filas = alumnosData
    .filter(a => !busqueda || normalizeAdminSearch(`${a.full_name || ''} ${a.first_names || ''} ${a.last_names || ''} ${a.dni || ''} ${a.codigo_legacy || ''}`).includes(busqueda))
    .map(a => ({ a, sede: clave(a.sede), grupo: grupoDeAlumno(a)?.id || 'sin', estado: getAlumnoEstado(a).key }));
  // Cada número cuenta lo que se verá al tocarlo: respeta los otros filtros.
  const cumple = (f, menos) => ['sede', 'grupo', 'estado'].every(k => k === menos || !alumnosFiltro[k] || f[k] === alumnosFiltro[k]);
  const cuenta = (campo, valor) => filas.filter(f => cumple(f, campo) && (!valor || f[campo] === valor)).length;
  const chip = (campo, valor, texto, cola = '') => `<button type="button" data-alumnos-filtro="${campo}" data-valor="${escapeAdminHtml(valor)}" aria-pressed="${alumnosFiltro[campo] === valor}">${cola ? `<strong>${escapeAdminHtml(texto)}</strong>` : escapeAdminHtml(texto)}${cola ? ` <span>${escapeAdminHtml(cola)}</span>` : ''} <b>${cuenta(campo, valor)}</b></button>`;

  const sedes = new Map();
  [...alumnosGrupos, ...alumnosData].forEach(x => { if (clave(x.sede) && !sedes.has(clave(x.sede))) sedes.set(clave(x.sede), x.sede); });
  const grupos = alumnosGrupos.filter(deSede).sort((x, y) => x.sede.localeCompare(y.sede) || String(x.starts_at).localeCompare(String(y.starts_at)) || x.code.localeCompare(y.code));
  const sinGrupo = grupo === 'sin' || cuenta('grupo', 'sin') > 0;
  pintarChipsAlumnos('alumnos-chips-sede', chip('sede', '', 'Todas') + [...sedes].map(([k, nombre]) => chip('sede', k, alias(nombre))).join(''));
  pintarChipsAlumnos('alumnos-chips-grupo', chip('grupo', '', 'Todos')
    + grupos.map(g => chip('grupo', g.id, g.code, sede ? `${jrHorario.corto(g.day_pattern)}, ${jrHorario.horas(g.starts_at, g.ends_at)}` : '')).join('')
    + (sinGrupo ? chip('grupo', 'sin', 'Sin grupo') : ''));
  pintarChipsAlumnos('alumnos-chips-estado', chip('estado', '', 'Todos') + chip('estado', 'al-dia', 'Al día') + chip('estado', 'vencido', 'Por pagar') + chip('estado', 'inactivo', 'Inactivos'));

  const visibles = filas.filter(f => cumple(f)).map(f => f.a);
  renderAlumnos(visibles);
  document.getElementById('alumnos-filter-results').textContent = `${visibles.length} ${visibles.length === 1 ? 'alumno' : 'alumnos'}`;
  document.getElementById('alumnos-filter-reset').hidden = !(busqueda || sede || grupo || estado);
  document.getElementById('alumnos-search-clear').classList.toggle('is-visible', Boolean(busqueda));
}

// Al repintar no se pierde ni el foco ni lo que ya se deslizó.
function pintarChipsAlumnos(id, html) {
  const caja = document.getElementById(id);
  const foco = caja.contains(document.activeElement) ? document.activeElement.dataset.valor : null;
  const corrido = caja.scrollLeft;
  caja.innerHTML = html;
  caja.scrollLeft = corrido;
  if (foco !== null) [...caja.children].find(b => b.dataset.valor === foco)?.focus({ preventScroll: true });
}

document.getElementById('alumnos-filtros')?.addEventListener('click', event => {
  const boton = event.target.closest('[data-alumnos-filtro]');
  if (!boton) return;
  alumnosFiltro[boton.dataset.alumnosFiltro] = boton.dataset.valor;
  aplicarFiltros();
});

function limpiarBusquedaAlumnos() {
  const search = document.getElementById('filtro-busqueda');
  search.value = '';
  aplicarFiltros();
  search.focus();
}

function limpiarBusquedaYFiltros() {
  document.getElementById('filtro-busqueda').value = '';
  Object.assign(alumnosFiltro, { sede: '', grupo: '', estado: '' });
  aplicarFiltros();
}

function accionesAlumno(a, compact = false) {
  const id = encodeURIComponent(a.id);
  if (compact) {
    return `<button class="jr-tbtn jr-tbtn--outline" type="button" data-alumno-action="editar" data-alumno-id="${id}">${adminIcon("edit")}<span>Editar</span></button>
      <button class="jr-tbtn jr-tbtn--gold" type="button" data-alumno-action="ver" data-alumno-id="${id}">${adminIcon("user")}<span>Ver ficha</span></button>`;
  }
  return `<button class="btn btn-outline" type="button" data-alumno-action="editar" data-alumno-id="${id}">${adminIcon("edit")} Editar</button>
    <button class="btn btn-gold" type="button" data-alumno-action="ver" data-alumno-id="${id}">${adminIcon("user")} Ver ficha</button>`;
}

function renderAlumnos(data) {
  const container = document.getElementById('alumnos-list');
  if (!data.length) {
    container.innerHTML = `<div class="ux-empty"><strong>${alumnosData.length ? 'Ningún alumno coincide' : 'Aún no hay alumnos registrados'}</strong>
      <p>${alumnosData.length ? 'Prueba con otro nombre o quita los filtros.' : 'Registra al primero para empezar.'}</p>
      ${alumnosData.length ? '<button type="button" class="btn btn-outline" onclick="limpiarBusquedaYFiltros()">Quitar búsqueda y filtros</button>' : ''}</div>`;
    return;
  }

  // Vista mobile: cards en lugar de tabla
  const esMobile = window.innerWidth <= 700;

  if (esMobile) {
    container.innerHTML = data.map(a => {
      const est = getAlumnoEstado(a);
      const safeName = escapeAdminHtml(a.full_name || '');
      const safeDoc = a.dni ? `DNI: ${escapeAdminHtml(a.dni)}` : a.codigo_legacy ? `Código: ${escapeAdminHtml(a.codigo_legacy)}` : 'Sin DNI ni código';
      const safeHorario = escapeAdminHtml(horarioCorto(a.horario) || 'Por asignar');
      return `
      <div class="alumno-card">
        <div class="alumno-card-header">
          <div class="alumno-card-identity">
            ${renderAlumnoAvatarHtml(a)}
            <div class="alumno-card-meta">
              <div class="alumno-card-name">${safeName}</div>
              <div class="alumno-card-sub">${safeDoc}</div>
            </div>
          </div>
          <span class="jr-pill ${est.pill}">${est.label}</span>
        </div>
        <div class="alumno-card-row">
          <span class="badge badge-gold">${safeHorario}</span>
          <span style="font-family:var(--font-mono);font-size:.8rem;color:var(--gray)">Vence: ${est.vence}</span>
        </div>
        <div class="alumno-card-actions alumno-actions">${accionesAlumno(a)}</div>
      </div>`;
    }).join('');
  } else {
    container.innerHTML = `
    <div class="jr-table-wrap">
      <table class="jr-table jr-table--md admin-table" aria-label="Directorio de alumnos">
        <thead><tr>
          <th>Alumno</th><th>Sede / Grupo</th><th>Estado</th><th>Vence</th><th>Horario</th><th class="is-right">Acciones</th>
        </tr></thead>
        <tbody>
          ${data.map(a => {
      const est = getAlumnoEstado(a);
      const idEnc = encodeURIComponent(a.id);
      const safeName = escapeAdminHtml(a.full_name || '');
      const safeDoc = a.dni ? `DNI: ${escapeAdminHtml(a.dni)}` : a.codigo_legacy ? `Código: ${escapeAdminHtml(a.codigo_legacy)}` : 'Sin DNI ni código';
      const displaySede = window.adminSedes?.getAlias ? window.adminSedes.getAlias(a.sede) : a.sede;
      const sedeGrupo = [displaySede || 'Sin sede', a.grupo ? `Grupo ${a.grupo}` : null].filter(Boolean).map(escapeAdminHtml).join(' · ');
      const safeHorario = escapeAdminHtml(horarioCorto(a.horario) || 'Por asignar');
      return `
          <tr class="${est.row}">
            <td>
              <div class="jr-cell-person">
                ${renderAlumnoAvatarHtml(a)}
                <div class="jr-cell-person-copy">
                  <button type="button" class="jr-person-link" data-alumno-action="ver" data-alumno-id="${idEnc}">${safeName}</button>
                  <small class="jr-cell-sub">${safeDoc}</small>
                </div>
              </div>
            </td>
            <td><span class="jr-cell-sub" style="color:#334155">${sedeGrupo}</span></td>
            <td><span class="jr-pill ${est.pill}">${est.label}</span></td>
            <td style="font-family:var(--font-mono);font-size:.82rem;white-space:nowrap">${est.vence}</td>
            <td><span class="jr-pill jr-pill--neutral">${safeHorario}</span></td>
            <td class="is-right"><div class="jr-table-actions alumno-actions">${accionesAlumno(a, true)}</div></td>
          </tr>`;
    }).join('')}
        </tbody>
      </table>
    </div>`;
  }
}


const OPTIONAL_STUDENT_COLUMNS = new Set([
  'first_names', 'last_names', 'fecha_nacimiento', 'parent_phone_secondary',
  'notes', 'tarifa_mensual', 'enrollment_amount', 'grupo', 'categoria',
  'turno', 'sede', 'parent_name', 'parent_phone'
]);

function formatInscripcionError(err, stepLabel = 'guardar la inscripción') {
  const code = String(err?.code || '');
  const rawMessage = String(err?.message || '');
  const lower = rawMessage.toLowerCase();

  if (code === '42501' || lower.includes('row-level security') || lower.includes('permission denied')) {
    return `Sin permisos en Supabase (RLS 42501) al ${stepLabel}. Verifica que tu correo esté registrado en private.admin_users.`;
  }
  if (code === '23505') {
    return `Ya existe un alumno registrado con ese mismo DNI o dato único (${stepLabel}).`;
  }
  if (code === '23502') {
    return `Falta un campo obligatorio en la base de datos al ${stepLabel}: ${rawMessage}`;
  }
  if (code === 'PGRST204' || code === '42703') {
    return `Falta una columna en Supabase al ${stepLabel}: ${rawMessage}`;
  }
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('load failed')) {
    return 'Sin conexión con Supabase. Verifica tu internet e inténtalo de nuevo.';
  }
  return `Error al ${stepLabel}: ${rawMessage || 'Error de conexión'}`;
}

function tagInscripcionError(err, stepLabel) {
  const wrapped = err instanceof Error ? err : new Error(err?.message || 'Error de conexión');
  if (err && typeof err === 'object') {
    if (err.code && !wrapped.code) wrapped.code = err.code;
    if (err.details && !wrapped.details) wrapped.details = err.details;
    if (err.hint && !wrapped.hint) wrapped.hint = err.hint;
  }
  wrapped._stepLabel = stepLabel;
  return wrapped;
}

function extractMissingColumnName(err) {
  const msg = String(err?.message || '');
  const match = msg.match(/'([a-z0-9_]+)' column/i) || msg.match(/column "?([a-z0-9_]+)"? of relation/i);
  return match ? match[1] : '';
}

function formatCalendarIsoDate(year, monthOneBased, day) {
  return `${year}-${String(monthOneBased).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

async function rollbackTableRow(table, column, value) {
  try {
    await window.supabaseClient.from(table).delete().eq(column, value);
  } catch (rollbackErr) {
    console.warn(`No se pudo revertir ${table}:`, rollbackErr);
  }
}

async function crearAlumno() {
  window._lastInscripcionError = '';
  window._lastInscripcionResult = null;

  const firstNames = document.getElementById('a-nombres').value.trim();
  const lastNames = document.getElementById('a-apellidos').value.trim();
  const nombre = [firstNames, lastNames].filter(Boolean).join(' ');
  const dni = document.getElementById('a-dni').value.trim();
  const fechaNac = document.getElementById('a-fecha-nacimiento')?.value || null;
  const apoderado = document.getElementById('a-apoderado').value.trim();
  const telefono = document.getElementById('a-telefono').value.trim();
  const telefonoAlternativo = document.getElementById('a-telefono-alternativo').value.trim();
  const observacion = document.getElementById('a-observacion').value.trim();
  const sede = document.getElementById('a-sede')?.value || null;
  const grupo = document.getElementById('a-grupo')?.value || null;
  const categoria = document.getElementById('a-categoria')?.value || null;
  const pagoMes = parseFloat(document.getElementById('a-pago-mes').value) || 0;
  const promotion = window.inscripcionCatalogo?.getPromotion() || null;
  const trainingGroup = window.inscripcionCatalogo?.getGroup() || null;
  const pagoMat = parseFloat(document.getElementById('a-pago-mat').value) || 0;
  const uniformeQuiere = document.getElementById('a-uniforme-quiere')?.value === 'si';
  const uniformeTipo = document.getElementById('a-uniforme-tipo')?.value || 'completo';
  const uniformeColor = document.getElementById('a-uniforme-color')?.value || 'salmon_granate';
  const uniformeTalla = (document.getElementById('a-uniforme-talla')?.value || document.getElementById('a-promo-talla')?.value || '').trim();
  const uniformeNombre = (document.getElementById('a-uniforme-nombre')?.value || '').trim();
  const uniformeNumeroRaw = (document.getElementById('a-uniforme-numero')?.value || '').trim();
  const uniformeNumero = uniformeNumeroRaw ? Math.round(Number(uniformeNumeroRaw)) : null;
  const pagoUni = uniformeQuiere ? (parseFloat(document.getElementById('a-pago-uni').value) || 0) : 0;
  const pagoPrimerMes = parseFloat(document.getElementById('a-pago-primer').value) || 0;
  const totalEsperado = Math.round((pagoMat + pagoUni + pagoPrimerMes) * 100) / 100;
  const pagadoHoyRaw = (document.getElementById('a-pagado-hoy')?.value ?? '').trim();
  const pagadoHoyParsed = pagadoHoyRaw === '' ? totalEsperado : parseFloat(pagadoHoyRaw);
  const deudaNota = (document.getElementById('a-deuda-nota')?.value || '').trim();
  const metodo = document.getElementById('a-metodo').value;
  const horario = document.getElementById('a-horario').value;
  const turno = document.getElementById('a-turno')?.value || null;

  if (!firstNames) {
    const msg = 'Los nombres son obligatorios.';
    window._lastInscripcionError = msg;
    showToast(msg, 'error');
    return false;
  }

  if (!Number.isFinite(pagadoHoyParsed) || pagadoHoyParsed < 0 || pagadoHoyParsed > totalEsperado + 0.01) {
    const msg = `El monto pagado hoy debe estar entre S/ 0.00 y S/ ${totalEsperado.toFixed(2)}.`;
    window._lastInscripcionError = msg;
    showToast(msg, 'error');
    return false;
  }
  const pagadoHoy = Math.min(totalEsperado, Math.round(pagadoHoyParsed * 100) / 100);
  const saldoPendiente = Math.max(0, Math.round((totalEsperado - pagadoHoy) * 100) / 100);

  if (grupo && !trainingGroup) {
    const msg = 'Revisa la sede, los días y el grupo antes de guardar.';
    window._lastInscripcionError = msg;
    showToast(msg, 'error');
    return false;
  }

  try {
      const { data: sessionData, error: sessionErr } = await window.supabaseClient.auth.getSession();
      if (sessionErr || !sessionData?.session) {
          const msg = 'Tu sesión expiró. Vuelve a iniciar sesión para guardar al alumno.';
          window._lastInscripcionError = msg;
          showToast(msg, 'error');
          return false;
      }

      const fechaInicioVal = (document.getElementById('a-fecha-inicio')?.value || '').trim();
      let baseYear;
      let baseMonth; // 1-12
      let baseDay;
      if (/^\d{4}-\d{2}-\d{2}$/.test(fechaInicioVal)) {
          [baseYear, baseMonth, baseDay] = fechaInicioVal.split('-').map(Number);
      } else {
          const now = new Date();
          baseYear = now.getFullYear();
          baseMonth = now.getMonth() + 1;
          baseDay = now.getDate();
      }
      const baseDate = new Date(baseYear, baseMonth - 1, baseDay);

      // Regla del Mes Calendario: Vencimiento siempre es el último día del mes actual.
      const lastDayOfMonth = new Date(baseYear, baseMonth, 0).getDate();
      let fecha_vencimiento_str = formatCalendarIsoDate(baseYear, baseMonth, lastDayOfMonth);
      let fecha_inicio_str = formatCalendarIsoDate(baseYear, baseMonth, baseDay);
      const empieza = fecha_inicio_str; // día en que entrena; el plan puede cubrir otras fechas

      const payload = {
          first_names: firstNames,
          last_names: lastNames || null,
          full_name: nombre,
          dni: dni || null,
          fecha_nacimiento: fechaNac || null,
          horario: horario || null,
          sede: sede || null,
          turno: turno || null,
          grupo: grupo || null,
          categoria: categoria || null,
          is_active: true,
          batido_credits: 0,
          valid_until: fecha_vencimiento_str,
          parent_name: apoderado || null,
          parent_phone: telefono || null,
          parent_phone_secondary: telefonoAlternativo || null,
          notes: observacion || null,
          tarifa_mensual: pagoMes,
          enrollment_amount: pagoMat,
          promotion_id: promotion?.id || null,
          training_group_id: trainingGroup?.id || null
      };

      // Una sola transacción: alumno, credencial, pago (o saldo en student_debts) y uniformes.
      const paymentPayload = {
          matricula: pagoMat,
          training_amount: pagoPrimerMes,
          fecha_inicio: fecha_inicio_str,
          metodo,
          pagado_hoy: pagadoHoy,
          deuda_nota: deudaNota || null
      };
      const uniformPayload = {
          quiere: uniformeQuiere,
          tipo: uniformeTipo,
          color: uniformeColor,
          talla: uniformeTalla || null,
          nombre: uniformeNombre,
          numero: uniformeNumero,
          monto: pagoUni
      };

      let { data: saved, error: saveError } = await window.supabaseClient.rpc('admin_inscribir_alumno', {
          p_student: payload,
          p_payment: paymentPayload,
          p_uniform: uniformPayload
      });

      // Fallback defensivo si la migración SQL nueva aún no se aplicó en el servidor
      if (saveError) {
          const errMsg = String(saveError.message || '').toLowerCase();
          const errCode = String(saveError.code || '');
          const isSchemaMismatch = errCode === '42703' || errCode === 'PGRST204' || errCode === '42883' || errCode === '42P01'
              || errMsg.includes('student_debts') || errMsg.includes('size') || errMsg.includes('does not exist');
          if (isSchemaMismatch) {
              const legacyRes = await window.supabaseClient.rpc('admin_inscribir_alumno', {
                  p_student: payload,
                  p_payment: { matricula: pagoMat, training_amount: pagoPrimerMes, fecha_inicio: fecha_inicio_str, metodo },
                  p_uniform: { quiere: uniformeQuiere, tipo: uniformeTipo, nombre: uniformeNombre, numero: uniformeNumero, monto: pagoUni }
              });
              saved = legacyRes.data;
              saveError = legacyRes.error;
              if (!saveError && (saldoPendiente > 0 || uniformeTalla || uniformeColor === 'ambos')) {
                  showToast('Alumno inscrito en modo compatible. Aplica la migración SQL para guardar talla, ambos modelos y saldo automático.', 'error');
              }
          }
      }

      if (saveError) throw tagInscripcionError(saveError, 'guardar la matrícula completa');
      if (!saved?.student?.id || !saved.code) throw new Error('No se pudo confirmar la matrícula.');
      const nuevo_alumno = saved.student;
      const codigo_qr = saved.code;
      // El alumno ya está inscrito: si esto falla se avisa, sin repetir la inscripción.
      const { data: conInicio, error: inicioError } = await window.supabaseClient.from('students')
        .update({ fecha_inicio: empieza }).eq('id', nuevo_alumno.id).select('id');
      if (inicioError || !conInicio?.length) {
        console.warn('Fecha de inicio:', inicioError);
        showToast('Alumno inscrito, pero no se guardó desde qué día empieza.', 'error');
      }
      fecha_inicio_str = saved.fecha_inicio;
      fecha_vencimiento_str = saved.fecha_vencimiento;
      const uniformeDorsalName = uniformeQuiere ? (uniformeNombre || firstNames.split(' ')[0]) : null;
      const uniformeDorsalNumber = uniformeQuiere ? uniformeNumero : null;

      // Preparar boleta WhatsApp para enlace directo (sin window.open tras awaits)
      const formatterStr = new Intl.DateTimeFormat('es-PE', { month: 'long', year: 'numeric' });
      const mesSiguiente = promotion ? new Date(Number(promotion.training_until.slice(0, 4)), Number(promotion.training_until.slice(5, 7)), 1) : new Date(baseDate.getFullYear(), baseDate.getMonth() + 1, 1);
      let mesSiguienteStr = formatterStr.format(mesSiguiente);
      mesSiguienteStr = mesSiguienteStr.charAt(0).toUpperCase() + mesSiguienteStr.slice(1);

      const finalTotalEsperado = saved.total_esperado != null ? Number(saved.total_esperado) : totalEsperado;
      const finalPagadoHoy = saved.pagado_hoy != null ? Number(saved.pagado_hoy) : pagadoHoy;
      const finalSaldoPendiente = saved.saldo_pendiente != null ? Number(saved.saldo_pendiente) : saldoPendiente;

      const phoneDigits = telefono.replace(/\D/g, '');
      const portalLink = new URL('../portal/', window.location.href);
      portalLink.searchParams.set(dni ? 'dni' : 'code', dni || codigo_qr);
      const portalUrl = portalLink.href;

      const whatsappText = `Hola, te compartimos la boleta de matrícula de *${nombre}* en *JR Stars*.\n*Portal del Jugador:* ${portalUrl}\n¡Bienvenidos a JR Stars!`;

      let whatsappUrl = '';
      if (phoneDigits) {
          const phoneParam = (phoneDigits.length === 9) ? '51' + phoneDigits : phoneDigits;
          whatsappUrl = `https://api.whatsapp.com/send?phone=${phoneParam}&text=${encodeURIComponent(whatsappText)}`;
      }
      window._lastInscripcionResult = {
          studentId: nuevo_alumno.id,
          codigoQr: codigo_qr,
          promotion: saved.plan,
          trainingGroup,
          portalUrl,
          whatsappText,
          nombre,
          firstNames,
          lastNames,
          dni,
          fechaNacimiento: fechaNac,
          apoderado,
          telefono,
          telefonoAlternativo,
          observacion,
          sede,
          sedeAlias: window.adminSedes?.getAlias?.(sede) || '',
          categoria,
          horario,
          turno,
          grupo,
          talla: uniformeTalla || null,
          color: uniformeColor,
          uniforme: {
              quiere: uniformeQuiere,
              tipo: uniformeTipo,
              color: uniformeColor,
              talla: uniformeTalla || null,
              nombre: uniformeDorsalName,
              numero: uniformeDorsalNumber,
              monto: pagoUni
          },
          pagoMat,
          pagoPrimerMes,
          pagoUni,
          pagoMesRegular: pagoMes,
          whatsappUrl,
          totalEsperado: finalTotalEsperado,
          pagadoHoy: finalPagadoHoy,
          saldoPendiente: finalSaldoPendiente,
          deudaNota,
          totalPagado: finalPagadoHoy,
          metodo,
          fechaInicio: fecha_inicio_str,
          fechaVencimiento: fecha_vencimiento_str,
          mesSiguiente: mesSiguienteStr,
          createdAt: new Date().toISOString()
      };
      window.guardarSnapshotMatriculaHistorial?.(window._lastInscripcionResult);

      document.getElementById('a-nombres').value = '';
      document.getElementById('a-apellidos').value = '';
      document.getElementById('a-dni').value = '';
      document.getElementById('a-fecha-nacimiento').value = '';
      document.getElementById('a-apoderado').value = '';
      document.getElementById('a-observacion').value = '';
      if (document.getElementById('a-deuda-nota')) document.getElementById('a-deuda-nota').value = '';
      if (document.getElementById('a-fecha-inicio')) {
          const offset = new Date().getTimezoneOffset();
          const myDate = new Date(new Date().getTime() - (offset*60*1000));
          document.getElementById('a-fecha-inicio').value = myDate.toISOString().split('T')[0];
      }
  } catch (err) {
      console.error(err);
      const readable = formatInscripcionError(err, err?._stepLabel || 'guardar la inscripción');
      window._lastInscripcionError = readable;
      showToast(readable, 'error');
      return false;
  }
  document.getElementById('a-telefono').value = '';
  document.getElementById('a-telefono-alternativo').value = '';
  document.getElementById('a-sede').value = '';
  document.getElementById('a-grupo').value = '';
  document.getElementById('a-categoria').value = '';
  showToast(saldoPendiente > 0
      ? `Alumno inscrito. Abonó S/ ${pagadoHoy.toFixed(2)} (saldo S/ ${saldoPendiente.toFixed(2)}).`
      : (pagoMes > 0 ? 'Alumno inscrito. Cobro registrado.' : 'Alumno inscrito.'));
  loadAlumnos();
  window.loadHistorial?.();
  if (paginaActual === 'stats') loadStats();
  window.refreshAdminNotifications?.();
  return true;
}



function toggleEstadoAlumno(id, nombre, reactivar) {
  window.adminAlumnoUI.confirmarEstado(id, reactivar);
}


async function verQR(studentId, inline = false) {
  try {
    const { data, error } = await window.supabaseClient.from('credentials').select('code').eq('student_id', studentId).eq('is_active', true).limit(1);
    let codeStr = studentId;
    if (!error && data && data.length > 0) {
      codeStr = data[0].code;
    } else if (!error) {
      showToast('Generando nuevo QR...', 'ok');
      const { data: stData, error: stError } = await window.supabaseClient.from('students').select('full_name, valid_until').eq('id', studentId).single();
      if (stError) throw stError;
      const generatedCode = await generate_jrs_code(studentId, stData?.full_name || '', stData?.valid_until);
      const { error: credError } = await window.supabaseClient.from('credentials').insert({student_id: studentId, code: generatedCode, is_active: true});
      if (!credError) codeStr = generatedCode;
    } else {
      console.warn('La credencial no es legible con la política actual; se usará el identificador seguro del alumno.');
    }
    const portalUrl = getPortalCredentialUrl(codeStr);
    const qrImageUrl = window.JrQrLocal.toDataUrl(portalUrl);
    if (!inline) {
      document.getElementById('admin-local-qr')?.remove();
      const dialog=document.createElement('dialog');dialog.id='admin-local-qr';dialog.className='alumno-dialog';
      dialog.innerHTML='<header class="alumno-dialog-header"><h2>Credencial QR</h2><button type="button" class="btn btn-outline" data-close-qr>Cerrar</button></header><div style="padding:20px;text-align:center"><img alt="QR de acceso al portal del jugador" style="display:block;width:min(100%,320px);height:auto;background:white;margin:0 auto 16px"><a class="btn btn-gold" download="jr-stars-qr.svg">Descargar QR</a></div>';
      dialog.querySelector('img').src=qrImageUrl;dialog.querySelector('a').href=qrImageUrl;
      dialog.querySelector('[data-close-qr]').addEventListener('click',()=>dialog.close());
      dialog.addEventListener('close',()=>dialog.remove(),{once:true});
      document.body.appendChild(dialog);dialog.showModal();
    }
    return qrImageUrl;
  } catch {
    showToast('Error al obtener el QR.', 'error');
    return null;
  }
}


// ── MODAL EDITAR ALUMNO ────────────────────────────────────
async function abrirModalEdicion(student_id) {
  let a = Array.isArray(alumnosData)
    ? alumnosData.find(x => String(x.id) === String(student_id))
    : null;
  if (!a && student_id && window.supabaseClient) {
    try {
      const { data, error } = await window.supabaseClient
        .from('students')
        .select('*')
        .eq('id', student_id)
        .maybeSingle();
      if (!error && data) {
        a = data;
        if (!Array.isArray(alumnosData)) alumnosData = [];
        const idx = alumnosData.findIndex(x => String(x.id) === String(data.id));
        if (idx >= 0) alumnosData[idx] = data;
        else alumnosData.push(data);
      }
    } catch (err) {
      console.warn('No se pudo consultar el alumno para edición:', err);
    }
  }
  if (!a) { showToast('Alumno no encontrado en caché. Recarga la lista.', 'error'); return; }

  // Rellenar campos
  document.getElementById('edit-id').value = a.id;
  document.getElementById('edit-first-names').value = a.first_names || (!a.last_names ? a.full_name : '') || '';
  document.getElementById('edit-last-names').value = a.last_names || '';
  document.getElementById('edit-dni').value = a.dni || '';
  document.getElementById('edit-fecha-nacimiento').value = a.fecha_nacimiento || '';
  document.getElementById('edit-parent-name').value = a.parent_name || '';
  document.getElementById('edit-parent-phone').value = a.parent_phone || '';
  document.getElementById('edit-parent-phone-secondary').value = a.parent_phone_secondary || '';
  document.getElementById('edit-notes').value = a.notes || '';
  window.adminSedes.setValue('edit-sede', a.sede || '');
  window.inscripcionCatalogo?.editarGrupo(a);
  // La fecha solo aparece cuando la base ya la guarda.
  document.getElementById('edit-fecha-inicio-campo').hidden = !('fecha_inicio' in a);
  document.getElementById('edit-fecha-inicio').value = a.fecha_inicio || '';
  document.getElementById('edit-categoria').value = a.categoria || '';
  // tarifa_mensual: '' vacío → null (reset a default), número → valor (0 = becado)
  const tarifaRaw = a.tarifa_mensual;
  document.getElementById('edit-tarifa').value = tarifaRaw !== null && tarifaRaw !== undefined ? tarifaRaw : '';
  document.getElementById('edit-codigo-legacy').value = a.codigo_legacy || '';
  document.getElementById('edit-enrollment-amount').value = a.enrollment_amount ?? '';
  document.getElementById('edit-created-at').value = (a.created_at || '').split('T')[0];

  window.adminAlumnoUI.actualizarEstado(a);
  window.adminAlumnoUI.cargarFotoEdicion?.(a);
  document.getElementById('modal-editar-alumno').classList.remove('hidden');
  syncAdminScrollLock();
}

function cerrarModalEdicion() {
  document.getElementById('modal-editar-alumno').classList.add('hidden');
  syncAdminScrollLock();
  window.adminAlumnoUI?.limpiarFotoEdicion?.();
}

function cerrarModalEdicionOutside(event) {
  // Solo cerrar si el click fue en el overlay (no en el modal-box)
  if (event.target === document.getElementById('modal-editar-alumno')) {
    cerrarModalEdicion();
  }
}


async function guardarEdicionAlumno(event) {
  event.preventDefault();

  const id = document.getElementById('edit-id').value;
  if (!id) return;

  const val = (elId) => {
    const el = document.getElementById(elId);
    return el ? el.value.trim() : null;
  };

  const firstNames = val('edit-first-names');
  const lastNames = val('edit-last-names');
  if (!firstNames) {
    showToast('Los nombres son obligatorios', 'error');
    document.getElementById('edit-first-names').focus();
    return;
  }

  const grupoNuevo = window.inscripcionCatalogo?.leerGrupoEditado() ?? {};
  if (grupoNuevo.falta) {
    showToast(`Elige su grupo en ${window.adminSedes?.getAlias?.(val('edit-sede')) || val('edit-sede')}`, 'error');
    document.getElementById('edit-grupo').focus();
    return;
  }

  const payload = {
    first_names: firstNames,
    last_names: lastNames || null,
    full_name: [firstNames, lastNames].filter(Boolean).join(' '),
    dni: val('edit-dni') || null,
    fecha_nacimiento: val('edit-fecha-nacimiento') || null,
    parent_name: val('edit-parent-name') || null,
    parent_phone: val('edit-parent-phone') || null,
    parent_phone_secondary: val('edit-parent-phone-secondary') || null,
    notes: val('edit-notes') || null,
    sede: val('edit-sede') || null,
    ...grupoNuevo, // días, turno y grupo salen siempre del grupo elegido
    categoria: val('edit-categoria') || null
  };

  const tarifaInput = document.getElementById('edit-tarifa').value;
  payload.tarifa_mensual = tarifaInput === '' ? null : parseFloat(tarifaInput);

  payload.codigo_legacy = val('edit-codigo-legacy') || null;
  const enrollmentInput = document.getElementById('edit-enrollment-amount').value;
  payload.enrollment_amount = enrollmentInput === '' ? null : parseFloat(enrollmentInput);

  const createdAtInput = val('edit-created-at');
  if (createdAtInput) payload.created_at = createdAtInput + 'T12:00:00Z';
  if (!document.getElementById('edit-fecha-inicio-campo').hidden) payload.fecha_inicio = val('edit-fecha-inicio') || null;

  if (window.adminAlumnoUI?.validarFotoEdicion && !window.adminAlumnoUI.validarFotoEdicion()) {
    return;
  }

  try {
    const { error } = await window.supabaseClient.from('students').update(payload).eq('id', id);
    if (error) throw error;
    let photoNote = '';
    if (window.adminAlumnoUI?.guardarFotoEdicion) {
      try {
        const photoRes = await window.adminAlumnoUI.guardarFotoEdicion(id);
        if (photoRes?.status === 'missing_rpc') {
          photoNote = ' Datos guardados; aplica la migración SQL para quitar fotos.';
        }
      } catch (photoErr) {
        console.warn('Error guardando foto en edición:', photoErr);
        photoNote = ' Datos guardados, pero no se pudo actualizar la foto.';
      }
    }
    cerrarModalEdicion();
    showToast(photoNote ? `Alumno actualizado.${photoNote}` : 'Alumno actualizado correctamente', photoNote ? 'error' : 'ok');
    await loadAlumnos();
    if (typeof window.refreshAdminNotifications === 'function') window.refreshAdminNotifications();
  } catch (err) {
    console.error(err);
    showToast(`Error: ${err.message || 'Error de conexión'}`, 'error');
  }
}


// Cerrar modal con tecla Escape
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
    const modal = document.getElementById('modal-editar-alumno');
    if (modal && !modal.classList.contains('hidden')) cerrarModalEdicion();
  }
});

// ── CAJA / PAGOS ─────────────────────────────────────────────
let searchDebounce = null;
let chipActivo = 'todos';
let todosPagosData = []; // cache completo de alumnos para Caja
const cajaDebtsByStudent = new Map();
const cajaMonthPaidStudentIds = new Set();

function isCajaPaidThisMonth(a, now = new Date()) {
  if (!a?.valid_until) return false;
  const { year, month } = getAdminLimaParts(now);
  const monthEnd = new Date(year, month, 0);
  const vu = new Date(`${String(a.valid_until).slice(0, 10)}T00:00:00`);
  return !Number.isNaN(vu.getTime()) && vu >= monthEnd;
}

function getCajaDebtRemaining(d) {
  if (!d) return 0;
  if (d.remaining_amount !== undefined && d.remaining_amount !== null) {
    const val = Number(d.remaining_amount);
    return Number.isFinite(val) ? Math.max(0, val) : 0;
  }
  return Math.max(0, Number(d.total_amount || 0) - Number(d.paid_amount || 0));
}

function updateCajaMetrics(list = todosPagosData) {
  const now = new Date();
  const activos = list.filter(a => a.is_active !== false);
  const alDia = activos.filter(a => isCajaPaidThisMonth(a, now)).length;
  const pendientes = Math.max(0, activos.length - alDia);
  const conCreditos = activos.filter(a => Number(a.batido_credits ?? 0) > 0).length;
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(val);
  };
  setVal('caja-total', activos.length);
  setVal('caja-al-dia', alDia);
  setVal('caja-pendientes', pendientes);
  setVal('caja-con-creditos', conCreditos);
}

async function loadCreditos() {
  const container = document.getElementById('creditos-result');
  if (!container) return;

  container.innerHTML = '<div class="esq">Cargando…</div>';

  chipActivo = 'todos';
  document.querySelectorAll('.filtro-chip').forEach(c => c.classList.remove('active'));
  const chipTodos = document.getElementById('chip-todos');
  if (chipTodos) chipTodos.classList.add('active');
  const input = document.getElementById('batidos-nombre-search');
  if (input) input.value = '';
  const sedeSel = document.getElementById('caja-filtro-sede');
  if (sedeSel) sedeSel.value = '';
  actualizarBtnClear();

  try {
    const hoy = new Date();
    const { year, month } = getAdminLimaParts(hoy);
    const monthStartIso = `${year}-${String(month).padStart(2, '0')}-01T00:00:00-05:00`;
    const safeQuery = (promise) => Promise.resolve(promise).catch(err => ({ data: null, error: err }));

    const [res, debtsRes, monthPayRes] = await Promise.all([
      window.supabaseClient.from('students').select('*').order('full_name'),
      safeQuery(window.supabaseClient.from('student_debts').select('*').in('status', ['pendiente', 'parcial'])),
      safeQuery(window.supabaseClient.from('mensualidades').select('student_id, fecha_vencimiento').gte('created_at', monthStartIso)),
      loadAlumnosFotos(),
    ]);
    const { data, error } = res;
    if (error) throw error;

    cajaDebtsByStudent.clear();
    if (!debtsRes?.error && Array.isArray(debtsRes?.data)) {
      debtsRes.data.forEach(d => {
        if (getCajaDebtRemaining(d) <= 0) return;
        const key = String(d.student_id);
        if (!cajaDebtsByStudent.has(key)) cajaDebtsByStudent.set(key, []);
        cajaDebtsByStudent.get(key).push(d);
      });
    }

    cajaMonthPaidStudentIds.clear();
    if (!monthPayRes?.error && Array.isArray(monthPayRes?.data)) {
      monthPayRes.data.forEach(p => {
        if (p?.student_id) cajaMonthPaidStudentIds.add(String(p.student_id));
      });
    }

    todosPagosData = (data || []).map(a => {
      let dias_restantes = null;
      if (a.valid_until) {
        const fv = new Date(`${String(a.valid_until).slice(0, 10)}T12:00:00Z`);
        fv.setMinutes(fv.getMinutes() + fv.getTimezoneOffset());
        dias_restantes = Math.floor((fv - hoy) / (1000 * 60 * 60 * 24));
      }
      return { ...a, dias_restantes };
    });

    updateCajaMetrics(todosPagosData);
    aplicarFiltrosPagos();
  } catch {
    container.innerHTML = '<p style="color:var(--red2);font-family:var(--font-cond);padding:1rem"><svg class="admin-icon" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="../img/admin-icons.svg#error"></use></svg> Error al cargar alumnos.</p>';
  }
}


function onSearchInput() {
  clearTimeout(searchDebounce);
  actualizarBtnClear();
  searchDebounce = setTimeout(() => aplicarFiltrosPagos(), 200);
}

function setChip(chip, ev) {
  chipActivo = chip;
  document.querySelectorAll('.filtro-chip').forEach(c => c.classList.remove('active'));
  const chipEl = document.getElementById(`chip-${chip}`);
  if (chipEl) chipEl.classList.add('active');
  aplicarFiltrosPagos();
}

function aplicarFiltrosPagos() {
  const q = normalizeAdminSearch(document.getElementById('batidos-nombre-search')?.value);
  const sedeFiltro = normalizeAdminSearch(document.getElementById('caja-filtro-sede')?.value);
  const now = new Date();

  let lista = todosPagosData.filter(a => {
    const searchable = normalizeAdminSearch(`${a.full_name || ''} ${a.first_names || ''} ${a.last_names || ''} ${a.dni || ''} ${a.codigo_legacy || ''} ${a.parent_name || ''}`);
    if (q && !searchable.includes(q)) return false;
    if (sedeFiltro && normalizeAdminSearch(a.sede) !== sedeFiltro) return false;

    const paid = isCajaPaidThisMonth(a, now);
    if (chipActivo === 'lxs') return a.horario === 'LXS';
    if (chipActivo === 'lmv') return a.horario === 'LMV';
    if (chipActivo === 'mjs') return a.horario === 'MJS';
    if (chipActivo === 'al-dia') return a.is_active && paid;
    if (chipActivo === 'vencido') return a.is_active && !paid;
    if (chipActivo === 'creditos') return Number(a.batido_credits ?? 0) > 0;
    return true;
  });

  // Ordenar: activos pendientes primero, luego al día, luego inactivos
  lista.sort((a, b) => {
    if (a.is_active !== b.is_active) return a.is_active ? -1 : 1;
    const paidA = isCajaPaidThisMonth(a, now);
    const paidB = isCajaPaidThisMonth(b, now);
    if (paidA !== paidB) return paidA ? 1 : -1;
    return String(a.full_name || '').localeCompare(String(b.full_name || ''), 'es');
  });

  renderListaPagos(lista);
}

function normalizeCajaPhone(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('51')) return digits;
  if (digits.length === 9) return `51${digits}`;
  return '';
}

async function findCajaStudent(id) {
  return todosPagosData.find(x => String(x.id) === String(id))
    || (Array.isArray(alumnosData) ? alumnosData.find(x => String(x.id) === String(id)) : null)
    || (typeof window.getCobranzasCache === 'function' ? window.getCobranzasCache().find(x => String(x.id) === String(id)) : null)
    || (await window.supabaseClient.from('students').select('*').eq('id', id).maybeSingle())?.data
    || null;
}

async function fetchCajaOpenDebts(studentId) {
  if (typeof window.fetchStudentOpenDebts === 'function') {
    const res = await window.fetchStudentOpenDebts(studentId);
    cajaDebtsByStudent.set(String(studentId), res.debts || []);
    return res;
  }
  try {
    const { data, error } = await window.supabaseClient
      .from('student_debts')
      .select('*')
      .eq('student_id', studentId)
      .in('status', ['pendiente', 'parcial'])
      .order('created_at', { ascending: false });
    if (error) return { debts: [], missingTable: true };
    const debts = (data || []).filter(d => getCajaDebtRemaining(d) > 0);
    cajaDebtsByStudent.set(String(studentId), debts);
    return { debts, missingTable: false };
  } catch {
    return { debts: [], missingTable: true };
  }
}

async function notificarDesdeCaja(id) {
  const a = await findCajaStudent(id);
  const phone = normalizeCajaPhone(a?.parent_phone);
  if (!a || !phone) {
    showToast('El apoderado no tiene teléfono válido registrado.', 'error');
    return;
  }

  const now = new Date();
  const { debts } = await fetchCajaOpenDebts(a.id);
  const paidByValidUntil = isCajaPaidThisMonth(a, now);
  const hasMonthPayment = paidByValidUntil || cajaMonthPaidStudentIds.has(String(a.id));

  if (typeof window.sendSmartStudentWhatsApp === 'function') {
    await window.sendSmartStudentWhatsApp(a, debts, {
      fromCaja: true,
      hasCurrentMonthPayment: hasMonthPayment,
      now
    });
    return;
  }

  // Fallback seguro si admin-cobranzas.js no estuviera cargado aún
  const totalDebt = debts.reduce((sum, d) => sum + getCajaDebtRemaining(d), 0);
  const monthName = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', month: 'long' }).format(now);
  let msg;
  let shouldLogHistory = false;
  if (!hasMonthPayment) {
    shouldLogHistory = true;
    msg = `Hola ${a.parent_name || 'apoderado'}. Te recordamos que la mensualidad de ${monthName} de ${a.full_name} está pendiente. El plazo de regularización es de 15 días desde el vencimiento registrado.`;
  } else if (totalDebt > 0) {
    msg = `Hola ${a.parent_name || 'apoderado'}. Confirmamos que la mensualidad de *${monthName}* de *${a.full_name}* ya figura al día. Te recordamos únicamente el saldo pendiente de *S/ ${totalDebt.toFixed(2)}*.`;
  } else {
    msg = `Hola ${a.parent_name || 'apoderado'}. Confirmamos que la mensualidad de *${monthName}* de *${a.full_name}* ya figura *PAGADA*.`;
  }

  window.open(`https://api.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  showToast('Abriendo WhatsApp…');
  if (shouldLogHistory) {
    try {
      await window.supabaseClient.from('historial_notificaciones').insert({
        alumno_id: a.id,
        tipo_aviso: 'WhatsApp',
        mensaje: msg,
      });
    } catch {}
  }
}
window.notificarDesdeCaja = notificarDesdeCaja;
window.notificarAlumnoDesdeCaja = notificarDesdeCaja;

async function verFichaDesdeCaja(id) {
  document.getElementById('pago-overlay')?.remove();
  if (window.adminAlumnoUI && typeof window.adminAlumnoUI.abrir === 'function') {
    await window.adminAlumnoUI.abrir(id);
  } else {
    showToast('La ficha del alumno no está disponible.', 'error');
  }
}
window.verFichaDesdeCaja = verFichaDesdeCaja;

function renderListaPagos(lista) {
  const container = document.getElementById('creditos-result');
  if (!lista.length) {
    container.innerHTML = '<div class="empty-search-state"><div class="empty-icon"><svg class="admin-icon" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="../img/admin-icons.svg#search"></use></svg></div><p>No hay alumnos con ese filtro.</p></div>';
    return;
  }

  const now = new Date();
  const pastCutoff = now.getDate() > 15;

  const rowsHtml = lista.map(a => {
    const id = encodeURIComponent(a.id);
    const safeId = escapeAdminHtml(a.id);
    const safeName = escapeAdminHtml(a.full_name || 'Alumno');
    const tarifaNum = a.tarifa_mensual == null ? 80 : Number(a.tarifa_mensual);
    const tarifaText = tarifaNum === 0 ? 'Becado' : `S/ ${(Number.isFinite(tarifaNum) ? tarifaNum : 80).toFixed(2)}`;
    const creditos = Number(a.batido_credits ?? 0);
    const paid = isCajaPaidThisMonth(a, now) || cajaMonthPaidStudentIds.has(String(a.id));
    const openDebts = cajaDebtsByStudent.get(String(a.id)) || [];
    const totalDebt = openDebts.reduce((sum, d) => sum + getCajaDebtRemaining(d), 0);
    const phone = normalizeCajaPhone(a.parent_phone);
    const displaySede = window.adminSedes?.getAlias ? window.adminSedes.getAlias(a.sede) : a.sede;

    let waBtnLabel = 'Sin teléfono';
    if (phone) {
      if (!paid) waBtnLabel = 'Recordar pago';
      else if (totalDebt > 0) waBtnLabel = `Avisar saldo (S/ ${totalDebt.toFixed(2)})`;
      else waBtnLabel = 'Confirmar al día';
    }

    let rowClass = 'jr-row--ok';
    let pillClass = 'jr-pill--ok';
    let statusLabel = 'Al día';
    if (!a.is_active) {
      rowClass = 'jr-row--inactive';
      pillClass = 'jr-pill--neutral';
      statusLabel = 'Inactivo';
    } else if (!paid) {
      rowClass = pastCutoff ? 'jr-row--mora' : 'jr-row--pending';
      pillClass = pastCutoff ? 'jr-pill--danger' : 'jr-pill--warn';
      statusLabel = pastCutoff ? 'En mora (>15)' : 'Pendiente (1–15)';
    }

    const metaParts = [
      a.dni ? `DNI ${a.dni}` : (a.codigo_legacy ? `Cód. ${a.codigo_legacy}` : 'Sin DNI'),
      displaySede || null,
      a.grupo ? `Grupo ${a.grupo}` : null,
      horarioCorto(a.horario) || null,
    ].filter(Boolean).map(escapeAdminHtml).join(' · ');

    const parentName = escapeAdminHtml(a.parent_name || (phone ? 'Apoderado' : 'Apoderado no registrado'));
    const parentPhoneDisplay = phone ? `+${phone}` : 'Sin teléfono registrado';
    const waBtnClass = phone ? (!paid || totalDebt > 0 ? 'jr-tbtn--wa' : 'jr-tbtn--wa-sent') : 'jr-tbtn--outline';

    return `
    <tr class="${rowClass}">
      <td>
        <div class="jr-cell-person">
          ${renderAlumnoAvatarHtml(a)}
          <div class="jr-cell-person-copy">
            <button type="button" class="jr-person-link" data-caja-action="ver" data-student-id="${id}" data-raw-id="${safeId}">${safeName}</button>
            <small class="jr-cell-sub">${metaParts}</small>
          </div>
        </div>
      </td>
      <td>
        <div class="jr-cell-contact">
          <strong>${parentName}</strong>
          <small>${escapeAdminHtml(parentPhoneDisplay)}</small>
        </div>
      </td>
      <td>
        <div class="jr-cell-stack">
          <span class="jr-pill ${pillClass}">${statusLabel}</span>
          ${totalDebt > 0 ? `<span class="jr-pill jr-pill--danger">Debe S/ ${totalDebt.toFixed(2)}</span>` : ''}
        </div>
      </td>
      <td>
        <div class="jr-cell-stack">
          <strong class="jr-cell-money">${tarifaText}</strong>
          <span class="jr-pill ${creditos > 0 ? 'jr-pill--warn' : 'jr-pill--info'}">${creditos} cr.</span>
        </div>
      </td>
      <td class="is-right">
        <div class="jr-table-actions">
          <button class="jr-tbtn jr-tbtn--gold" type="button" data-caja-action="pagar" data-student-id="${id}" ${a.is_active ? '' : 'disabled'}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><use href="../img/admin-icons.svg#cash"></use></svg>
            <span>Cobrar / Créditos</span>
          </button>
          <button class="jr-tbtn ${waBtnClass}" type="button" data-caja-action="notificar" data-student-id="${id}" ${phone ? '' : 'disabled'}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><use href="../img/admin-icons.svg#message"></use></svg>
            <span>${escapeAdminHtml(waBtnLabel)}</span>
          </button>
          <button class="jr-tbtn jr-tbtn--outline" type="button" data-caja-action="ver" data-student-id="${id}" data-raw-id="${safeId}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><use href="../img/admin-icons.svg#user"></use></svg>
            <span>Perfil</span>
          </button>
        </div>
      </td>
    </tr>`;
  }).join('');

  container.innerHTML = `
    <div class="jr-table-wrap">
      <table class="jr-table jr-table--wide" aria-label="Caja y batidos">
        <thead>
          <tr>
            <th>Alumno / Sede</th>
            <th>Apoderado</th>
            <th>Estado</th>
            <th>Tarifa / Créditos</th>
            <th class="is-right">Acciones</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>`;
}

document.getElementById('creditos-result')?.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-caja-action]');
  if (!btn || btn.disabled) return;
  const id = decodeURIComponent(btn.dataset.studentId);
  const action = btn.dataset.cajaAction;
  if (action === 'pagar') abrirPagoAlumno(id);
  else if (action === 'notificar') notificarDesdeCaja(id);
  else if (action === 'ver') verFichaDesdeCaja(id);
});

// Abre el panel unificado de pago, créditos e historial (disponible desde Caja y Cobranzas)
async function abrirPagoAlumno(id, nombreOpt = '', opts = {}) {
  const a = opts.studentRecord || await findCajaStudent(id);
  if (!a) {
    showToast('No se encontró la información del alumno.', 'error');
    return;
  }
  const nombre = nombreOpt || a.full_name || 'Alumno';
  const creditos = Number(a.batido_credits ?? 0);
  const phone = normalizeCajaPhone(a.parent_phone);
  const displaySede = window.adminSedes?.getAlias ? window.adminSedes.getAlias(a.sede) : a.sede;
  const paidThisMonth = isCajaPaidThisMonth(a, new Date());

  // ── Lógica de tarifa inteligente ──
  const tarifaRaw = a?.tarifa_mensual;
  let tarifa, tarifaLabel, esBecado;
  if (tarifaRaw === 0) {
    tarifa = 0;
    esBecado = true;
    tarifaLabel = '<span class="pago-becado">Becado · S/ 0.00</span>';
  } else if (tarifaRaw == null) {
    tarifa = 80;
    esBecado = false;
    tarifaLabel = 'S/ 80.00 / mes <span class="pago-tarifa-nota">Tarifa por defecto</span>';
  } else {
    tarifa = Number(tarifaRaw);
    esBecado = false;
    tarifaLabel = `S/ ${tarifa.toFixed(2)} / mes`;
  }

  document.getElementById('pago-overlay')?.remove();
  const overlay = document.createElement('div');
  overlay.id = 'pago-overlay';
  overlay.dataset.tarifa = tarifa;
  overlay.dataset.studentId = id;
  overlay.className = 'pago-overlay';
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };

  const safeId = escapeAdminHtml(id);
  const subMeta = [
    displaySede || null,
    a.grupo ? `Grupo ${a.grupo}` : null,
    paidThisMonth ? 'Mes pagado' : 'Mes pendiente',
  ].filter(Boolean).map(escapeAdminHtml).join(' · ');

  overlay.innerHTML = `
    <div class="pago-panel" role="dialog" aria-labelledby="pago-title">
      <div class="pago-header">
        <div class="pago-header-identity">
          ${renderAlumnoAvatarHtml(a)}
          <div>
            <h2 id="pago-title">${escapeAdminHtml(nombre)}</h2>
            <p id="pago-student-name" class="pago-student-name">${subMeta || 'Alumno registrado'}</p>
          </div>
        </div>
        <button class="pago-close" type="button" aria-label="Cerrar ventana de pago" onclick="document.getElementById('pago-overlay').remove()"><svg class="admin-icon" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="../img/admin-icons.svg#close"></use></svg></button>
      </div>

      <div class="pago-quick-links">
        <button type="button" class="btn btn-outline" id="pago-ver-perfil">Ver perfil completo</button>
        <button type="button" class="btn btn-outline" id="pago-notificar-wa" ${phone ? '' : 'disabled'}>${phone ? (paidThisMonth ? 'Confirmar al día' : 'Recordar pago') : 'Sin teléfono'}</button>
      </div>

      <div id="pago-debts-wrap" class="pago-historial" style="margin-top:0;padding-top:.75rem;border-top:0;">
        <h3>Deudas y saldos pendientes</h3>
        <p class="pago-historial-message">Consultando saldos…</p>
      </div>

      <div class="pago-opcion">
        <div class="pago-opcion-icon">${esBecado ? '<svg class="admin-icon" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><use href="../img/admin-icons.svg#school"></use></svg>' : '<svg class="admin-icon" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><use href="../img/admin-icons.svg#cash"></use></svg>'}</div>
        <div class="pago-opcion-info">
          <div class="pago-opcion-titulo">Mensualidad (${paidThisMonth ? 'Al día' : 'Pendiente'})</div>
          <div class="pago-opcion-precio">${tarifaLabel}</div>
        </div>
        <button class="btn btn-gold pago-opcion-btn" type="button" id="pago-cobrar-mes">
          ${esBecado ? 'Renovar gratis' : 'Cobrar mensualidad'}
        </button>
      </div>

      <div class="pago-opcion pago-opcion--credits">
        <div class="pago-opcion-icon"><svg class="admin-icon" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><use href="../img/admin-icons.svg#cup"></use></svg></div>
        <div class="pago-opcion-info">
          <div class="pago-opcion-titulo">Créditos de batidos</div>
          <div class="pago-opcion-precio"><strong id="pago-credit-balance">${creditos}</strong> créditos disponibles</div>
        </div>

        <div class="pago-credits-grid">
          <div class="pago-credit-box">
            <label for="cr-${safeId}">Recargar créditos (+)</label>
            <div class="pago-credit-inputs">
              <input class="input-jr credit-input" type="number" min="1" max="50" value="4" id="cr-${safeId}" aria-label="Cantidad a recargar">
              <input class="input-jr" type="text" id="cr-concept-${safeId}" value="Recarga en caja" placeholder="Motivo" aria-label="Concepto de recarga">
            </div>
            <button class="btn btn-outline pago-opcion-btn" type="button" onclick="recargar('${safeId}')">+ Recargar créditos</button>
          </div>

          <div class="pago-credit-box">
            <label for="cons-preset-${safeId}">Registrar consumo (−)</label>
            <div class="pago-credit-inputs">
              <input class="input-jr credit-input" type="number" min="1" max="20" value="1" id="cons-${safeId}" aria-label="Créditos consumidos">
              <select class="select-jr" id="cons-preset-${safeId}" aria-label="Producto consumido">
                <option value="Batido de fresa">Batido de fresa</option>
                <option value="Batido de plátano">Batido de plátano</option>
                <option value="Agua / Rehidratante">Agua / Rehidratante</option>
                <option value="Snack / Otro">Otro consumo</option>
              </select>
            </div>
            <input class="input-jr" type="text" id="cons-concept-${safeId}" placeholder="Detalle opcional (ej. con avena)" aria-label="Detalle del consumo">
            <button class="btn btn-outline pago-opcion-btn" type="button" onclick="descontarCredito('${safeId}')">− Descontar consumo</button>
          </div>
        </div>
      </div>

      <div id="historial-creditos-wrap" class="pago-historial">
        <h3>Uso y recarga de créditos (en qué y cuándo)</h3>
        <div class="esq esq--mini">Cargando…</div>
      </div>

      <div id="historial-pagos-wrap" class="pago-historial">
        <h3>Historial de pagos</h3>
        <div class="esq esq--mini">Cargando…</div>
      </div>
    </div>`;

  document.body.appendChild(overlay);
  overlay.querySelector('#pago-ver-perfil')?.addEventListener('click', () => verFichaDesdeCaja(id));
  overlay.querySelector('#pago-notificar-wa')?.addEventListener('click', () => notificarDesdeCaja(id));
  overlay.querySelector('#pago-cobrar-mes')?.addEventListener('click', () => {
    pagarMensualidad(id);
  });

  loadCajaDebts(id, a, phone);
  loadHistorialCreditos(id);
  loadHistorialPagos(id);
}
window.abrirPagoAlumno = abrirPagoAlumno;

async function loadCajaDebts(studentId, studentObj, phone) {
  const wrap = document.getElementById('pago-debts-wrap');
  const waBtn = document.getElementById('pago-notificar-wa');
  const { debts, missingTable } = await fetchCajaOpenDebts(studentId);

  if (waBtn && phone) {
    const plan = typeof window.getSmartWhatsAppPlan === 'function'
      ? window.getSmartWhatsAppPlan(studentObj, debts, {
        fromCaja: true,
        hasCurrentMonthPayment: isCajaPaidThisMonth(studentObj) || cajaMonthPaidStudentIds.has(String(studentId))
      })
      : null;
    if (plan?.buttonLabel) waBtn.textContent = plan.buttonLabel;
  }

  if (!wrap) return;
  if (missingTable) {
    wrap.innerHTML = `
      <h3>Deudas y saldos pendientes</h3>
      <p class="pago-historial-message">Aplica la migración SQL para gestionar saldos pendientes aquí.</p>`;
    return;
  }

  const refreshAfterDebtChange = () => {
    loadCajaDebts(studentId, studentObj, phone);
    loadHistorialPagos(studentId);
    if (todosPagosData.length) loadCreditos();
  };

  if (!debts.length) {
    wrap.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:.5rem;flex-wrap:wrap;">
        <h3 style="margin:0;">Deudas y saldos pendientes</h3>
        <button type="button" class="btn btn-outline" id="pago-add-debt-btn" style="padding:.35rem .75rem;min-height:36px;font-size:.82rem;">+ Registrar deuda</button>
      </div>
      <p class="pago-historial-message" style="margin-top:.45rem;">Sin deudas ni saldos pendientes.</p>`;
    wrap.querySelector('#pago-add-debt-btn')?.addEventListener('click', () => {
      window.abrirNuevaDeudaModal?.(studentId, { onSaved: refreshAfterDebtChange });
    });
    return;
  }

  wrap.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:.5rem;flex-wrap:wrap;margin-bottom:.5rem;">
      <h3 style="margin:0;">Deudas y saldos pendientes</h3>
      <button type="button" class="btn btn-outline" id="pago-add-debt-btn" style="padding:.35rem .75rem;min-height:36px;font-size:.82rem;">+ Registrar deuda</button>
    </div>
    <div style="display:grid;gap:.55rem;">
      ${debts.map(d => {
        const total = Number(d.total_amount ?? 0);
        const paid = Number(d.paid_amount ?? 0);
        const rem = getCajaDebtRemaining(d);
        return `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:.75rem;flex-wrap:wrap;padding:.75rem .9rem;background:#fff7ed;border:1px solid #fed7aa;border-radius:12px;">
            <div style="min-width:0;flex:1;">
              <strong style="display:block;color:#0f172a;font-size:.92rem;">${escapeAdminHtml(d.concept || 'Saldo pendiente')}</strong>
              <span style="font-size:.8rem;color:#7c2d12;">Total S/ ${total.toFixed(2)} · Pagado S/ ${paid.toFixed(2)} · <strong>Debe S/ ${rem.toFixed(2)}</strong></span>
              ${d.notes ? `<small style="display:block;color:#64748b;font-size:.76rem;">${escapeAdminHtml(d.notes)}</small>` : ''}
            </div>
            <button type="button" class="btn btn-gold" data-pago-abonar-debt="${escapeAdminHtml(d.id)}" style="padding:.4rem .85rem;min-height:38px;font-size:.85rem;">Abonar / Saldar</button>
          </div>`;
      }).join('')}
    </div>`;

  wrap.querySelector('#pago-add-debt-btn')?.addEventListener('click', () => {
    window.abrirNuevaDeudaModal?.(studentId, { onSaved: refreshAfterDebtChange });
  });
  wrap.querySelectorAll('[data-pago-abonar-debt]').forEach(btn => {
    btn.addEventListener('click', () => {
      const debtObj = debts.find(d => String(d.id) === String(btn.dataset.pagoAbonarDebt));
      if (debtObj && typeof window.abrirAbonoDeudaModal === 'function') {
        window.abrirAbonoDeudaModal(debtObj, { studentRecord: studentObj, onSaved: refreshAfterDebtChange });
      }
    });
  });
}

function actualizarBtnClear() {
  const val = document.getElementById('batidos-nombre-search')?.value || '';
  const btn = document.getElementById('btn-clear-search');
  if (btn) btn.style.display = val ? 'flex' : 'none';
}

function limpiarBusqueda() {
  const input = document.getElementById('batidos-nombre-search');
  const sedeSel = document.getElementById('caja-filtro-sede');
  if (input) input.value = '';
  if (sedeSel) sedeSel.value = '';
  actualizarBtnClear();
  aplicarFiltrosPagos();
}

function cerrarDropdown() {
  const d = document.getElementById('search-dropdown');
  if (d) { d.innerHTML = ''; d.classList.remove('visible'); }
}

function formatCreditTimestamp(iso) {
  if (!iso) return 'Sin fecha';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return String(iso);
  return dt.toLocaleString('es-PE', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

async function fetchStudentCreditHistory(studentId, limit = 30) {
  if (!window.supabaseClient || !studentId) return [];
  const [movRes, canjeRes] = await Promise.all([
    window.supabaseClient
      .from('credit_movements')
      .select('id, delta, movement_type, concept, balance_after, created_at')
      .eq('student_id', studentId)
      .order('created_at', { ascending: false })
      .limit(limit)
      .then(r => r, () => ({ data: null, error: true })),
    window.supabaseClient
      .from('batido_canjes')
      .select('*')
      .eq('student_id', studentId)
      .order('created_at', { ascending: false })
      .limit(limit)
      .then(r => r, () => ({ data: null, error: true })),
  ]);

  const items = [];
  if (!movRes.error && Array.isArray(movRes.data)) {
    movRes.data.forEach(row => {
      items.push({
        concept: row.concept || (row.delta > 0 ? 'Recarga de créditos' : 'Canje en caja'),
        delta: Number(row.delta) || 0,
        balanceAfter: row.balance_after ?? null,
        timestamp: row.created_at ? new Date(row.created_at).getTime() : 0,
        dateLabel: formatCreditTimestamp(row.created_at),
      });
    });
  }
  if (!canjeRes.error && Array.isArray(canjeRes.data)) {
    canjeRes.data.forEach(row => {
      const used = Math.abs(Number(row.credits_used ?? row.cantidad ?? row.cost ?? 1) || 1);
      const name = row.batido_name || row.producto || row.concept || 'Canje de batido';
      const ts = row.created_at ? new Date(row.created_at).getTime() : 0;
      const alreadyListed = items.some(it => it.delta === -used && Math.abs(it.timestamp - ts) < 15000 && it.concept === name);
      if (!alreadyListed) {
        items.push({
          concept: name,
          delta: -used,
          balanceAfter: null,
          timestamp: ts,
          dateLabel: formatCreditTimestamp(row.created_at),
        });
      }
    });
  }

  return items.sort((a, b) => b.timestamp - a.timestamp).slice(0, limit);
}
window.fetchStudentCreditHistory = fetchStudentCreditHistory;

async function loadHistorialCreditos(studentId) {
  const wrap = document.getElementById('historial-creditos-wrap');
  if (!wrap) return;
  try {
    const items = await fetchStudentCreditHistory(studentId, 25);
    if (!items.length) {
      wrap.innerHTML = `
        <h3>Uso y recarga de créditos (en qué y cuándo)</h3>
        <p class="pago-historial-message">Sin recargas ni consumos detallados registrados aún.</p>`;
      return;
    }
    wrap.innerHTML = `
      <h3>Uso y recarga de créditos (en qué y cuándo)</h3>
      <div class="pago-credits-history-list">
        ${items.map(item => `
          <div class="pago-credit-row ${item.delta > 0 ? 'is-in' : 'is-out'}">
            <div>
              <strong>${escapeAdminHtml(item.concept)}</strong>
              <small>${escapeAdminHtml(item.dateLabel)}</small>
            </div>
            <span class="pago-credit-delta">${item.delta > 0 ? '+' : ''}${item.delta} cr.${item.balanceAfter != null ? ` · Saldo: ${item.balanceAfter}` : ''}</span>
          </div>`).join('')}
      </div>`;
  } catch {
    wrap.innerHTML = `
      <h3>Uso y recarga de créditos (en qué y cuándo)</h3>
      <p class="pago-historial-message">No se pudieron cargar los movimientos de créditos.</p>`;
  }
}


async function loadHistorialPagos(student_id) {
  const wrap = document.getElementById('historial-pagos-wrap');
  if (!wrap) return;
  try {
    const { data, error } = await window.supabaseClient.from('mensualidades').select('id, monto, metodo_pago, fecha_vencimiento, created_at').eq('student_id', student_id).order('created_at', { ascending: false }).limit(24);
    if (error) throw error;

    if (!data || !data.length) {
      wrap.innerHTML = `
        <h3>Historial de pagos</h3>
        <p class="pago-historial-message">No hay pagos registrados.</p>`;
      return;
    }
    const tarifaOficial = parseFloat(document.getElementById('pago-overlay')?.dataset?.tarifa ?? 80);

    wrap.innerHTML = `
      <h3>Historial de pagos</h3>
      <div class="pago-historial-list">
        ${data.map(p => {
      const fecha = p.created_at
        ? new Date(p.created_at).toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' })
        : '—';
      
      const pMonto = Number(p.monto ?? 0);
      const isMismatched = pMonto > 0 && Math.abs(pMonto - tarifaOficial) > 0.01;
      const amountStyle = isMismatched ? 'color: var(--red2); font-weight: bold;' : '';
      
      const monto = pMonto === 0
        ? '<span class="pago-becado">Becado</span>'
        : `<span class="pago-historial-monto" style="${amountStyle}">S/ ${pMonto.toFixed(2)}</span>`;
      
      const metodo = p.metodo_pago || '—';
      return `<div class="pago-historial-row">
            <span class="pago-historial-fecha">${fecha}</span>
            ${monto}
            <span class="pago-historial-metodo">${escapeAdminHtml(metodo)}</span>
          </div>`;
    }).join('')}
      </div>`;
  } catch {
    wrap.innerHTML = `
      <h3>Historial de pagos</h3>
      <p class="pago-historial-message">Error al cargar historial.</p>`;
  }
}



async function pagarMensualidad(id) {
  const overlay = document.getElementById('pago-overlay');
  const tarifa = parseFloat(overlay?.dataset?.tarifa ?? 80);
  const esBecado = tarifa === 0;

  try {
    const { data: res_alumno, error: err_alumno } = await window.supabaseClient.from('students').select('id, valid_until, created_at, full_name, parent_phone').eq('id', id).single();
    if (err_alumno || !res_alumno) { showToast('Alumno no encontrado', 'error'); return; }

    const todayISO = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const anchorStr = res_alumno.valid_until || (res_alumno.created_at ? new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(res_alumno.created_at)) : todayISO);
    const baseDate = new Date(anchorStr+'T12:00:00Z');
    const formatter = new Intl.DateTimeFormat('es-PE',{timeZone:'UTC',month:'long',year:'numeric'});
    
    // Generar modal
    const modalId = 'modal-pago-meses';
    document.getElementById(modalId)?.remove();
    
    const html = `
      <dialog id="${modalId}" class="alumno-dialog" style="display:block; z-index:99999;">
        <header class="alumno-dialog-header">
          <div>
            <p class="ficha-eyebrow">Mensualidad · ${escapeAdminHtml(res_alumno.full_name)}</p>
            <h2 id="cobro-modal-title">Registrar Cobro</h2>
          </div>
          <button type="button" class="alumno-dialog-close" id="cobro-btn-close" aria-label="Cerrar"><svg class="admin-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="../img/admin-icons.svg#close"></use></svg></button>
        </header>
        
        <div class="alumno-dialog-content" style="display:flex; flex-direction:column; gap:1.25rem;">
          
          <div style="display:grid; grid-template-columns: 1fr 1fr; gap:1rem;">
            <div class="form-group" style="margin:0;">
              <label class="form-label" style="margin-bottom:0.4rem;">Meses a pagar</label>
              <div style="display:flex; align-items:center; gap:0.4rem;">
                <button type="button" id="cobro-btn-minus" class="btn btn-outline" style="min-width:44px; padding:0; height:46px; font-size:1.2rem;">-</button>
                <input type="text" id="cobro-qty" class="input-jr" value="1" readonly style="text-align:center; height:46px; font-weight:bold; font-size:1.1rem; flex:1; pointer-events:none; background:#f8fafc; border-color:#e2e8f0; color:#0f172a;">
                <button type="button" id="cobro-btn-plus" class="btn btn-outline" style="min-width:44px; padding:0; height:46px; font-size:1.2rem;">+</button>
              </div>
            </div>
            
            <div class="form-group" style="margin:0;">
              <label class="form-label" style="margin-bottom:0.4rem;">Total a cobrar (S/)</label>
              <input type="number" id="cobro-total-input" class="input-jr" value="${tarifa.toFixed(2)}" step="0.1" style="height:46px; font-size:1.25rem; font-weight:800; color:#da1212; text-align:right;" ${esBecado ? 'disabled' : ''}>
            </div>
          </div>
          
          <div id="cobro-warning" style="display:none; color:#b45309; font-size:0.85rem; padding:0.6rem 0.8rem; background:#fffbeb; border:1px solid #fde68a; border-radius:8px; margin-top:-0.5rem;">
            ⚠️ Monto modificado (Tarifa base: S/ <span id="cobro-tarifa-esperada"></span>)
          </div>

          <div class="form-group" style="margin:0;">
            <label class="form-label" style="margin-bottom:0.4rem;">Período cubierto</label>
            <div id="cobro-lista-meses" style="font-size:0.9rem; color:#475569; padding:0.85rem; background:#f8fafc; border:1px solid #e2e8f0; border-radius:12px; line-height:1.5;"></div>
          </div>

          ${!esBecado ? `
          <div class="form-group" style="margin:0;">
            <label class="form-label" style="margin-bottom:0.4rem;">Método de Pago</label>
            <select class="select-jr" id="cobro-metodo" style="height:46px;">
              <option value="Efectivo">Efectivo</option>
              <option value="Yape">Yape</option>
              <option value="Plin">Plin</option>
              <option value="Transferencia">Transferencia</option>
            </select>
          </div>
          ` : ''}
          
        </div>
        
        <footer class="alumno-dialog-footer">
          <button type="button" class="btn btn-outline" id="cobro-btn-cancel">Cancelar</button>
          <button type="button" class="btn btn-red" id="cobro-btn-confirm" style="flex:1; font-size:1.1rem;">Confirmar Pago</button>
        </footer>
      </dialog>
      <div id="${modalId}-backdrop" style="position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.8);z-index:99998;"></div>
    `;
    
    document.body.insertAdjacentHTML('beforeend', html);
    
    let qty = 1;
    let endDates = [];
    const inputTotal = document.getElementById('cobro-total-input');
    const warning = document.getElementById('cobro-warning');
    const lblEsperada = document.getElementById('cobro-tarifa-esperada');
    
    // updateUI acts in two modes: fromQty (user clicked +/-) or fromInput (user typed a manual total)
    const updateUI = (fromQty = false) => {
      if (fromQty && !esBecado) {
        inputTotal.value = (qty * tarifa).toFixed(2);
      }
      
      let currentTotal = parseFloat(inputTotal.value);
      if (isNaN(currentTotal)) currentTotal = 0;
      
      const expectedTotal = qty * tarifa;
      
      if (!esBecado && Math.abs(currentTotal - expectedTotal) > 0.01) {
        lblEsperada.textContent = expectedTotal.toFixed(2);
        warning.style.display = 'block';
      } else {
        warning.style.display = 'none';
      }

      const qtyEl = document.getElementById('cobro-qty');
      if (qtyEl) qtyEl.value = String(qty);
      const wrapMeses = document.getElementById('cobro-lista-meses');
      wrapMeses.innerHTML = '';
      let tempDate = new Date(baseDate);
      endDates = [];
      
      let names = [];
      for(let i=0; i<qty; i++) {
        const wantedDay=tempDate.getUTCDate();
        tempDate.setUTCDate(1);tempDate.setUTCMonth(tempDate.getUTCMonth()+1);
        const monthEnd=new Date(Date.UTC(tempDate.getUTCFullYear(),tempDate.getUTCMonth()+1,0)).getUTCDate();
        tempDate.setUTCDate(Math.min(wantedDay,monthEnd));
        let monthName = formatter.format(tempDate);
        names.push(monthName.charAt(0).toUpperCase() + monthName.slice(1));
        endDates.push(new Date(tempDate));
      }
      wrapMeses.textContent = names.join(', ');
    };
    
    inputTotal.addEventListener('input', () => updateUI(false));
    const closeFn = () => {
      document.getElementById(modalId).remove();
      document.getElementById(`${modalId}-backdrop`).remove();
    };
    
    document.getElementById('cobro-btn-minus').onclick = () => { if(qty > 1) { qty--; updateUI(true); } };
    document.getElementById('cobro-btn-plus').onclick = () => { if(qty < 12) { qty++; updateUI(true); } };
    document.getElementById('cobro-btn-close').onclick = closeFn;
    document.getElementById('cobro-btn-cancel').onclick = closeFn;
    
    const monthlyPendingKey='jr_monthly_pending_'+id;
    let monthlyPending=null;
    try { monthlyPending=JSON.parse(sessionStorage.getItem(monthlyPendingKey)||'null'); } catch {}
    if(monthlyPending && (monthlyPending.p_student_id!==id || !monthlyPending.p_request_id)) monthlyPending=null;
    if(monthlyPending) {
      qty=monthlyPending.p_months;inputTotal.value=Number(monthlyPending.p_total).toFixed(2);
      const methodControl=document.getElementById('cobro-metodo');if(methodControl) methodControl.value=monthlyPending.p_method;
      updateUI(false);
    }
    document.getElementById('cobro-btn-confirm').onclick = async () => {
      if(document.getElementById('cobro-btn-confirm').disabled) return;
      const btn = document.getElementById('cobro-btn-confirm');
      btn.disabled = true;
      btn.textContent = 'Procesando...';
      
      if(!monthlyPending) {
        const total=esBecado?0:Number(inputTotal.value);
        if(!Number.isFinite(total)||total<0||Math.abs(total*100-Math.round(total*100))>0.00001) {showToast('Ingresa un importe válido con dos decimales.','error');btn.disabled=false;btn.textContent='Confirmar Pago';return;}
        monthlyPending={p_student_id:id,p_months:qty,p_total:total,p_method:esBecado?'Becado':document.getElementById('cobro-metodo').value,p_expected_valid_until:res_alumno.valid_until||null,p_request_id:crypto.randomUUID()};
        try {sessionStorage.setItem(monthlyPendingKey,JSON.stringify(monthlyPending));}catch {monthlyPending=null;btn.disabled=false;btn.textContent='Confirmar Pago';showToast('Activa el almacenamiento de la pestaña antes de cobrar.','error');return;}
      }
      [inputTotal,document.getElementById('cobro-metodo'),document.getElementById('cobro-btn-minus'),document.getElementById('cobro-btn-plus')].forEach(el=>{if(el)el.disabled=true;});
      const currentTotal=monthlyPending.p_total;
      qty=monthlyPending.p_months;
      let finalDate;
      let paymentConfirmed=false;
      try {
        const {data:payment,error}=await window.supabaseClient.rpc('admin_registrar_mensualidad',monthlyPending);
        if(error) throw error;
        if(!payment?.valid_until||Number(payment.months)!==qty) throw new Error('No se confirmó el cobro. Reintenta con los mismos datos.');
        paymentConfirmed=true;
        finalDate=new Date(payment.valid_until+'T12:00:00Z');
        try {sessionStorage.removeItem(monthlyPendingKey);}catch{}
        monthlyPending=null;
        const phone = String(res_alumno.parent_phone || '').replace(/\D/g, '');
        const phoneParam = (phone.length === 9) ? '51' + phone : phone;
        
        const formatterStr = new Intl.DateTimeFormat('es-PE', { month: 'long', year: 'numeric' });
        const monthNames = endDates.map(d => {
            let m = formatterStr.format(d);
            return m.charAt(0).toUpperCase() + m.slice(1);
        });
        
        let msg = `¡Hola! Confirmamos el pago de mensualidad en la academia *JR Stars*.\n\n`;
        msg += `• *Alumno:* ${res_alumno.full_name}\n`;
        msg += `• *Meses cubiertos:* ${monthNames.join(', ')}\n`;
        msg += `• *Monto cobrado:* S/ ${currentTotal.toFixed(2)}\n`;
        
        let fvStr = formatterStr.format(finalDate);
        fvStr = fvStr.charAt(0).toUpperCase() + fvStr.slice(1);
        msg += `• *Próximo vencimiento:* ${fvStr}\n\n`;
        msg += `¡Gracias por ser parte de la familia JR Stars!`;
        
        const whatsappLink = `https://api.whatsapp.com/send?phone=${phoneParam}&text=${encodeURIComponent(msg)}`;
        
        document.getElementById(modalId).innerHTML = `
          <div style="padding:40px 20px; text-align:center;">
            <svg class="admin-icon" viewBox="0 0 24 24" fill="none" stroke="#00ff88" stroke-width="2" style="width:60px;height:60px;margin-bottom:15px;"><use href="../img/admin-icons.svg#check"></use></svg>
            <h2 style="color:white; margin-bottom:10px; font-family:var(--font-cond);">¡Cobro Registrado!</h2>
            <p style="color:var(--gray); margin-bottom:25px; font-size:0.95rem;">Se cobraron <strong>S/ ${currentTotal.toFixed(2)}</strong> por ${qty} mes(es).</p>
            
            ${phone ? `<a href="${whatsappLink}" target="_blank" rel="noopener noreferrer" class="btn btn-gold" style="display:flex; justify-content:center; gap:10px; margin-bottom:15px; text-decoration:none;"><svg class="admin-icon" viewBox="0 0 24 24"><use href="../img/admin-icons.svg#phone"></use></svg> Enviar Recibo por WhatsApp</a>` : `<p style="color:var(--red2); font-size:0.8rem; margin-bottom:15px;">El apoderado no tiene celular registrado.</p>`}
            
            <button type="button" class="btn btn-outline" style="width:100%;" id="cobro-btn-finalizar">Finalizar y Cerrar</button>
          </div>
        `;
        
        document.getElementById('cobro-btn-finalizar').onclick = () => {
          closeFn();
          document.getElementById('pago-overlay')?.remove();
          loadAlumnos();
          if (document.getElementById('page-batidos')?.classList.contains('active') || todosPagosData.length) {
            loadCreditos();
          }
          if (typeof window.loadCobranzas === 'function' && document.getElementById('page-cobranzas')?.classList.contains('active')) {
            window.loadCobranzas();
          } else {
            window.refreshCobranzasNavState?.();
          }
        };
      } catch (e) {
        console.error(e);
        if(paymentConfirmed){btn.disabled=true;btn.textContent='Cobro guardado';showToast('El cobro está guardado. Actualiza el historial para consultar el recibo.');return;}
        showToast(e.message || 'No se confirmó el cobro. Reintenta para consultar el mismo registro.', 'error');
        btn.disabled = false;
        btn.textContent = 'Procesar Pago';
      }
    };
    
    updateUI();
  } catch(e) {
    console.error(e);
    showToast('Error de conexión', 'error');
  }
}



async function recordCreditMovement(studentId, delta, movementType, concept, balanceAfter) {
  try {
    await window.supabaseClient.from('credit_movements').insert({
      student_id: studentId,
      delta,
      movement_type: movementType,
      concept,
      balance_after: balanceAfter,
    });
  } catch {
    /* Si la tabla credit_movements aún no se aplicó en Supabase, el saldo igual se actualiza. */
  }
}

function syncCachedStudentCredits(id, newBalance) {
  const updateList = (arr) => {
    if (!Array.isArray(arr)) return;
    const item = arr.find(x => String(x.id) === String(id));
    if (item) item.batido_credits = newBalance;
  };
  updateList(todosPagosData);
  updateList(alumnosData);
  updateList(window.getCobranzasCache?.());

  const balEl = document.getElementById('pago-credit-balance');
  if (balEl) balEl.textContent = String(newBalance);
}

async function ajustarCreditoAtomico(studentId, delta, movementType, concept) {
  try {
    const {data,error} = await window.supabaseClient.rpc('admin_ajustar_credito', {
      p_student_id:studentId,p_delta:delta,p_movement_type:movementType,p_concept:concept
    });
    if (error) return {ok:false,errorMessage:error.message || 'No se pudieron actualizar los créditos.'};
    if (!data || !Number.isInteger(Number(data.balance)) || Number(data.balance)<0) {
      return {ok:false,errorMessage:'El servidor no confirmó el saldo. Actualiza antes de volver a intentar.'};
    }
    return {ok:true,balance:Number(data.balance),full_name:data.full_name || ''};
  } catch {
    return {ok:false,errorMessage:'No se confirmó la operación. Revisa el historial antes de volver a intentar.'};
  }
}
const adminCreditOperations = new Set();

async function recargar(id) {
  const operationKey = String(id);
  if (adminCreditOperations.has(operationKey)) return;
  adminCreditOperations.add(operationKey);
  try {
  const rawQuantity = document.getElementById(`cr-${id}`)?.value;
  const cantidad = rawQuantity == null || rawQuantity === '' ? 4 : Number(rawQuantity);
  if (!Number.isInteger(cantidad) || cantidad<1 || cantidad>10000) { showToast('Ingresa una cantidad entera entre 1 y 10000.', 'error'); return; }
  const concept = (document.getElementById(`cr-concept-${id}`)?.value || '').trim() || 'Recarga en caja';

  const atomic = await ajustarCreditoAtomico(id, cantidad, 'recarga', concept);
  if (!atomic.ok) {
    showToast(atomic.errorMessage, 'error');
    return;
  }

  let nuevo = atomic.balance;
  let fullName = atomic.full_name || '';



  syncCachedStudentCredits(id, nuevo);
  showToast(`${fullName || 'Alumno'}: +${cantidad} cr. (Saldo: ${nuevo})`);
  loadHistorialCreditos(id);
  if (todosPagosData.length) {
    updateCajaMetrics(todosPagosData);
    aplicarFiltrosPagos();
  }
  } finally { adminCreditOperations.delete(operationKey); }
}

async function descontarCredito(id) {
  const operationKey = String(id);
  if (adminCreditOperations.has(operationKey)) return;
  adminCreditOperations.add(operationKey);
  try {
  const rawQuantity = document.getElementById(`cons-${id}`)?.value;
  const cantidad = rawQuantity == null || rawQuantity === '' ? 1 : Number(rawQuantity);
  if (!Number.isInteger(cantidad) || cantidad<1 || cantidad>10000) { showToast('Ingresa una cantidad entera entre 1 y 10000.', 'error'); return; }
  const preset = (document.getElementById(`cons-preset-${id}`)?.value || '').trim();
  const detail = (document.getElementById(`cons-concept-${id}`)?.value || '').trim();
  const concept = [preset || 'Consumo en caja', detail].filter(Boolean).join(' · ');

  const atomic = await ajustarCreditoAtomico(id, -cantidad, 'canje', concept);
  if (!atomic.ok) {
    showToast(atomic.errorMessage, 'error');
    return;
  }

  let nuevo = atomic.balance;
  let fullName = atomic.full_name || '';



  syncCachedStudentCredits(id, nuevo);
  showToast(`${fullName || 'Alumno'}: −${cantidad} cr. por ${concept}`);
  const detailInput = document.getElementById(`cons-concept-${id}`);
  if (detailInput) detailInput.value = '';
  loadHistorialCreditos(id);
  if (todosPagosData.length) {
    updateCajaMetrics(todosPagosData);
    aplicarFiltrosPagos();
  }
  } finally { adminCreditOperations.delete(operationKey); }
}
window.descontarCredito = descontarCredito;


// Cerrar dropdown al click fuera
document.addEventListener('click', (e) => {
  if (!e.target.closest('.search-autocomplete-wrap')) cerrarDropdown();
});



const ADMIN_NOTIF_SEEN_KEY = 'jr_admin_notif_seen_v1';
const adminNotifState = {
  hoy: [],
  manana: [],
  pendingPre: 0,
  signature: '',
  loaded: false
};

function getNotifWaUrl(student) {
  const firstPhone = String(student?.parent_phone || '').split(/[,/;]/)[0];
  const digits = firstPhone.replace(/\D/g, '');
  if (digits.length < 9) return '';
  const phone = digits.length === 9 ? `51${digits}` : digits;
  const firstName = String(student?.full_name || '').trim().split(/\s+/)[0] || 'campeón';
  const msg = `¡Hola! Desde *Academia JR Stars* enviamos un saludo muy especial de cumpleaños para *${firstName}*. ¡Que sigan los goles y alegrías en cancha!`;
  return `https://api.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(msg)}`;
}

function buildNotifCalendarData(student) {
  const parts = student?.eventDateParts || getAdminLimaParts(new Date());
  const yyyymmdd = `${parts.year}${String(parts.month).padStart(2, '0')}${String(parts.day).padStart(2, '0')}`;
  const nombre = String(student?.full_name || 'Alumno').trim();
  const sedeLabel = student?.sede ? (window.adminSedes?.getAlias?.(student.sede) || student.sede) : '';
  const title = `Cumpleaños JR Stars: ${nombre}`;
  const location = sedeLabel ? `Academia JR Stars - ${sedeLabel}` : 'Academia JR Stars - Cajamarca';
  const detailsLines = [`Alumno: ${nombre}`];
  if (sedeLabel) detailsLines.push(`Sede: ${sedeLabel}`);
  detailsLines.push('Panel Admin: https://academiajrstars.com/admin/');
  const details = detailsLines.join('\n');

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: title,
    dates: `${yyyymmdd}T140000Z/${yyyymmdd}T143000Z`,
    ctz: 'America/Lima',
    details,
    location,
    recur: 'RRULE:FREQ=YEARLY'
  });

  return {
    yyyymmdd,
    title,
    location,
    details,
    googleUrl: `https://calendar.google.com/calendar/render?${params.toString()}`
  };
}

function escapeIcsText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function foldIcsLine(line) {
  const str = String(line ?? '');
  const encoder = typeof TextEncoder === 'function' ? new TextEncoder() : null;
  const byteLen = (s) => (encoder ? encoder.encode(s).length : unescape(encodeURIComponent(s)).length);
  if (byteLen(str) <= 75) return str;

  const chunks = [];
  let current = '';
  let currentBytes = 0;

  for (const ch of str) {
    const chBytes = byteLen(ch);
    if (currentBytes + chBytes > 75 && current) {
      chunks.push(current);
      current = ` ${ch}`;
      currentBytes = 1 + chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current) chunks.push(current);
  return chunks.join('\r\n');
}

function downloadNotifBirthdayIcs(student) {
  if (!student) return;
  const cal = buildNotifCalendarData(student);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const uid = `cumple-${String(student.id || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '')}-${cal.yyyymmdd}@academiajrstars.com`;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Academia JR Stars//Notificaciones//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${cal.yyyymmdd}T140000Z`,
    `DTEND:${cal.yyyymmdd}T143000Z`,
    'RRULE:FREQ=YEARLY',
    `SUMMARY:${escapeIcsText(cal.title)}`,
    `LOCATION:${escapeIcsText(cal.location)}`,
    `DESCRIPTION:${escapeIcsText(cal.details)}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT30M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcsText(cal.title)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR'
  ];
  const blob = new Blob([`${lines.map(foldIcsLine).join('\r\n')}\r\n`], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const slug = String(student.full_name || 'alumno')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'alumno';
  const a = document.createElement('a');
  a.href = url;
  a.download = `cumpleanos-${slug}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  if (typeof showToast === 'function') {
    showToast('Archivo de calendario (.ics) descargado. Ábrelo para agendarlo.');
  }
}

function computeNotifSignature() {
  const lima = getAdminLimaParts();
  const dateKey = `${lima.year}-${String(lima.month).padStart(2, '0')}-${String(lima.day).padStart(2, '0')}`;
  const hoyIds = adminNotifState.hoy.map(s => s.id).join(',');
  const manIds = adminNotifState.manana.map(s => s.id).join(',');
  return `${dateKey}|h:${hoyIds}|m:${manIds}|p:${adminNotifState.pendingPre}|a:${(adminNotifState.attendanceAlerts || []).map(a => a.id).join(',')}${window.pwaActualizar?.hayNueva() ? '|v' : ''}`;
}

function renderNotifBadge() {
  const btn = document.getElementById('topbar-notif-btn');
  const badge = document.getElementById('topbar-notif-badge');
  if (!btn || !badge) return;
  const total = adminNotifState.hoy.length + adminNotifState.manana.length + (adminNotifState.pendingPre || 0) + (adminNotifState.attendanceAlerts || []).length + (window.pwaActualizar?.hayNueva() ? 1 : 0);
  adminNotifState.signature = computeNotifSignature();
  let seen = false;
  try {
    seen = localStorage.getItem(ADMIN_NOTIF_SEEN_KEY) === adminNotifState.signature;
  } catch {}
  const unread = total > 0 && !seen;
  badge.textContent = total > 99 ? '99+' : String(total);
  badge.hidden = !unread;
  btn.classList.toggle('has-unread', unread);
  btn.setAttribute('aria-label', total > 0 ? `Notificaciones (${total} pendientes)` : 'Notificaciones');
}

function renderNotifBirthdayRow(student, badgeText, rowClass, showWa) {
  const waUrl = showWa ? getNotifWaUrl(student) : '';
  const cal = buildNotifCalendarData(student);
  const ageText = student.turningAge ? `Cumple ${student.turningAge} años` : 'Cumpleaños';
  const sedeLabel = student.sede ? (window.adminSedes?.getAlias?.(student.sede) || student.sede) : '';
  const sedeText = sedeLabel ? ` · ${escapeAdminHtml(sedeLabel)}` : '';
  return `
    <article class="notif-item ${rowClass}">
      <div class="notif-item-info">
        <strong>${escapeAdminHtml(student.full_name || 'Alumno')}</strong>
        <span class="notif-item-meta">${escapeAdminHtml(badgeText)} · ${escapeAdminHtml(ageText)}${sedeText}</span>
      </div>
      <div class="notif-item-actions">
        <a class="btn notif-cal-btn" href="${escapeAdminHtml(cal.googleUrl)}" target="_blank" rel="noopener noreferrer">${adminIcon('calendar')} Agendar</a>
        <button type="button" class="btn btn-outline notif-ics-btn" data-notif-ics="${escapeAdminHtml(student.id)}" title="Descargar archivo para calendario de iPhone o Outlook">${adminIcon('download')} .ics</button>
        <button type="button" class="btn btn-outline" data-notif-student="${escapeAdminHtml(student.id)}">Ver ficha</button>
        ${waUrl ? `<a class="btn notif-wa-btn" href="${escapeAdminHtml(waUrl)}" target="_blank" rel="noopener noreferrer">${adminIcon('message')} Saludar</a>` : ''}
      </div>
    </article>`;
}

function renderNotifModalBody() {
  const container = document.getElementById('notif-modal-content');
  if (!container) return;
  const nueva = window.pwaActualizar?.hayNueva() ? `<section class="notif-group"><h3 class="notif-group-title">Actualización</h3><article class="notif-item is-pending"><div class="notif-item-info"><strong>Hay una versión nueva de la app</strong></div><div class="notif-item-actions"><button type="button" class="btn" data-pwa-actualizar>Actualizar</button></div></article></section>` : '';
  if (!adminNotifState.loaded) {
    container.innerHTML = `${nueva}<div class="esq esq--mini">Cargando…</div>`;
    return;
  }

  const sections = nueva ? [nueva] : [];
  if (adminNotifState.attendanceError) sections.push('<p class="notif-empty">No se pudieron cargar los avisos de asistencia. Pulsa actualizar para reintentar.</p>');
  if (adminNotifState.attendanceAlerts?.length) {
    sections.push(`<section class="notif-group"><h3 class="notif-group-title">Asistencias con pago pendiente</h3>${adminNotifState.attendanceAlerts.map(a => `<article class="notif-item is-pending"><div class="notif-item-info"><strong>${escapeAdminHtml(a.full_name)}</strong><span class="notif-item-meta">Asistió el ${escapeAdminHtml(a.attendance_date)} · ${Number(a.overdue_days)} días desde el vencimiento${a.sede ? ` · ${escapeAdminHtml(a.sede)}` : ''}</span></div><div class="notif-item-actions"><button type="button" class="btn btn-outline" data-notif-student="${escapeAdminHtml(a.student_id)}">Ver ficha</button><button type="button" class="btn" data-attendance-reviewed="${escapeAdminHtml(a.id)}">Revisado</button></div></article>`).join('')}</section>`);
  }
  if (adminNotifState.pendingPre > 0) {
    const count = adminNotifState.pendingPre;
    sections.push(`
      <section class="notif-group">
        <h3 class="notif-group-title">Solicitudes de pre-inscripción</h3>
        <article class="notif-item is-pending">
          <div class="notif-item-info">
            <strong>${count} ${count === 1 ? 'solicitud pendiente' : 'solicitudes pendientes'} por revisar</strong>
            <span class="notif-item-meta">Revisa el DNI adjunto y completa la matrícula en un clic.</span>
          </div>
          <div class="notif-item-actions">
            <button type="button" class="btn btn-gold" data-notif-goto="preinscripciones">Ir a Solicitudes</button>
          </div>
        </article>
      </section>`);
  }

  if (adminNotifState.hoy.length > 0) {
    sections.push(`
      <section class="notif-group">
        <h3 class="notif-group-title">Cumpleaños de hoy</h3>
        ${adminNotifState.hoy.map(s => renderNotifBirthdayRow(s, 'Hoy', 'is-today', true)).join('')}
      </section>`);
  }

  if (adminNotifState.manana.length > 0) {
    sections.push(`
      <section class="notif-group">
        <h3 class="notif-group-title">Cumpleaños de mañana</h3>
        ${adminNotifState.manana.map(s => renderNotifBirthdayRow(s, 'Mañana', 'is-tomorrow', false)).join('')}
      </section>`);
  }

  if (!sections.length) {
    container.innerHTML = '<p class="notif-empty">No hay avisos pendientes.</p>';
    return;
  }
  container.innerHTML = sections.join('');
}

let adminNotificationsLoading = false;
async function refreshAdminNotifications() {
  if (!window.supabaseClient || adminNotificationsLoading) return;
  adminNotificationsLoading = true;
  try {
    const [studentsRes, preRes, attendanceRes] = await Promise.all([
      window.supabaseClient
        .from('students')
        .select('id, full_name, fecha_nacimiento, parent_phone, sede')
        .eq('is_active', true)
        .not('fecha_nacimiento', 'is', null),
      window.supabaseClient.rpc('admin_listar_preinscripciones', { p_status: 'pendiente' }).then(r => r, () => ({ data: null, error: true })),
      window.supabaseClient.rpc('admin_alertas_asistencia').then(r => r, () => ({data:null,error:true}))
    ]);

    const limaNow = getAdminLimaParts(new Date());
    const limaTom = getAdminLimaParts(new Date(Date.now() + 86400000));
    const isLeapYear = (y) => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
    const matchesBirthday = (bm, bd, fecha) =>
      (bm === fecha.month && bd === fecha.day) ||
      (!isLeapYear(fecha.year) && bm === 2 && bd === 29 && fecha.month === 2 && fecha.day === 28);
    const hoy = [];
    const manana = [];

    if (!studentsRes?.error && Array.isArray(studentsRes.data)) {
      studentsRes.data.forEach(s => {
        const parts = String(s.fecha_nacimiento || '').slice(0, 10).split('-');
        if (parts.length !== 3) return;
        const by = parseInt(parts[0], 10);
        const bm = parseInt(parts[1], 10);
        const bd = parseInt(parts[2], 10);
        if (matchesBirthday(bm, bd, limaNow)) {
          hoy.push({
            ...s,
            turningAge: Number.isFinite(by) ? Math.max(0, limaNow.year - by) : null,
            eventDateParts: { year: limaNow.year, month: limaNow.month, day: limaNow.day }
          });
        } else if (matchesBirthday(bm, bd, limaTom)) {
          manana.push({
            ...s,
            turningAge: Number.isFinite(by) ? Math.max(0, limaTom.year - by) : null,
            eventDateParts: { year: limaTom.year, month: limaTom.month, day: limaTom.day }
          });
        }
      });
    }

    if (preRes && !preRes.error && preRes.data) {
      if (preRes.data.counts && preRes.data.counts.pendiente != null) {
        adminNotifState.pendingPre = Number(preRes.data.counts.pendiente) || 0;
      } else if (Array.isArray(preRes.data.items)) {
        adminNotifState.pendingPre = preRes.data.items.filter(i => i.status === 'pendiente').length;
      } else if (Array.isArray(preRes.data)) {
        adminNotifState.pendingPre = preRes.data.filter(i => i.status === 'pendiente').length;
      }
    } else {
      const badgeEl = document.getElementById('nav-preinscripciones-badge');
      if (badgeEl && !badgeEl.hidden) {
        const parsed = parseInt(badgeEl.textContent, 10);
        if (Number.isFinite(parsed)) adminNotifState.pendingPre = parsed;
      }
    }

    adminNotifState.attendanceError = Boolean(attendanceRes?.error);
    if (!attendanceRes?.error) adminNotifState.attendanceAlerts = Array.isArray(attendanceRes?.data) ? attendanceRes.data : [];
    adminNotifState.hoy = hoy;
    adminNotifState.manana = manana;
    adminNotifState.loaded = true;
    if (document.getElementById('admin-notificaciones-modal')?.open) {
      try {
        localStorage.setItem(ADMIN_NOTIF_SEEN_KEY, computeNotifSignature());
      } catch {}
      renderNotifModalBody();
    }
    renderNotifBadge();
  } catch (e) {
    console.warn('No se pudieron cargar las notificaciones:', e);
  } finally { adminNotificationsLoading = false; }
}

window.refreshAdminNotifications = refreshAdminNotifications;
window.syncAdminNotifPreCount = function syncAdminNotifPreCount(count) {
  adminNotifState.pendingPre = Math.max(0, Number(count) || 0);
  renderNotifBadge();
  if (document.getElementById('admin-notificaciones-modal')?.open) {
    renderNotifModalBody();
  }
};

function initAdminNotificationsUi() {
  const btn = document.getElementById('topbar-notif-btn');
  const modal = document.getElementById('admin-notificaciones-modal');
  const closeBtn = document.getElementById('notif-modal-close');
  const closeFooterBtn = document.getElementById('notif-close-footer');
  const refreshBtn = document.getElementById('notif-refresh-btn');
  const content = document.getElementById('notif-modal-content');
  if (!btn || !modal) return;

  const closeModal = () => {
    if (modal.open) modal.close();
    btn.setAttribute('aria-expanded', 'false');
  };

  btn.addEventListener('click', () => {
    btn.setAttribute('aria-expanded', 'true');
    if (adminNotifState.loaded) refreshAdminNotifications();
    if (!adminNotifState.loaded) {
      renderNotifModalBody();
      refreshAdminNotifications();
    } else {
      renderNotifModalBody();
      try {
        localStorage.setItem(ADMIN_NOTIF_SEEN_KEY, computeNotifSignature());
      } catch {}
      renderNotifBadge();
    }
    if (!modal.open) modal.showModal();
  });

  modal.addEventListener('close', () => btn.setAttribute('aria-expanded', 'false'));
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });
  closeBtn?.addEventListener('click', closeModal);
  closeFooterBtn?.addEventListener('click', closeModal);
  refreshBtn?.addEventListener('click', async () => {
    refreshBtn.disabled = true;
    await refreshAdminNotifications();
    refreshBtn.disabled = false;
  });

  addEventListener('pwa-nueva', () => { renderNotifBadge(); if (modal.open) renderNotifModalBody(); });

  content?.addEventListener('click', (e) => {
    if (e.target.closest('[data-pwa-actualizar]')) {
      if (window.pwaActualizar?.actualizar() === false) { closeModal(); showToast('Primero guarda la asistencia.', 'error'); }
      return;
    }
    const reviewed = e.target.closest('[data-attendance-reviewed]');
    if (reviewed) {
      reviewed.disabled = true;
      window.supabaseClient.rpc('admin_revisar_alerta_asistencia', {p_alert_id:reviewed.dataset.attendanceReviewed})
        .then(async ({error}) => {
          if (error) throw error;
          await refreshAdminNotifications();
        }).catch(() => { reviewed.disabled = false; showToast('No se pudo actualizar el aviso. Intenta de nuevo.'); });
      return;
    }
    const icsBtn = e.target.closest('[data-notif-ics]');
    if (icsBtn) {
      const targetId = icsBtn.dataset.notifIcs;
      const student = [...adminNotifState.hoy, ...adminNotifState.manana]
        .find(s => String(s.id) === String(targetId));
      if (student) downloadNotifBirthdayIcs(student);
      return;
    }
    const studentBtn = e.target.closest('[data-notif-student]');
    if (studentBtn) {
      const studentId = studentBtn.dataset.notifStudent;
      closeModal();
      if (typeof window.adminAlumnoUI?.abrir === 'function') {
        window.adminAlumnoUI.abrir(studentId);
      }
      return;
    }
    const gotoBtn = e.target.closest('[data-notif-goto]');
    if (gotoBtn) {
      const targetPage = gotoBtn.dataset.notifGoto;
      closeModal();
      goTo(targetPage);
    }
  });
}

// ── INIT ──────────────────────────────────────────────
function resolveInitialAdminPage() {
  const validPage = (name) => {
    const clean = String(name || '').trim().replace(/^#/, '');
    return clean && document.getElementById(`page-${clean}`) ? clean : '';
  };
  const requestedSection = validPage(new URLSearchParams(window.location.search).get('section'));
  if (requestedSection) return requestedSection;
  const hashPage = validPage(window.location.hash);
  if (hashPage) return hashPage;
  try {
    const saved = validPage(sessionStorage.getItem(ADMIN_LAST_PAGE_KEY) || localStorage.getItem(ADMIN_LAST_PAGE_KEY));
    if (saved) return saved;
  } catch {}
  return 'stats';
}

window.addEventListener('hashchange', () => {
  const next = String(window.location.hash || '').replace(/^#/, '').trim() || 'stats';
  if (next !== paginaActual && document.getElementById(`page-${next}`)) {
    goTo(next);
  }
});

window.addEventListener('DOMContentLoaded', () => {
  initAdminNotificationsUi();
  updateInicioHeader();
  syncAdminTopbarHeight();
  window.addEventListener('resize', syncAdminTopbarHeight, { passive: true });
  const topbarEl = document.querySelector('.topbar');
  if (typeof ResizeObserver === 'function' && topbarEl) {
    new ResizeObserver(syncAdminTopbarHeight).observe(topbarEl);
  }
  requireAdminSession().then(isValid => {
    if (!isValid) return;
    setInterval(() => { if (document.visibilityState === 'visible') refreshAdminNotifications(); }, 60000);
    window.addEventListener('focus', refreshAdminNotifications);
    window.adminSedes?.load(true);
    const initialPage = resolveInitialAdminPage();
    setTimeout(() => { adminNavLista = true; }, 0);
    if (initialPage !== 'stats') {
      goTo(initialPage);
      setTimeout(refreshAdminNotifications, 800);
      return;
    }
    if (window.location.search) {
      try { window.history.replaceState(null, '', window.location.pathname); } catch {}
    }
    if (document.body) document.body.dataset.adminPage = paginaActual || 'stats';
    loadStats();
    setTimeout(refreshAdminNotifications, 800);
  });
}, { once: true });

// ── ASISTENCIA GLOBAL (CALENDARIO MAESTRO) ────────────
const CAL_MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const CAL_DIAS = ['Do', 'Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sa'];

// Los códigos de horario son internos: en pantalla se leen los días.
function horarioCorto(codigo) { return jrHorario.corto(codigo) || codigo; }

let calYear = new Date().getFullYear();
let calMonth = new Date().getMonth();
let _calStudents = [];
let _calAttMap = {};

function updateCalLabel() {
  const el = document.getElementById('cal-month-label');
  if (el) el.textContent = `${CAL_MESES[calMonth]} ${calYear}`;
}

function calChangeMonth(delta) {
  calMonth += delta;
  if (calMonth > 11) { calMonth = 0; calYear++; }
  if (calMonth < 0) { calMonth = 11; calYear--; }
  loadCalendario();
}


// La base entrega hasta 1000 filas por consulta: un mes completo puede tener más.
async function traerAsistenciasDelMes(first, last) {
  const filas = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await window.supabaseClient.from('attendance').select('id, student_id, created_at')
      .gte('created_at', first).lte('created_at', last).order('id').range(desde, desde + 999);
    if (error) return { data: null, error };
    filas.push(...(data || []));
    if (!data || data.length < 1000) return { data: filas, error: null };
  }
}

async function loadCalendario() {
  const loading = document.getElementById('cal-loading');
  const container = document.getElementById('cal-table-container');
  if (!loading || !container) return;

  loading.style.display = 'flex';
  container.innerHTML = '';
  updateCalLabel();

  try {
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const mm = String(calMonth + 1).padStart(2, '0');
    const dd = String(daysInMonth).padStart(2, '0');
    const first = `${calYear}-${mm}-01T00:00:00-05:00`;
    const last = `${calYear}-${mm}-${dd}T23:59:59.999-05:00`;

    const [studRes, rangeRes] = await Promise.all([
      window.supabaseClient.from('students').select('*').eq('is_active', true).order('full_name'),
      traerAsistenciasDelMes(first, last),
      window.adminSinClase?.cargar()
    ]);

    if (studRes.error) throw studRes.error;
    if (rangeRes.error) throw rangeRes.error;

    _calStudents = studRes.data || [];
    const attData = rangeRes.data || [];

    _calAttMap = {};
    attData.forEach(r => {
      if (r.student_id && r.created_at) {
        const p = getAdminLimaParts(new Date(r.created_at));
        const fecha = `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
        _calAttMap[`${r.student_id}_${fecha}`] = true;
      }
    });

    await window.adminSedes.load();

    renderCalendario();

    const lu = document.getElementById('cal-last-update');
    if (lu) lu.textContent = `Actualizado: ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;

  } catch (e) {
    loading.innerHTML = `<span style="color:var(--red2);font-family:var(--font-cond)"><svg class="admin-icon" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="../img/admin-icons.svg#error"></use></svg> ${e.message}</span>`;
    return;
  }

  loading.style.display = 'none';
}


// No se cuentan faltas de antes de que el alumno empezara; sin esa fecha vale la de inscripción.
function calDesde(s) {
  if (s.fecha_inicio) return String(s.fecha_inicio).slice(0, 10);
  if (!s.created_at) return '';
  const p = getAdminLimaParts(new Date(s.created_at));
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

function renderCalendario() {
  const turnoFilter = document.getElementById('cal-filter-turno')?.value || '';
  const sedeFilter = document.getElementById('cal-filter-sede')?.value || '';
  const searchFilter = normalizeAdminSearch(document.getElementById('cal-search')?.value);

  const students = _calStudents.filter(s => {
    const matchSearch = normalizeAdminSearch(`${s.full_name || ''} ${s.first_names || ''} ${s.last_names || ''} ${s.dni || ''} ${s.codigo_legacy || ''}`).includes(searchFilter);
    const matchTurno = !turnoFilter || (s.turno || '').toLowerCase() === turnoFilter.toLowerCase();
    const matchSede = !sedeFilter || (s.sede || '').toLowerCase() === sedeFilter.toLowerCase();
    return matchSearch && matchTurno && matchSede;
  });

  const today = new Date();
  const isCurrentMonth = today.getMonth() === calMonth && today.getFullYear() === calYear;
  const todayDay = today.getDate();
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
  const mm = String(calMonth + 1).padStart(2, '0');
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  // Las asistencias cargadas son las del mes que se mira: «hoy» solo se sabe en el mes actual.
  const hoyCal = isCurrentMonth ? jrHorario.resumen(students, todayStr, s => _calAttMap[`${s.id}_${todayStr}`],
    (sede, iso) => Boolean(window.adminSinClase?.es(sede, iso)), _calStudents) : null;

  const days = [];
  for (let d = 1; d <= daysInMonth; d++) {
    days.push({ day: d, dow: new Date(calYear, calMonth, d).getDay() });
  }

  // Stats globales
  let totalPresencias = 0, totalEsperadas = 0;
  students.forEach(s => {
    const schedule = jrHorario.dias(s.horario);
    days.forEach(({ day, dow }) => {
      if (dow === 0 && !schedule?.includes(0)) return;
      const dateStr = `${calYear}-${mm}-${String(day).padStart(2, '0')}`;
      if (new Date(calYear, calMonth, day) > today) return;
      if (schedule && !schedule.includes(dow)) return;
      if (dow === 6 && (!schedule || !schedule.includes(6))) return;
      if ((dateStr < calDesde(s) || window.adminSinClase?.es(s.sede, dateStr)) && !_calAttMap[`${s.id}_${dateStr}`]) return;
      totalEsperadas++;
      if (_calAttMap[`${s.id}_${dateStr}`]) {
        totalPresencias++;
      }
    });
  });

  const elTotal = document.getElementById('cal-total');
  const elPresent = document.getElementById('cal-present');
  const elAbsent = document.getElementById('cal-absent');
  const elPct = document.getElementById('cal-pct');
  if (elTotal) elTotal.textContent = students.length;
  if (elPresent) elPresent.textContent = hoyCal ? hoyCal.presentes : '—';
  if (elAbsent) elAbsent.textContent = hoyCal ? hoyCal.faltan : '—';
  if (elPct) elPct.textContent = totalEsperadas > 0
    ? `${Math.round((totalPresencias / totalEsperadas) * 100)}%` : '—';

  const container = document.getElementById('cal-table-container');
  if (!container) return;

  if (!students.length) {
    container.innerHTML = `<div class="empty-state"><div class="big">—</div><p>No se encontraron alumnos</p></div>`;
    return;
  }

  let html = `<table class="attendance-table"><thead><tr>
    <th style="min-width:160px">Alumno</th>`;

  days.forEach(({ day, dow }) => {
    const isToday = isCurrentMonth && day === todayDay;
    const isWeekend = dow === 0 || dow === 6;
    const cls = isToday ? 'day-col today-h' : isWeekend ? 'day-col weekend-h' : 'day-col';
    html += `<th class="${cls}">${CAL_DIAS[dow]}<br>${day}</th>`;
  });
  html += `<th style="min-width:52px;border-left:1px solid var(--border);text-align:center">%</th>
    </tr></thead><tbody>`;

  students.forEach(s => {
    const schedule = jrHorario.dias(s.horario);
    let presentCount = 0, workdayCount = 0;
    const horarioBadge = s.horario
      ? `<span style="font-size:.65rem;font-family:var(--font-cond);letter-spacing:.1em;color:var(--gold);margin-left:.4rem">${escapeAdminHtml(horarioCorto(s.horario))}</span>`
      : '';

    html += `<tr>
      <td>
        <div class="student-name">${escapeAdminHtml(s.full_name)}${horarioBadge}</div>
        ${s.sede ? `<div class="student-sede">${escapeAdminHtml(s.sede)}</div>` : ''}
      </td>`;

    days.forEach(({ day, dow }) => {
      const isToday = isCurrentMonth && day === todayDay;
      const dateStr = `${calYear}-${mm}-${String(day).padStart(2, '0')}`;
      const isFuture = new Date(calYear, calMonth, day) > today;
      const isPresent = _calAttMap[`${s.id}_${dateStr}`];
      const todayCls = isToday ? ' day-today' : '';
      const isDomingo = dow === 0;
      const isSabado = dow === 6;
      const esDiaAlumno = schedule
        ? schedule.includes(dow)
        : (!isDomingo && !isSabado);

      if (!isPresent && ((isDomingo && !schedule?.includes(0)) || (isSabado && (!schedule || !schedule.includes(6))))) {
        html += `<td><div class="day-cell day-weekend">—</div></td>`;
      } else if (!isPresent && esDiaAlumno && window.adminSinClase?.es(s.sede, dateStr)) {
        const motivo = escapeAdminHtml(window.adminSinClase.es(s.sede, dateStr));
        html += `<td><div class="day-cell day-sinclase" role="img" aria-label="${dateStr}: sin clases, ${motivo}" title="Sin clases: ${motivo}">SC</div></td>`;
      } else if (!isPresent && (!esDiaAlumno || dateStr < calDesde(s))) {
        html += `<td><div class="day-cell day-weekend" style="opacity:.3">·</div></td>`;
      } else if (isFuture) {
        html += `<td><div class="day-cell day-future">·</div></td>`;
      } else {
        workdayCount++;
        if (isPresent) {
          presentCount++;
          html += `<td><button type="button" class="day-cell day-present${todayCls}" data-cal-dia="${dateStr}" data-cal-alumno="${escapeAdminHtml(s.full_name)}" aria-label="Presente: ${dateStr}. Corregir" title="${dateStr}"><svg class="admin-icon" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="../img/admin-icons.svg#check"></use></svg></button></td>`;
        } else {
          html += `<td><button type="button" class="day-cell day-absent${todayCls}" data-cal-dia="${dateStr}" data-cal-alumno="${escapeAdminHtml(s.full_name)}" aria-label="Ausente: ${dateStr}. Corregir" title="${dateStr}"><svg class="admin-icon" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="../img/admin-icons.svg#error"></use></svg></button></td>`;
        }
      }
    });

    const pct = workdayCount > 0 ? Math.round((presentCount / workdayCount) * 100) : 0;
    const pctClass = pct >= 80 ? 'pct-high' : pct >= 50 ? 'pct-mid' : 'pct-low';
    html += `<td style="text-align:center"><span class="pct-cell ${pctClass}">${pct}%</span></td></tr>`;
  });

  html += '</tbody></table>';
  container.innerHTML = html;
  // En pantallas chicas se abre mostrando los últimos días, no el día 1.
  const marco = container.parentElement;
  const columnaHoy = container.querySelector('.today-h');
  marco.scrollLeft = columnaHoy ? columnaHoy.offsetLeft + columnaHoy.offsetWidth * 2 - marco.clientWidth : 0;
}

document.getElementById('cal-table-container')?.addEventListener('click', event => {
  const celda = event.target.closest('[data-cal-dia]');
  if (celda) window.adminAsistencia?.abrir(celda.dataset.calDia, celda.dataset.calAlumno);
});

let _bioStudents = [];
let _bioSelected = null;

async function loadBioStudents(refresh = false) {
  if (_bioStudents.length && !refresh) return _bioStudents;
  const { data, error } = await window.supabaseClient
    .from('students')
    .select('id, full_name, first_names, last_names, dni, codigo_legacy, sede, horario')
    .eq('is_active', true)
    .order('full_name');
  if (error) throw error;
  _bioStudents = data || [];
  return _bioStudents;
}

function renderBioStudents(query = '') {
  const el = document.getElementById('bio-search-results');
  if (!el) return;
  const normalized = normalizeAdminSearch(query);
  const hits = _bioStudents.filter(student => {
    if (!normalized) return true;
    return normalizeAdminSearch(`${student.full_name || ''} ${student.first_names || ''} ${student.last_names || ''} ${student.dni || ''} ${student.codigo_legacy || ''}`).includes(normalized);
  }).slice(0, 12);

  if (!hits.length) {
    el.innerHTML = '<p style="font-family:var(--font-cond);color:var(--gray);font-size:.85rem">No encontramos alumnos activos.</p>';
    return;
  }

  el.innerHTML = hits.map(student => `
    <button type="button" class="alumno-card bio-student-option" data-bio-student="${escapeAdminHtml(student.id)}">
      <span style="font-family:var(--font-cond);font-weight:700">${escapeAdminHtml(student.full_name || 'Alumno sin nombre')}</span>
      <span style="font-family:var(--font-mono);font-size:.72rem;color:var(--gray);margin-left:.5rem">${escapeAdminHtml(student.dni || '')}</span>
    </button>`).join('');

  el.querySelectorAll('[data-bio-student]').forEach(button => {
    button.addEventListener('click', () => {
      const student = _bioStudents.find(item => String(item.id) === button.dataset.bioStudent);
      if (student) seleccionarBioAlumno(student.id, student.full_name || 'Alumno sin nombre');
    });
  });
}

async function resetBioSearch() {
  const inp = document.getElementById('bio-search');
  if (inp) inp.value = '';
  const results = document.getElementById('bio-search-results');
  if (results) results.innerHTML = '<div class="esq">Cargando…</div>';
  document.getElementById('bio-form-card').style.display = 'none';
  _bioSelected = null;
  try {
    await loadBioStudents(true);
    renderBioStudents();
  } catch (error) {
    console.error('Error cargando alumnos para Rendimiento:', error);
    if (results) results.innerHTML = '<p style="font-family:var(--font-cond);color:var(--red2);font-size:.85rem">No se pudieron cargar los alumnos. Intenta nuevamente.</p>';
  }
}


async function buscarParaBio() {
  const q = document.getElementById('bio-search').value.trim();
  const el = document.getElementById('bio-search-results');
  if (!el) return;
  try {
    await loadBioStudents();
    renderBioStudents(q);
  } catch (error) {
    console.error('Error buscando alumnos para Rendimiento:', error);
    el.innerHTML = '<p style="font-family:var(--font-cond);color:var(--red2);font-size:.85rem">No se pudieron cargar los alumnos.</p>';
  }
}


async function seleccionarBioAlumno(id, nombre) {
  _bioSelected = { id, nombre };
  document.getElementById('bio-student-id').value = id;
  document.getElementById('bio-alumno-label').textContent = nombre;
  document.getElementById('bio-alumno-label').insertAdjacentHTML('afterbegin', adminIcon('clipboard') + ' ');
  document.getElementById('bio-search-results').innerHTML = '';
  document.getElementById('bio-search').value = nombre;

  // Mes actual como default
  const ahora = new Date();
  const meses = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  document.getElementById('bio-fecha').value = `${meses[ahora.getMonth()]} ${ahora.getFullYear()}`;

  document.getElementById('bio-form-card').style.display = 'block';
  await cargarHistorialBio(id);
}


async function cargarHistorialBio(sid) {
  const wrap = document.getElementById('bio-historial-wrap');
  wrap.innerHTML = '<div class="esq">Cargando…</div>';
  try {
    const { data, error } = await window.supabaseClient.from('biometria').select('id, fecha, talla, peso, created_at').eq('student_id', sid).order('created_at', { ascending: false }).limit(24);
    if (error) throw error;

    if (!data || !data.length) {
      wrap.innerHTML = '<p style="font-family:var(--font-cond);color:var(--gray);font-size:.85rem">Sin mediciones registradas aún.</p>';
      return;
    }

    wrap.innerHTML = `
      <div style="font-family:var(--font-cond);font-size:.72rem;letter-spacing:.2em;text-transform:uppercase;color:var(--gold);margin-bottom:.6rem">// HISTORIAL BIOMÉTRICO</div>
      <div class="jr-table-wrap">
        <table class="jr-table jr-table--sm" aria-label="Historial biométrico">
          <thead>
            <tr>
              <th>Mes</th>
              <th class="is-center">Talla</th>
              <th class="is-center">Peso</th>
              <th class="is-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${data.map(r => `
              <tr>
                <td><span class="jr-cell-sub" style="color:#475569">${escapeAdminHtml(r.fecha)}</span></td>
                <td class="is-center"><strong>${r.talla != null ? `${r.talla} m` : '—'}</strong></td>
                <td class="is-center"><strong>${r.peso != null ? `${r.peso} kg` : '—'}</strong></td>
                <td class="is-right">
                  <button type="button" class="jr-tbtn jr-tbtn--danger" aria-label="Eliminar medición" onclick="eliminarBio('${r.id}')">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><use href="../img/admin-icons.svg#close"></use></svg>
                    <span>Quitar</span>
                  </button>
                </td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>`;
  } catch {
    wrap.innerHTML = '<p style="color:var(--red2);font-family:var(--font-cond)">Error al cargar historial.</p>';
  }
}



async function guardarBiometria() {
  const sid = document.getElementById('bio-student-id').value;
  const fecha = document.getElementById('bio-fecha').value.trim();
  const talla = parseFloat(document.getElementById('bio-talla').value);
  const peso = parseInt(document.getElementById('bio-peso').value);

  if (!sid || !fecha) return showToast('Completa mes y alumno', 'error');

  const body = { student_id: sid, fecha };
  if (!isNaN(talla)) body.talla = talla;
  if (!isNaN(peso)) body.peso = peso;

  const { error } = await window.supabaseClient.from('biometria').insert(body);

  if (!error) {
    showToast('Medición guardada');
    document.getElementById('bio-talla').value = '';
    document.getElementById('bio-peso').value = '';
    await cargarHistorialBio(sid);
  } else {
    showToast('Error al guardar', 'error');
  }
}



async function eliminarBio(id) {
  if (!confirm('¿Eliminar esta medición?')) return;
  try {
    const { error } = await window.supabaseClient.from('biometria').delete().eq('id', id);
    if (error) throw error;
    showToast('Eliminado');
    if (_bioSelected) await cargarHistorialBio(_bioSelected.id);
  } catch (err) {
    console.error(err);
    showToast('Error al eliminar', 'error');
  }
}


function cancelarBio() {
  document.getElementById('bio-form-card').style.display = 'none';
  document.getElementById('bio-search').value = '';
  document.getElementById('bio-search-results').innerHTML = '';
  _bioSelected = null;
}

// ── RANKING ───────────────────────────────────────────

async function cargarRanking() {
  const campo = document.getElementById('rk-campo')?.value || 'talla';
  const sede = document.getElementById('rk-sede')?.value || '';
  const horarioSelect = document.getElementById('rk-cat');
  let horarioVal = horarioSelect?.value || '';
  const categoriaSelect = document.getElementById('rk-categoria');
  let categoriaVal = categoriaSelect?.value || '';
  const wrap = document.getElementById('ranking-table-wrap');
  if (!wrap) return;

  wrap.innerHTML = '<div class="esq">Cargando…</div>';

  try {
    let q = window.supabaseClient.from('students').select('id, full_name, horario, sede, categoria').eq('is_active', true);
    if (sede) q = q.eq('sede', sede);

    const { data: students_list, error: err1 } = await q;
    if (err1) throw err1;

    if (horarioSelect) {
      const horarios = [...new Set((students_list || [])
        .map(student => String(student.horario || '').trim())
        .filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
      const previous = horarioVal;
      horarioSelect.replaceChildren(new Option('Todos', ''));
      horarios.forEach(horario => horarioSelect.add(new Option(horarioCorto(horario), horario)));
      horarioVal = horarios.includes(previous) ? previous : '';
      horarioSelect.value = horarioVal;
    }

    if (categoriaSelect) {
      const categorias = [...new Set((students_list || [])
        .map(student => String(student.categoria || '').trim())
        .filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
      const previous = categoriaVal;
      categoriaSelect.replaceChildren(new Option('Todas', ''));
      categorias.forEach(c => categoriaSelect.add(new Option(c, c)));
      categoriaVal = categorias.includes(previous) ? previous : '';
      categoriaSelect.value = categoriaVal;
    }

    let filtered_students = students_list || [];
    if (horarioVal) {
        filtered_students = filtered_students.filter(student => (
          String(student.horario || '').trim().toUpperCase() === horarioVal.trim().toUpperCase()
        ));
    }
    if (categoriaVal) {
        filtered_students = filtered_students.filter(student => (
          String(student.categoria || '').trim().toUpperCase() === categoriaVal.trim().toUpperCase()
        ));
    }

    if (filtered_students.length === 0) {
        wrap.innerHTML = '<p style="font-family:var(--font-cond);color:var(--gray)">No hay alumnos activos con estos filtros.</p>';
        return;
    }

    const ids = filtered_students.map(s => s.id);
    const { data: bio_res, error: err2 } = await window.supabaseClient.from('biometria').select('student_id, talla, peso, fecha, created_at').in('student_id', ids).order('created_at', {ascending: false});
    if (err2) throw err2;

    const last_bio = {};
    (bio_res || []).forEach(r => {
        if (!last_bio[r.student_id]) last_bio[r.student_id] = r;
    });

    const result = filtered_students.map(st => {
        const bio = last_bio[st.id];
        const parsedValue = Number.parseFloat(bio?.[campo]);
        return {
            student_id: st.id,
            full_name: st.full_name || 'Alumno sin nombre',
            sede: st.sede || "",
            horario: st.horario || "",
            fecha: bio?.fecha || '',
            valor: Number.isFinite(parsedValue) ? parsedValue : null
        };
    });

    result.sort((a, b) => {
      if (a.valor === null) return 1;
      if (b.valor === null) return -1;
      return b.valor - a.valor;
    });
    const data = result;

    const label = campo === 'talla' ? 'Talla' : 'Peso';
    const unit = campo === 'talla' ? 'm' : 'kg';
    const measurementIcon = adminIcon(campo === 'talla' ? 'ruler' : 'scale');
    const measuredCount = data.filter(row => row.valor !== null).length;
    let rankPosition = 0;
    const rowsHtml = data.map(row => {
      const hasMeasurement = row.valor !== null;
      const rank = hasMeasurement ? ++rankPosition : null;
      const isFirst = rank === 1;
      const displaySede = row.sede ? (window.adminSedes?.getAlias?.(row.sede) || row.sede) : '—';
      return `
        <tr class="${isFirst ? 'jr-row--highlight' : ''}">
          <td class="is-center">
            <span class="jr-pill ${isFirst ? 'jr-pill--warn' : 'jr-pill--neutral'}">${rank || '—'}</span>
          </td>
          <td><strong>${escapeAdminHtml(row.full_name)}</strong></td>
          <td class="is-center"><span class="jr-cell-sub" style="color:#475569">${escapeAdminHtml(displaySede)}</span></td>
          <td class="is-center"><span class="jr-pill jr-pill--neutral">${escapeAdminHtml(horarioCorto(row.horario) || '—')}</span></td>
          <td class="is-center">
            ${hasMeasurement ? `<strong class="jr-cell-money">${row.valor} ${unit}</strong>` : '<span class="jr-cell-sub">Sin registro</span>'}
          </td>
          <td class="is-center"><span class="jr-cell-sub">${escapeAdminHtml(row.fecha || '—')}</span></td>
        </tr>`;
    }).join('');

    wrap.innerHTML = `
      <p style="font-family:var(--font-cond);color:var(--gray);margin:0 0 .7rem">${data.length} alumnos · ${measuredCount} con ${label.toLocaleLowerCase('es')} registrada</p>
      <div class="jr-table-wrap">
        <table class="jr-table jr-table--sm" aria-label="Ranking físico">
          <thead>
            <tr>
              <th class="is-center">#</th>
              <th>Atleta</th>
              <th class="is-center">Sede</th>
              <th class="is-center">Horario</th>
              <th class="is-center">${measurementIcon} ${label}</th>
              <th class="is-center">Mes</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>`;
  } catch (e) {
    console.error('Error cargando Ranking:', e);
    wrap.innerHTML = '<p style="color:var(--red2);font-family:var(--font-cond)">Error al cargar ranking.</p>';
  }
}




// ── ENTRENADORES ──────────────────────────────────────
let _entrenadoresData = [];

const ENT_MODALIDAD_LABELS = {
  mensual: 'Mensual',
  quincenal: 'Quincenal',
  por_clase: 'Por clase'
};

function getCurrentLimaPeriod() {
  const { year, month } = getAdminLimaParts(new Date());
  return `${year}-${String(month).padStart(2, '0')}`;
}

function isCoachMigrationMissingError(error) {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return code === '42883' || code === 'PGRST202' || code === '42P01' || code === 'PGRST205'
    || msg.includes('coach_payments') || msg.includes('admin_register_coach_payment')
    || msg.includes('admin_list_coach_payments') || msg.includes('does not exist');
}

function updateEntrenadoresMetrics(list = _entrenadoresData) {
  const active = list.filter(e => e.is_active !== false);
  let pactado = 0;
  let pagado = 0;
  let pendiente = 0;
  active.forEach(e => {
    const p = Math.max(0, Number(e.pago_mensual || 0));
    const g = Math.max(0, Number(e.pagado_mes_actual || 0));
    pactado += p;
    pagado += g;
    if (p > 0) pendiente += Math.max(0, p - g);
  });
  setDashText('ent-metric-activos', active.length);
  setDashText('ent-metric-pactado', `S/ ${pactado.toFixed(2)}`);
  setDashText('ent-metric-pagado', `S/ ${pagado.toFixed(2)}`);
  setDashText('ent-metric-pendiente', `S/ ${pendiente.toFixed(2)}`);
}

async function loadEntrenadores() {
  const el = document.getElementById('entrenadores-list');
  if (!el) return;
  el.innerHTML = '<div class="esq">Cargando…</div>';
  try {
    const { data, error } = await window.supabaseClient.rpc('admin_list_entrenadores');
    if (error) throw error;
    _entrenadoresData = Array.isArray(data) ? data : [];
    updateEntrenadoresMetrics(_entrenadoresData);
    renderEntrenadores();
  } catch (error) {
    console.error(error);
    _entrenadoresData = [];
    updateEntrenadoresMetrics([]);
    el.innerHTML = '<p style="color:var(--red2);font-family:var(--font-cond)">Aplica la migración de seguridad para gestionar entrenadores.</p>';
  }
}

function renderEntrenadores() {
  const el = document.getElementById('entrenadores-list');
  if (!el) return;
  if (!_entrenadoresData.length) {
    el.innerHTML = '<p style="color:var(--gray);font-family:var(--font-cond)">No hay entrenadores creados aún.</p>';
    return;
  }

  const rowsHtml = _entrenadoresData.map(e => {
    const fullName = [e.nombre, e.apellidos].filter(Boolean).join(' ') || 'Entrenador';
    const safeId = escapeAdminHtml(e.id);
    const safeName = escapeAdminHtml(fullName);
    const phone = normalizeCajaPhone(e.telefono);
    const displaySede = e.sede ? (window.adminSedes?.getAlias?.(e.sede) || e.sede) : 'Por asignar';
    const horarios = e.horarios ? escapeAdminHtml(e.horarios) : 'Sin horario';
    const modalidad = ENT_MODALIDAD_LABELS[e.modalidad_pago] || e.modalidad_pago || 'Mensual';

    const pactado = Math.max(0, Number(e.pago_mensual || 0));
    const pagadoMes = Math.max(0, Number(e.pagado_mes_actual || 0));
    const faltaMes = pactado > 0 ? Math.max(0, pactado - pagadoMes) : 0;
    const pct = pactado > 0 ? Math.min(100, Math.round((pagadoMes / pactado) * 100)) : (pagadoMes > 0 ? 100 : 0);
    const ultimoPagoText = e.ultimo_pago_at
      ? `Últ. pago: ${new Date(e.ultimo_pago_at).toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' })}`
      : 'Sin pagos aún';

    const waUrl = phone
      ? `https://api.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(`Hola profesor ${e.nombre || ''}, te escribimos de JR Stars.`)}`
      : '';

    const progressColor = faltaMes <= 0 && (pactado > 0 || pagadoMes > 0) ? '#15803d' : '#eab308';

    return `
    <tr class="${e.is_active ? 'jr-row--ok' : 'jr-row--inactive'}">
      <td>
        <div class="jr-cell-stack">
          <strong>${safeName}</strong>
          <div style="display:flex;gap:.3rem;flex-wrap:wrap;align-items:center;">
            <span class="jr-pill ${e.is_active ? 'jr-pill--ok' : 'jr-pill--danger'}">${e.is_active ? 'Acceso habilitado' : 'Acceso revocado'}</span>
            <span class="jr-pill jr-pill--neutral">${escapeAdminHtml(displaySede)}</span>
          </div>
          ${phone ? `<small class="jr-cell-sub">+${phone}</small>` : ''}
        </div>
      </td>
      <td>
        <div class="jr-cell-stack">
          <span class="jr-pill jr-pill--warn">${escapeAdminHtml(modalidad)}</span>
          <small class="jr-cell-sub">${horarios}</small>
        </div>
      </td>
      <td>
        <strong class="jr-cell-money">${pactado > 0 ? `S/ ${pactado.toFixed(2)}` : 'Sin definir'}</strong>
      </td>
      <td>
        <div class="jr-cell-stack">
          <strong class="jr-cell-money is-paid">Pagado: S/ ${pagadoMes.toFixed(2)}</strong>
          <small class="jr-cell-sub" style="color:${faltaMes > 0 ? '#b91c1c' : '#15803d'};font-weight:700;">
            ${pactado > 0 ? (faltaMes > 0 ? `Falta: S/ ${faltaMes.toFixed(2)}` : 'Al día') : '—'}
          </small>
          <div class="jr-ent-progress" aria-label="Progreso de pago del mes ${pct}%">
            <span style="width:${pct}%;background:${progressColor};"></span>
          </div>
          <small class="jr-cell-sub">${escapeAdminHtml(ultimoPagoText)}</small>
        </div>
      </td>
      <td>
        ${e.is_active ? `
          <button class="jr-tbtn jr-tbtn--dark" type="button" data-ent-action="rotate" data-ent-id="${safeId}" data-ent-name="${safeName}" title="El enlace de acceso es secreto y solo se muestra al crearlo o rotarlo">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><use href="../img/admin-icons.svg#clipboard"></use></svg>
            <span>Rotar enlace</span>
          </button>` : '<span class="jr-cell-sub">—</span>'}
      </td>
      <td class="is-right">
        <div class="jr-table-actions">
          <button class="jr-tbtn jr-tbtn--gold" type="button" data-ent-action="pay" data-ent-id="${safeId}">+ Pago</button>
          <button class="jr-tbtn jr-tbtn--outline" type="button" data-ent-action="history" data-ent-id="${safeId}">Historial</button>
          ${waUrl ? `<a class="jr-tbtn jr-tbtn--wa" href="${waUrl}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}
          <button class="jr-tbtn jr-tbtn--outline" type="button" data-ent-action="edit" data-ent-id="${safeId}" data-ent-name="${safeName}">Editar</button>
          ${e.is_active
            ? `<button class="jr-tbtn jr-tbtn--danger" type="button" data-ent-action="toggle" data-ent-id="${safeId}" data-ent-name="${safeName}" data-ent-active="false">Revocar</button>`
            : `<button class="jr-tbtn jr-tbtn--wa-sent" type="button" data-ent-action="toggle" data-ent-id="${safeId}" data-ent-name="${safeName}" data-ent-active="true">Reactivar</button>`
          }
        </div>
      </td>
    </tr>`;
  }).join('');

  el.innerHTML = `
    <div class="jr-table-wrap">
      <table class="jr-table jr-table--wide" aria-label="Nómina de entrenadores">
        <thead>
          <tr>
            <th>Entrenador / Sede</th>
            <th>Horario / Modalidad</th>
            <th>Pactado</th>
            <th>Pagado / Falta</th>
            <th>Acceso</th>
            <th class="is-right">Acciones</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>`;

  el.querySelectorAll('[data-ent-action="edit"]').forEach(button => {
    button.addEventListener('click', () => editEntrenador(button.dataset.entId));
  });
  el.querySelectorAll('[data-ent-action="pay"]').forEach(button => {
    button.addEventListener('click', () => abrirPagoEntrenadorModal(button.dataset.entId));
  });
  el.querySelectorAll('[data-ent-action="history"]').forEach(button => {
    button.addEventListener('click', () => abrirHistorialPagosEntrenador(button.dataset.entId));
  });
  el.querySelectorAll('[data-ent-action="toggle"]').forEach(button => {
    button.addEventListener('click', () => toggleEntrenador(
      button.dataset.entId,
      button.dataset.entName,
      button.dataset.entActive === 'true'
    ));
  });
  el.querySelectorAll('[data-ent-action="rotate"]').forEach(button => {
    button.addEventListener('click', () => rotateEntrenadorAccess(
      button.dataset.entId,
      button.dataset.entName
    ));
  });
}

function copyMagicLink(token) {
  const url = new URL('../entrenador/login', window.location.href);
  url.hash = new URLSearchParams({ token }).toString();
  const fallbackPrompt = () => {
    window.prompt('Copia y envía este enlace secreto al entrenador:', url.href);
    showToast('Enlace generado. Cópialo desde el cuadro emergente.');
  };
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(url.href).then(() => {
      showToast('Enlace copiado. Envíalo por WhatsApp.');
    }).catch(fallbackPrompt);
    return;
  }
  fallbackPrompt();
}

async function saveEntrenadorUpdateRpc(payload) {
  let { error } = await window.supabaseClient.rpc('admin_update_entrenador', payload);
  if (error) {
    const msg = String(error.message || '').toLowerCase();
    const code = String(error.code || '');
    if (code === '42883' || code === 'PGRST202' || msg.includes('p_horarios') || msg.includes('p_modalidad_pago')) {
      const legacyPayload = {
        p_entrenador_id: payload.p_entrenador_id,
        p_nombre: payload.p_nombre,
        p_apellidos: payload.p_apellidos,
        p_telefono: payload.p_telefono,
        p_pago_mensual: payload.p_pago_mensual,
        p_sede: payload.p_sede
      };
      const legacyRes = await window.supabaseClient.rpc('admin_update_entrenador', legacyPayload);
      error = legacyRes.error;
    }
  }
  return error;
}

async function crearEntrenador() {
  const nombre = document.getElementById('ent-nombre')?.value.trim() || '';
  const apellidos = document.getElementById('ent-apellidos')?.value.trim() || '';
  const telefono = document.getElementById('ent-tel')?.value.trim() || '';
  const sede = document.getElementById('ent-sede-new')?.value.trim() || '';
  const horarios = document.getElementById('ent-horarios-new')?.value.trim() || '';
  const modalidad = document.getElementById('ent-modalidad-new')?.value || 'mensual';
  const pagoRaw = document.getElementById('ent-pago-new')?.value;
  const pagoMensual = pagoRaw !== '' && pagoRaw != null ? parseFloat(pagoRaw) : null;

  if (!nombre) return showToast('Completa el nombre del entrenador', 'error');

  const { data, error } = await window.supabaseClient.rpc('admin_create_entrenador', { p_nombre: nombre });
  if (error || !data) {
    console.error('admin_create_entrenador:', error);
    return showToast(error?.message ? `Error al crear entrenador: ${error.message}` : 'Error al crear entrenador', 'error');
  }

  const hasExtraFields = Boolean(apellidos || telefono || sede || horarios || modalidad !== 'mensual' || (Number.isFinite(pagoMensual) && pagoMensual >= 0));
  if (hasExtraFields && data.id) {
    const updErr = await saveEntrenadorUpdateRpc({
      p_entrenador_id: String(data.id),
      p_nombre: nombre,
      p_apellidos: apellidos || null,
      p_telefono: telefono || null,
      p_pago_mensual: Number.isFinite(pagoMensual) && pagoMensual >= 0 ? pagoMensual : null,
      p_sede: sede || null,
      p_horarios: horarios || null,
      p_modalidad_pago: modalidad || 'mensual'
    });
    if (updErr) console.warn('Entrenador creado, pero no se pudieron guardar todos los campos extra:', updErr);
  }

  ['ent-nombre', 'ent-apellidos', 'ent-tel', 'ent-sede-new', 'ent-horarios-new', 'ent-pago-new'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  const modEl = document.getElementById('ent-modalidad-new');
  if (modEl) modEl.value = 'mensual';

  showToast('Entrenador creado. Guarda su enlace ahora.');
  if (data.token) copyMagicLink(data.token);
  loadEntrenadores();
}

async function rotateEntrenadorAccess(id, nombre) {
  if (!confirm(`¿Rotar el enlace de ${nombre}? El enlace anterior dejará de funcionar.`)) return;
  const { data, error } = await window.supabaseClient.rpc('admin_rotate_entrenador_access', {
    p_entrenador_id: String(id || '').trim()
  });
  if (error || !data?.token) {
    console.error('admin_rotate_entrenador_access:', error);
    return showToast(error?.message ? `No se pudo rotar el enlace: ${error.message}` : 'No se pudo rotar el enlace', 'error');
  }
  copyMagicLink(data.token);
  loadEntrenadores();
}

async function editEntrenador(id) {
  const e = _entrenadoresData.find(x => String(x.id) === String(id));
  if (!e) return;

  document.getElementById('ent-modal')?.remove();
  document.getElementById('ent-modal-backdrop')?.remove();

  const sedeSelectSource = document.getElementById('ent-sede-new');
  const sedeOptions = sedeSelectSource
    ? [...sedeSelectSource.options].map(o => ({ value: o.value, label: o.textContent }))
    : [{ value: '', label: 'Todas / Por asignar' }];
  if (e.sede && !sedeOptions.some(o => o.value === e.sede)) {
    sedeOptions.push({ value: e.sede, label: e.sede });
  }

  const html = `
    <div id="ent-modal-backdrop" style="position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(15,23,42,0.75);z-index:9998;backdrop-filter:blur(2px);"></div>
    <dialog id="ent-modal" class="alumno-dialog" style="display:block; z-index:9999; max-width:560px; width:min(94vw,560px);">
      <header class="alumno-dialog-header">
        <div>
          <p class="ficha-eyebrow">JR Stars · Staff</p>
          <h2 id="ent-modal-title">Editar Perfil de Entrenador</h2>
        </div>
        <button type="button" class="alumno-dialog-close" id="ent-btn-close" aria-label="Cerrar"><svg class="admin-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="../img/admin-icons.svg#close"></use></svg></button>
      </header>
      <div class="alumno-dialog-content" style="display:grid;gap:.9rem;">
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="ent-nom">Nombres *</label>
            <input class="input-jr" id="ent-nom" value="${escapeAdminHtml(e.nombre || '')}">
          </div>
          <div class="form-group">
            <label class="form-label" for="ent-ape">Apellidos</label>
            <input class="input-jr" id="ent-ape" value="${escapeAdminHtml(e.apellidos || '')}">
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="ent-tel-edit">Celular / WhatsApp</label>
            <input class="input-jr" id="ent-tel-edit" type="tel" inputmode="tel" value="${escapeAdminHtml(e.telefono || '')}">
          </div>
          <div class="form-group">
            <label class="form-label" for="ent-sede-edit">Sede asignada</label>
            <select class="select-jr" id="ent-sede-edit">
              ${sedeOptions.map(opt => `<option value="${escapeAdminHtml(opt.value)}" ${opt.value === (e.sede || '') ? 'selected' : ''}>${escapeAdminHtml(opt.label)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="ent-horarios-edit">Horarios</label>
          <input class="input-jr" id="ent-horarios-edit" value="${escapeAdminHtml(e.horarios || '')}" placeholder="Ej. LMV 4:00 - 6:00 pm">
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="ent-modalidad-edit">Modalidad de pago</label>
            <select class="select-jr" id="ent-modalidad-edit">
              <option value="mensual" ${(e.modalidad_pago || 'mensual') === 'mensual' ? 'selected' : ''}>Mensual</option>
              <option value="quincenal" ${e.modalidad_pago === 'quincenal' ? 'selected' : ''}>Quincenal</option>
              <option value="por_clase" ${e.modalidad_pago === 'por_clase' ? 'selected' : ''}>Por clase</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="ent-pago">Pago Pactado (S/)</label>
            <input class="input-jr" type="number" step="0.50" min="0" id="ent-pago" value="${e.pago_mensual ?? ''}">
          </div>
        </div>
      </div>
      <footer class="alumno-dialog-footer">
        <button type="button" id="ent-btn-cancel" class="btn btn-outline">Cancelar</button>
        <button type="button" id="ent-btn-save" class="btn btn-gold" style="flex:1;">Guardar Cambios</button>
      </footer>
    </dialog>
  `;
  document.body.insertAdjacentHTML('beforeend', html);

  const closeFn = () => {
    document.getElementById('ent-modal')?.remove();
    document.getElementById('ent-modal-backdrop')?.remove();
  };

  document.getElementById('ent-btn-close').onclick = closeFn;
  document.getElementById('ent-btn-cancel').onclick = closeFn;
  document.getElementById('ent-modal-backdrop').onclick = closeFn;
  document.getElementById('ent-btn-save').onclick = async () => {
    const nombreVal = document.getElementById('ent-nom').value.trim();
    if (!nombreVal) {
      showToast('El nombre es obligatorio', 'error');
      return;
    }
    const pagoVal = parseFloat(document.getElementById('ent-pago').value);
    const data = {
      p_entrenador_id: id,
      p_nombre: nombreVal,
      p_apellidos: document.getElementById('ent-ape').value.trim() || null,
      p_telefono: document.getElementById('ent-tel-edit').value.trim() || null,
      p_pago_mensual: Number.isFinite(pagoVal) && pagoVal >= 0 ? pagoVal : null,
      p_sede: document.getElementById('ent-sede-edit').value || null,
      p_horarios: document.getElementById('ent-horarios-edit').value.trim() || null,
      p_modalidad_pago: document.getElementById('ent-modalidad-edit').value || 'mensual'
    };
    const saveBtn = document.getElementById('ent-btn-save');
    saveBtn.disabled = true;
    saveBtn.textContent = 'Guardando...';
    const error = await saveEntrenadorUpdateRpc(data);
    closeFn();
    if (error) return showToast('Error al actualizar entrenador', 'error');
    showToast('Perfil actualizado correctamente');
    loadEntrenadores();
  };
}

async function abrirPagoEntrenadorModal(id) {
  const e = _entrenadoresData.find(x => String(x.id) === String(id));
  if (!e) return;

  const modalId = 'ent-pay-modal';
  document.getElementById(modalId)?.remove();
  document.getElementById(`${modalId}-backdrop`)?.remove();

  const fullName = [e.nombre, e.apellidos].filter(Boolean).join(' ') || 'Entrenador';
  const pactado = Math.max(0, Number(e.pago_mensual || 0));
  const pagado = Math.max(0, Number(e.pagado_mes_actual || 0));
  const falta = pactado > 0 ? Math.max(0, pactado - pagado) : 0;
  const suggested = falta > 0 ? falta : (pactado > 0 ? pactado : '');
  const periodo = getCurrentLimaPeriod();

  const html = `
    <div id="${modalId}-backdrop" style="position:fixed;inset:0;background:rgba(15,23,42,0.75);z-index:9998;backdrop-filter:blur(2px);"></div>
    <dialog id="${modalId}" class="alumno-dialog" style="display:block;z-index:9999;max-width:500px;width:min(94vw,500px);">
      <header class="alumno-dialog-header">
        <div>
          <p class="ficha-eyebrow">Nómina · ${escapeAdminHtml(fullName)}</p>
          <h2>Registrar pago a entrenador</h2>
        </div>
        <button type="button" class="alumno-dialog-close" id="ep-close" aria-label="Cerrar"><svg class="admin-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="../img/admin-icons.svg#close"></use></svg></button>
      </header>
      <div class="alumno-dialog-content" style="display:grid;gap:.95rem;">
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:.8rem;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.5rem;">
          <div><span style="display:block;font-size:.7rem;font-weight:700;color:#64748b;">PACTADO</span><strong>${pactado > 0 ? `S/ ${pactado.toFixed(2)}` : '—'}</strong></div>
          <div><span style="display:block;font-size:.7rem;font-weight:700;color:#64748b;">PAGADO MES</span><strong style="color:#15803d;">S/ ${pagado.toFixed(2)}</strong></div>
          <div><span style="display:block;font-size:.7rem;font-weight:700;color:#64748b;">FALTA</span><strong style="color:${falta > 0 ? '#b91c1c' : '#0f172a'};">${pactado > 0 ? `S/ ${falta.toFixed(2)}` : '—'}</strong></div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="ep-monto">Monto a pagar (S/) *</label>
            <input class="input-jr" id="ep-monto" type="number" step="0.50" min="1" value="${suggested ? Number(suggested).toFixed(2) : ''}" placeholder="Ej. 400.00" style="font-size:1.15rem;font-weight:800;">
          </div>
          <div class="form-group">
            <label class="form-label" for="ep-periodo">Periodo (mes) *</label>
            <input class="input-jr" id="ep-periodo" type="month" value="${periodo}">
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="ep-metodo">Método de pago</label>
            <select class="select-jr" id="ep-metodo">
              <option value="Efectivo">Efectivo</option>
              <option value="Yape">Yape</option>
              <option value="Plin">Plin</option>
              <option value="Transferencia">Transferencia</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="ep-concepto">Concepto</label>
            <input class="input-jr" id="ep-concepto" type="text" value="Pago mensual">
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="ep-notes">Notas (opcional)</label>
          <input class="input-jr" id="ep-notes" type="text" placeholder="Ej. Primera quincena / clases extras">
        </div>
        <p id="ep-error" style="display:none;color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;padding:.65rem .8rem;border-radius:10px;font-size:.86rem;font-weight:700;margin:0;"></p>
      </div>
      <footer class="alumno-dialog-footer">
        <button type="button" class="btn btn-outline" id="ep-cancel">Cancelar</button>
        <button type="button" class="btn btn-gold" id="ep-save" style="flex:1;">Confirmar pago</button>
      </footer>
    </dialog>
  `;
  document.body.insertAdjacentHTML('beforeend', html);

  const closeModal = () => {
    document.getElementById(modalId)?.remove();
    document.getElementById(`${modalId}-backdrop`)?.remove();
  };
  document.getElementById('ep-close').onclick = closeModal;
  document.getElementById('ep-cancel').onclick = closeModal;
  document.getElementById(`${modalId}-backdrop`).onclick = closeModal;

  document.getElementById('ep-save').onclick = async () => {
    const errEl = document.getElementById('ep-error');
    const saveBtn = document.getElementById('ep-save');
    errEl.style.display = 'none';

    const monto = parseFloat(document.getElementById('ep-monto').value);
    const periodoMes = document.getElementById('ep-periodo').value || periodo;
    const metodo = document.getElementById('ep-metodo').value || 'Efectivo';
    const concepto = document.getElementById('ep-concepto').value.trim() || 'Pago mensual';
    const notes = document.getElementById('ep-notes').value.trim() || null;

    if (!Number.isFinite(monto) || monto <= 0) {
      errEl.textContent = 'Ingresa un monto válido mayor a 0.';
      errEl.style.display = 'block';
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = 'Registrando...';
    try {
      const { error } = await window.supabaseClient.rpc('admin_register_coach_payment', {
        p_entrenador_id: String(id),
        p_monto: monto,
        p_metodo: metodo,
        p_concepto: concepto,
        p_periodo_mes: periodoMes,
        p_notes: notes
      });
      if (error) {
        if (isCoachMigrationMissingError(error)) {
          throw new Error('Aplica la migración SQL 20261210_mejoras_admin_completo.sql para activar los pagos a entrenadores.');
        }
        throw error;
      }
      closeModal();
      showToast(`Pago de S/ ${monto.toFixed(2)} registrado.`);
      loadEntrenadores();
    } catch (err) {
      errEl.textContent = err?.message || 'No se pudo registrar el pago.';
      errEl.style.display = 'block';
      saveBtn.disabled = false;
      saveBtn.textContent = 'Confirmar pago';
    }
  };
}

async function abrirHistorialPagosEntrenador(id) {
  const e = _entrenadoresData.find(x => String(x.id) === String(id));
  if (!e) return;

  const modalId = 'ent-history-modal';
  document.getElementById(modalId)?.remove();
  document.getElementById(`${modalId}-backdrop`)?.remove();

  const fullName = [e.nombre, e.apellidos].filter(Boolean).join(' ') || 'Entrenador';
  const html = `
    <div id="${modalId}-backdrop" style="position:fixed;inset:0;background:rgba(15,23,42,0.75);z-index:9998;backdrop-filter:blur(2px);"></div>
    <dialog id="${modalId}" class="alumno-dialog" style="display:block;z-index:9999;max-width:560px;width:min(94vw,560px);">
      <header class="alumno-dialog-header">
        <div>
          <p class="ficha-eyebrow">Historial de nómina</p>
          <h2>${escapeAdminHtml(fullName)}</h2>
        </div>
        <button type="button" class="alumno-dialog-close" id="eh-close" aria-label="Cerrar"><svg class="admin-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="../img/admin-icons.svg#close"></use></svg></button>
      </header>
      <div class="alumno-dialog-content" id="eh-body" style="max-height:60vh;overflow:auto;">
        <div class="esq">Cargando…</div>
      </div>
      <footer class="alumno-dialog-footer">
        <button type="button" class="btn btn-outline" id="eh-cerrar" style="width:100%;">Cerrar</button>
      </footer>
    </dialog>
  `;
  document.body.insertAdjacentHTML('beforeend', html);

  const closeModal = () => {
    document.getElementById(modalId)?.remove();
    document.getElementById(`${modalId}-backdrop`)?.remove();
  };
  document.getElementById('eh-close').onclick = closeModal;
  document.getElementById('eh-cerrar').onclick = closeModal;
  document.getElementById(`${modalId}-backdrop`).onclick = closeModal;

  const body = document.getElementById('eh-body');
  try {
    const { data, error } = await window.supabaseClient.rpc('admin_list_coach_payments', {
      p_entrenador_id: String(id)
    });
    if (error) {
      if (isCoachMigrationMissingError(error)) {
        body.innerHTML = '<p style="color:#92400e;background:#fffbeb;border:1px solid #fde68a;padding:.85rem;border-radius:10px;">El historial de pagos estará disponible cuando apliques la migración <code>20261210_mejoras_admin_completo.sql</code>.</p>';
        return;
      }
      throw error;
    }
    const items = Array.isArray(data) ? data : [];
    if (!items.length) {
      body.innerHTML = '<p style="color:#475569;">Aún no hay pagos registrados para este entrenador.</p>';
      return;
    }
    const total = items.reduce((sum, it) => sum + Number(it.monto || 0), 0);
    body.innerHTML = `
      <div style="margin-bottom:.85rem;padding:.75rem 1rem;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;display:flex;justify-content:space-between;align-items:center;">
        <span style="font-size:.85rem;font-weight:700;color:#475569;">Total histórico (${items.length} ${items.length === 1 ? 'pago' : 'pagos'})</span>
        <strong style="font-size:1.15rem;color:#15803d;">S/ ${total.toFixed(2)}</strong>
      </div>
      <div style="display:grid;gap:.55rem;">
        ${items.map(p => {
          const fecha = p.paid_at
            ? new Date(p.paid_at).toLocaleString('es-PE', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
            : '—';
          return `
            <div style="padding:.75rem .9rem;border:1px solid #e2e8f0;border-radius:12px;display:flex;justify-content:space-between;align-items:flex-start;gap:.75rem;">
              <div style="min-width:0;">
                <strong style="display:block;color:#0f172a;font-size:.94rem;">${escapeAdminHtml(p.concepto || 'Pago mensual')} (${escapeAdminHtml(p.periodo_mes || '')})</strong>
                <small style="display:block;color:#64748b;font-size:.78rem;">${escapeAdminHtml(fecha)} · ${escapeAdminHtml(p.metodo_pago || 'Efectivo')}</small>
                ${p.notes ? `<small style="display:block;color:#475569;font-size:.78rem;margin-top:.2rem;">${escapeAdminHtml(p.notes)}</small>` : ''}
              </div>
              <strong style="color:#15803d;font-size:1rem;white-space:nowrap;">S/ ${Number(p.monto || 0).toFixed(2)}</strong>
            </div>`;
        }).join('')}
      </div>`;
  } catch (err) {
    body.innerHTML = `<p style="color:#b91c1c;">No se pudo cargar el historial: ${escapeAdminHtml(err?.message || 'Error de conexión')}</p>`;
  }
}

async function toggleEntrenador(id, nombre, reactivar) {
  if (!confirm(`¿${reactivar ? 'Reactivar' : 'Desactivar'} a ${nombre}?`)) return;
  const { error } = await window.supabaseClient.rpc('admin_set_entrenador_active', {
    p_entrenador_id: id,
    p_is_active: reactivar
  });
  if (error) return showToast('No se pudo actualizar', 'error');
  showToast('Actualizado');
  loadEntrenadores();
}


// ── MANUFACTURA: PLANCHA DE PRODUCCIÓN QR ─────────────────────────

async function imprimirPlanchaQRs() {
  let datos = alumnosData;
  if (!datos || datos.length === 0) {
    try {
      const { data, error } = await window.supabaseClient.from('students').select('*').order('full_name');
      if (error) throw error;
      datos = data || [];
      alumnosData = datos;
    } catch {
      showToast('Error al obtener alumnos. Verifica tu conexión.', 'error');
      return;
    }
  }

  const activos = datos.filter(a => a.is_active);
  if (activos.length === 0) {
    showToast('No hay alumnos activos para imprimir.', 'error');
    return;
  }

  const win = window.open('', '_blank');
  if (!win) {
    showToast('Popup bloqueado. Permite popups en la barra de tu navegador.', 'error');
    return;
  }

  win.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8">
    <title>Generando Plancha...</title>
    <style>body{font-family:'Segoe UI',sans-serif;background:#fff;display:flex;flex-direction:column;
    align-items:center;justify-content:center;height:100vh;margin:0;color:#333}
    .spinner{border:4px solid #eee;border-top:4px solid #d4a017;border-radius:50%;width:40px;height:40px;
    animation:spin 1s linear infinite;margin-bottom:1rem}
    @keyframes spin{to{transform:rotate(360deg)}}
    h2{font-size:1.3rem;margin:0}</style></head>
    <body><div class="spinner"></div><h2><svg class="admin-icon" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="../img/admin-icons.svg#clock"></use></svg> Cargando ${activos.length} QRs...</h2></body></html>`);

  showToast(`Generando plancha para ${activos.length} alumnos...`, 'ok');

  const items = [];
  for (const a of activos) {
    try {
      let codeStr = a.id;
      const { data, error: credentialReadError } = await window.supabaseClient.from('credentials').select('code').eq('student_id', a.id).eq('is_active', true).limit(1);
      if (!credentialReadError && data && data.length > 0) {
        codeStr = data[0].code;
      } else if (!credentialReadError) {
        const generatedCode = await generate_jrs_code(a.id, a.full_name, a.valid_until);
        const { error: credentialInsertError } = await window.supabaseClient.from('credentials').insert({student_id: a.id, code: generatedCode, is_active: true});
        if (!credentialInsertError) codeStr = generatedCode;
      }
      items.push({
        name: a.full_name,
        code: codeStr,
        portalUrl: getPortalCredentialUrl(codeStr),
        dni: a.dni || ''
      });
    } catch (e) {
      console.warn(`Error procesando a ${a.full_name}:`, e);
    }
  }

  if (items.length === 0) {
    win.document.open();
    win.document.write('<html><body><h2><svg class="admin-icon" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="../img/admin-icons.svg#error"></use></svg> No se pudo obtener ningún QR.</h2></body></html>');
    win.document.close();
    return;
  }

  const CIRCLE = 48;
  const GAP = 2;
  const QR_SIZE = 28;

  let html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Plancha QR — JR Stars (${items.length} stickers)</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Segoe UI', Arial, sans-serif;
      background: #fff; color: #000;
      padding: 0;
    }
    .toolbar {
      position: sticky; top: 0; z-index: 100;
      background: #111; color: #fff; padding: 12px 20px;
      display: flex; align-items: center; gap: 16px; flex-wrap: wrap;
    }
    .toolbar h2 { font-size: 1rem; color: #d4a017; margin-right: auto; }
    .toolbar label { font-size: .85rem; color: #aaa; }
    .toolbar select {
      background: #222; color: #fff; border: 1px solid #444;
      padding: 6px 10px; border-radius: 6px; font-size: .85rem; cursor: pointer;
    }
    .toolbar button {
      background: #d4a017; color: #000; border: none;
      padding: 8px 20px; border-radius: 6px; font-weight: bold;
      cursor: pointer; font-size: .9rem;
    }
    .toolbar button:hover { background: #e8b420; }
    .page-sheet {
      padding: ${GAP}mm;
    }
    .grid {
      display: flex; flex-wrap: wrap;
      gap: ${GAP}mm;
      justify-content: flex-start;
      align-content: flex-start;
    }
    .sticker {
      width: ${CIRCLE}mm; height: ${CIRCLE}mm;
      border-radius: 50%;
      border: 0.4mm dashed #bbb;
      display: flex; flex-direction: column;
      align-items: center; justify-content: center;
      overflow: hidden;
      page-break-inside: avoid;
    }
    .qr-img { width: ${QR_SIZE}mm; height: ${QR_SIZE}mm; margin-bottom: 2mm; }
    .name {
      font-size: 9pt; font-weight: bold; text-align: center;
      width: 90%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .dni { font-size: 7.5pt; color: #555; }
    @media print {
      .toolbar { display: none !important; }
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      @page { margin: 0; }
      .page-sheet { padding: 5mm; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <h2><svg class="admin-icon" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="../img/admin-icons.svg#printer"></use></svg> Plancha QR (${items.length})</h2>
    <button onclick="window.print()">Imprimir Ahora</button>
  </div>
  <div class="page-sheet">
    <div class="grid">
      ${items.map(item => `
        <div class="sticker">
          <img class="qr-img" src="${window.JrQrLocal.toDataUrl(item.portalUrl)}" />
          <div class="name">${escapeAdminHtml(item.name)}</div>
          <div class="dni">${escapeAdminHtml(item.dni || '')}</div>
        </div>
      `).join('')}
    </div>
  </div>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
}
