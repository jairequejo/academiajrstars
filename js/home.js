// home/home.js — Portal público JR Stars

// ── HELPERS ──────────────────────────────────────────
const $ = id => document.getElementById(id);

function extractPortalCredential(value) {
    let raw = String(value || '').replace(/[\x00-\x1F\x7F-\x9F]/g, '').trim();
    if (!raw) return '';
    try {
        const url = new URL(raw);
        raw = url.searchParams.get('dni') || url.searchParams.get('code') || raw;
    } catch {
        const match = raw.match(/[?&](?:dni|code)=([^&]+)/i);
        if (match) {
            try { raw = decodeURIComponent(match[1]); } catch { raw = match[1]; }
        }
    }
    return raw.trim();
}


// Dates for attendance/payment always use the academy calendar in Lima.
function getPortalTodayISO(now = new Date()) {
 return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
function shiftPortalISO(iso,days) {
 const date=new Date(iso+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+days);return date.toISOString().slice(0,10);
}
function getPortalPaymentState(validUntil,today=getPortalTodayISO()) {
 const value=String(validUntil||'').slice(0,10);
 const date=/^\d{4}-\d{2}-\d{2}$/.test(value)?new Date(value+'T12:00:00Z'):null;
 if(!date||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==value) return {estado_pago:'en-plazo',limite_plazo:null};
 const limit=shiftPortalISO(value,15);
 return {estado_pago:value>=today?'al-dia':today<=limit?'en-plazo':'bloqueado',limite_plazo:limit};
}
// sinClase: fechas en que la academia no tuvo clases; no cuentan como falta.
function getPortalAttendanceSummary(records,horario,today=getPortalTodayISO(),sinClase=new Set()) {
 const dates=[...new Set((Array.isArray(records)?records:[]).map(row=>{
  const date=new Date(row.created_at);return Number.isFinite(date.getTime())?getPortalTodayISO(date):null;
 }).filter(date=>date&&date<=today))].sort().reverse();
 const scheduled={LMV:[1,3,5],LXS:[1,3,6],MJS:[2,4,6]}[String(horario||'').trim().toUpperCase()];let streak=0;
 if(scheduled&&dates.length){
  const present=new Set(dates),first=dates.at(-1)>shiftPortalISO(today,-365)?dates.at(-1):shiftPortalISO(today,-365);
  for(let day=today;day>=first;day=shiftPortalISO(day,-1)){
   if(!scheduled.includes(new Date(day+'T12:00:00Z').getUTCDay())&&!present.has(day))continue;
   if((day===today||sinClase.has(day))&&!present.has(day))continue;
   if(!present.has(day))break;streak++;
  }
 }
 return {dates,streak,scheduleKnown:Boolean(scheduled)};
}
function setPortalLookupMessage(message){
 const box=$('err');if(!box)return;let detail=$('portal-lookup-message');
 if(!detail){detail=document.createElement('p');detail.id='portal-lookup-message';box.appendChild(detail);}
 detail.textContent=message;box.classList.remove('hidden');
}
let portalLookupRequest=0;

// ── MODO DEMO (sin Supabase) ─────────────────────────
// Código de prueba que dibuja una ficha de EJEMPLO, marcada como DEMO.
// No consulta ninguna tabla ni muestra datos de menores reales.
const PORTAL_DEMO_CODE = '00000000';

// Códigos de prueba: además del estado "al día" se puede revisar el mes en curso
// con el pago aún dentro del plazo y el caso ya bloqueado.
const PORTAL_DEMO_CODES = {
    '00000000': null,
    '11111111': 'en-plazo',
    '22222222': 'bloqueado'
};

function isDemoCode(value) {
    return Object.prototype.hasOwnProperty.call(PORTAL_DEMO_CODES, String(value || '').trim());
}

function demoEstadoPago(value) {
    const key = String(value || '').trim();
    return isDemoCode(key) ? PORTAL_DEMO_CODES[key] : null;
}

function buildDemoBio() {
    // Índice 0 = control más reciente (progreso creciente hacia el presente).
    const talla  = [1.36, 1.34, 1.33, 1.32];
    const peso   = [28.2, 27.9, 27.6, 27.4];
    const salto  = [28.5, 27, 25.5, 24];
    const sprint = [2.96, 2.99, 3.02, 3.05];
    const hoy = new Date();
    const out = [];
    for (let i = 0; i < 4; i++) {
        const f = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
        out.push({
            fecha: `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}`,
            talla: talla[i], peso: peso[i],
            salto_cm: salto[i], sprint_10m_seg: sprint[i]
        });
    }
    return out;
}

function buildPortalDemoLookup(estadoPago) {
    const hoy = new Date();
    // Lunes, miércoles y viernes de los últimos meses, con una falta cada nueve.
    const diasAtras = Array.from({ length: 125 }, (_, n) => n)
        .filter(n => [1, 3, 5].includes(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - n).getDay()))
        .filter((_, i) => i % 9 !== 8);
    return {
        found: true,
        student: {
            id: '00000000-0000-0000-0000-000000000000',
            full_name: 'Jugador de Prueba',
            categoria: '2015',
            sede: 'Sede demo',
            horario: 'LMV',
            turno: 'Tarde',
            grupo: 'A',
            batido_credits: 3,
            valid_until: '2026-12-31',
            demo_estado_pago: estadoPago || null,
            is_active: true,
            demo: true
        },
        attendance: diasAtras.map(n => {
            const f = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - n, 18, 30);
            return { created_at: f.toISOString() };
        }),
        biometria: buildDemoBio()
    };
}

function marcarDemo(activo, estado) {
    let banner = document.getElementById('portal-demo-banner');
    if (!activo) { if (banner) banner.remove(); return; }
    if (!banner) {
        banner = document.createElement('div');
        banner.id = 'portal-demo-banner';
        banner.setAttribute('role', 'status');
        banner.style.cssText = 'position:relative;z-index:60;text-align:center;' +
            'background:#76263a;color:#fff;border-bottom:1px solid rgba(244,132,125,.5);' +
            'font:700 11px/1.2 Inter,system-ui,sans-serif;letter-spacing:.12em;' +
            'text-transform:uppercase;padding:9px 14px';
        document.body.insertBefore(banner, document.body.firstChild);
    }
    const etiqueta = estado === 'en-plazo'
        ? 'pago pendiente dentro del plazo'
        : estado === 'bloqueado' ? 'mensualidad vencida' : 'al día';
    banner.textContent = `Modo demo · datos de ejemplo (${etiqueta}), no es un alumno real`;
}

// ── INIT ─────────────────────────────────────────────
// ── SESIÓN DEL JUGADOR ───────────────────────────────
// La sesión queda abierta en el dispositivo para que el jugador no tenga
// que escribir su código cada vez. Caduca sola y se cierra con "Salir".
const PORTAL_SESSION_DAYS = 30;

function guardarSesion(code) {
    try {
        localStorage.setItem('jrstars_portal_session', JSON.stringify({ code: String(code), t: Date.now() }));
    } catch (e) { /* sin almacenamiento */ }
}

function leerSesion() {
    let raw = null;
    try { raw = localStorage.getItem('jrstars_portal_session'); } catch (e) { return null; }
    if (!raw) return null;
    if (!raw.trim().startsWith('{')) { try { localStorage.removeItem('jrstars_portal_session'); } catch {} return null; }
    try {
        const data = JSON.parse(raw);
        if (!data || !data.code) return null;
        if (!Number.isFinite(Number(data.t)) || Number(data.t) > Date.now() || Date.now() - Number(data.t || 0) > PORTAL_SESSION_DAYS * 86400000) {
            localStorage.removeItem('jrstars_portal_session');
            return null;
        }
        return String(data.code);
    } catch (e) {
        return null;
    }
}

document.addEventListener('DOMContentLoaded', () => {
    // Leer ?code= de la URL (viene de chip NFC)
    const urlParams = new URLSearchParams(window.location.search);
    const nfcCode = window.portalEntryCredential || urlParams.get('dni') || urlParams.get('code');
    delete window.portalEntryCredential;
    if (nfcCode) {
        window.history.replaceState({}, '', window.location.pathname);
        handleScanCode(nfcCode.trim());
    } else {
        const storedCode = leerSesion();
        if (storedCode) {
            const dniEl = document.getElementById('dni');
            if (dniEl) dniEl.value = storedCode;
            setTimeout(buscar, 100);
        }
    }

    initNFC();
    const dniInput = $('dni');
    dniInput?.addEventListener('keydown', event => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        buscar();
    });

    document.addEventListener('click', event => {
        if (event.target.closest('[data-jota-player]')) return;
        const stage = event.target.closest('[data-jota-epic]');
        if (!stage) return;
        stage.classList.remove('is-boost');
        void stage.offsetWidth;
        stage.classList.add('is-boost');
        window.clearTimeout(stage._boostTimer);
        stage._boostTimer = window.setTimeout(() => stage.classList.remove('is-boost'), 700);
    });
});

// ── BUSCAR POR DNI ────────────────────────────────────
async function buscar() {
    const dniEl = $('dni');
    const btn   = $('btnC');
    const errEl = $('err');
    const ldEl  = $('ld');
    if (!dniEl) return;
    const request = ++portalLookupRequest;

    const dni_or_id = extractPortalCredential(dniEl.value);
    dniEl.value = dni_or_id;
    if (errEl) errEl.classList.add('hidden');

    if (dni_or_id.length < 8) {
        setPortalLookupMessage('Ingresa un DNI de 8 dígitos o el código completo de la credencial.');
        dniEl.style.borderBottomColor = 'var(--red)';
        setTimeout(() => dniEl.style.borderBottomColor = '', 900);
        return;
    }

    if (btn) btn.disabled = true;
    if (ldEl) ldEl.classList.remove('hidden');

    try {
        // Consulta mediada por RPC: el rol anónimo ya no lee las tablas directamente.
        // portal_lookup devuelve SOLO el alumno buscado (por código, UUID o DNI).
        // Con el código demo no se consulta nada: se dibuja una ficha de ejemplo.
        const demoMode = isDemoCode(dni_or_id);
        const demoEstado = demoEstadoPago(dni_or_id);
        let _portalLook = null;
        let diasSinClase = [];
        let stErr = null;
        if (demoMode) {
            _portalLook = buildPortalDemoLookup(demoEstado);
        } else {
            const [resp, libres] = await Promise.all([
                window.supabaseClient.rpc('portal_lookup', { p_query: dni_or_id }),
                // Si esta lectura falla, la ficha se muestra igual.
                Promise.resolve(window.supabaseClient.from('dias_sin_clase').select('fecha, sede')).catch(() => null)
            ]);
            diasSinClase = libres?.data || [];
            _portalLook = resp.data;
            stErr = resp.error;
        }
        if (request !== portalLookupRequest) return;
        if (stErr) throw stErr;
        marcarDemo(demoMode, demoEstado);

        const stData = (_portalLook && _portalLook.found) ? [_portalLook.student] : [];
        if (!stData || stData.length === 0) {
            if (ldEl) ldEl.classList.add('hidden');
            if (btn) btn.disabled = false;
            if (errEl) {
                errEl.classList.remove('hidden');
                setPortalLookupMessage('No encontramos una ficha activa con ese DNI o código. Revisa el dato o contacta a la academia.');
                errEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
            return;
        }
        
        const student = stData[0];
        const todayISO=getPortalTodayISO();
        const hoy=new Date(todayISO+'T12:00:00Z');
        const payment=getPortalPaymentState(student.valid_until,todayISO);
        const estado_pago=student.demo_estado_pago||payment.estado_pago;
        const debe=estado_pago==='bloqueado';
        const limitePlazoISO=payment.limite_plazo;
        const sedeAlumno=String(student.sede||'').trim().toLowerCase();
        const sinClase=new Set(diasSinClase.filter(d=>!d.sede||String(d.sede).trim().toLowerCase()===sedeAlumno).map(d=>d.fecha));
        const attendanceSummary=getPortalAttendanceSummary(_portalLook?.attendance,student.horario,todayISO,sinClase);
        const racha=attendanceSummary.streak;
        const fechas_ord=attendanceSummary.dates.map(date=>new Date(date+'T12:00:00Z'));

        const total_sesiones = fechas_ord.length;
        const sesiones_mes = fechas_ord.filter(fecha =>
            fecha.getUTCFullYear() === hoy.getUTCFullYear() && fecha.getUTCMonth() === hoy.getUTCMonth()
        ).length;
        const ultima_sesion = fechas_ord.length
            ? fechas_ord[0].toLocaleDateString('es-PE', { day: '2-digit', month: 'short', timeZone:'UTC' }).replace('.', '')
            : '—';

        // Ritmo por mes: seis cubos con los días de asistencia realmente
        // registrados. Es el único gráfico del portal que sale de la asistencia
        // y no de una medición corporal.
        const meses = (() => {
            const base = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), 1));
            const cubos = [];
            for (let i = 5; i >= 0; i--) {
                const d0 = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - i, 1));
                cubos.push({ y: d0.getUTCFullYear(), m: d0.getUTCMonth(), n: 0 });
            }
            for (const f of fechas_ord) {
                const c = cubos.find(x => x.y === f.getUTCFullYear() && x.m === f.getUTCMonth());
                if (c) c.n += 1;
            }
            return cubos;
        })();
        
        const bioData = (_portalLook && _portalLook.biometria) ? _portalLook.biometria : [];
            
        let historial = [];
        let talla_actual = null;
        let peso_actual = null;
        let delta_talla = null;
        let delta_peso = null;
        
        if (bioData && bioData.length > 0) {
            const ultimo = bioData[0];
            talla_actual = ultimo.talla != null ? `${ultimo.talla}m` : null;
            peso_actual = ultimo.peso != null ? `${ultimo.peso}kg` : null;
            
            if (bioData.length >= 2) {
                const anterior = bioData[1];
                if (ultimo.talla != null && anterior.talla != null) {
                    const diff = parseFloat(ultimo.talla) - parseFloat(anterior.talla);
                    const diffCm = Math.round(diff * 100);
                    delta_talla = diff >= 0 ? `+${diffCm}cm` : `${diffCm}cm`;
                }
                if (ultimo.peso != null && anterior.peso != null) {
                    const diff = parseFloat(ultimo.peso) - parseFloat(anterior.peso);
                    const rounded = Math.round(diff * 10) / 10;
                    delta_peso = `${rounded > 0 ? '+' : ''}${rounded}kg`;
                }
            }
            
            historial = bioData.map(r => ({
                fecha: r.fecha,
                talla: r.talla != null ? Number.parseFloat(r.talla) : null,
                peso: r.peso != null ? Number.parseFloat(r.peso) : null,
                salto_cm: r.salto_cm != null ? Number.parseFloat(r.salto_cm) : null,
                sprint_10m_seg: r.sprint_10m_seg != null ? Number.parseFloat(r.sprint_10m_seg) : null,
                sprint_20m_seg: r.tiempo_sprint != null ? Number.parseFloat(r.tiempo_sprint) : null
            }));
        }
        
        const data = {
            full_name: student.full_name,
            category: student.categoria ? `Categoría ${student.categoria}` : 'Jugador JR Stars',
            sede: student.sede,
            horario: student.horario,
            grupo: student.grupo,
            turno: student.turno,
            foto_url: student.foto_url || null,
            training_group: student.training_group || null,
            batido_credits: student.batido_credits,
            valid_until: student.valid_until || null,
            estado_pago,
            limite_plazo: limitePlazoISO,
            debe,
            racha,
            racha_disponible: attendanceSummary.scheduleKnown,
            total_sesiones,
            sesiones_mes,
            ultima_sesion,
            meses,
            registros_fisicos: historial.length,
            talla_actual,
            peso_actual,
            delta_talla,
            delta_peso,
            historial_biometrico: historial
        };
        
        if (ldEl) ldEl.classList.add('hidden');
        if (btn) btn.disabled = false;

        renderCard(data);
        mostrarPaneles('ficha');
        // El código demo no se recuerda: en la próxima visita el portal arranca limpio.
        if (!demoMode) guardarSesion(dni_or_id);
        dniEl.value = '';
        window.scrollTo({ top: 0, behavior: 'smooth' });

    } catch (e) {
        if (request !== portalLookupRequest) return;
        console.error('No se pudo consultar el portal.');
        if (ldEl) ldEl.classList.add('hidden');
        if (btn) btn.disabled = false;
        setPortalLookupMessage('No pudimos consultar la ficha. Revisa tu conexión e inténtalo nuevamente.');
    }
}

// ── NAVEGACIÓN ENTRE PANELES ──────────────────────────
function mostrarPaneles(vista) {
    const robots = document.getElementById('portal-robots');
    if (robots) {
        robots.content = vista === 'ficha' || window.portalPrivateEntry
            ? 'noindex, nofollow, noarchive'
            : 'index, follow, max-image-preview:large, max-snippet:-1';
    }
    const p1 = $('p1'), p2 = $('p2'), p3 = $('p3'), info = $('portal-info');
    document.body.classList.toggle('portal-player-view', vista === 'ficha');
    if (vista === 'ficha') {
        if (p1) p1.classList.add('hidden');
        if (info) info.classList.add('hidden');
        if (p2) p2.classList.remove('hidden');
        if (p3) p3.classList.remove('hidden');
    } else {
        if (p1) p1.classList.remove('hidden');
        if (info) info.classList.remove('hidden');
        if (p2) p2.classList.add('hidden');
        if (p3) p3.classList.add('hidden');
    }
}

function openMetricModal(key, unit, label) {
    if (!window._currentHistoryData) return;
    
    const history = window._currentHistoryData.filter(item => Number.isFinite(item[key]));
    if (!history.length) return;
    
    let modal = document.getElementById('metric-history-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'metric-history-modal';
        modal.className = 'portal-scanner-modal';
        modal.innerHTML = `
          <div class="metric-modal-content" onclick="event.stopPropagation()">
            <div class="metric-modal-head">
               <h3 id="mhm-title"></h3>
               <button onclick="closeMetricModal()" class="metric-modal-close" aria-label="Cerrar">×</button>
            </div>
            <div id="mhm-list" class="pc-history-list"></div>
          </div>
        `;
        document.body.appendChild(modal);
        modal.onclick = closeMetricModal;
    }
    
    document.getElementById('mhm-title').textContent = label;
    
    const listHtml = history.map((item, index) => `
        <div class="pc-history-row${index === 0 ? ' is-latest' : ''}">
          <div>
            <span>${index === 0 ? 'ÚLTIMO CONTROL' : 'CONTROL'}</span>
            <strong>${escapePortalHtml(item.fecha || 'Sin fecha')}</strong>
          </div>
          <div class="mhm-val">${item[key]}${unit}</div>
        </div>
    `).join('');
    
    document.getElementById('mhm-list').innerHTML = listHtml;
    modal.classList.remove('hidden');
}

function closeMetricModal() {
    const modal = document.getElementById('metric-history-modal');
    if (modal) modal.classList.add('hidden');
}

// ── NOVEDADES DE LA SESIÓN ───────────────────────────
const PORTAL_NOTIF_SEEN = 'jrstars_portal_notif_seen';

function publicarNotif(items) {
    window._portalNotifs = Array.isArray(items) ? items : [];
    const seen = (() => {
        try { return new Set(JSON.parse(localStorage.getItem(PORTAL_NOTIF_SEEN) || '[]')); }
        catch { return new Set(); }
    })();
    const pendientes = window._portalNotifs.filter(n => !seen.has(n.id)).length;
    document.querySelectorAll('[data-notif-dot]').forEach(dot => { dot.hidden = pendientes === 0; });
    const panel = $('portal-notif');
    if (panel && !panel.classList.contains('hidden')) pintarNotif();
}

function pintarNotif() {
    const list = $('portal-notif-list');
    if (!list) return;
    const items = Array.isArray(window._portalNotifs) ? window._portalNotifs : [];
    if (!items.length) {
        list.innerHTML = '<p class="portal-notif-empty">Todavía no hay novedades. Cuando se registre un control, una racha o un cambio en la mensualidad, aparecerá aquí.</p>';
        return;
    }
    list.innerHTML = items.map(n => `
        <article class="portal-notif-item" data-tone="${escapePortalHtml(n.tone || 'info')}">
          <span class="portal-notif-bullet" aria-hidden="true"></span>
          <div>
            <strong>${escapePortalHtml(n.title)}</strong>
            <p>${escapePortalHtml(n.body)}</p>
            ${n.tag ? `<small>${escapePortalHtml(n.tag)}</small>` : ''}
          </div>
        </article>`).join('');
}

function marcarNotifVistas() {
    const items = Array.isArray(window._portalNotifs) ? window._portalNotifs : [];
    try { localStorage.setItem(PORTAL_NOTIF_SEEN, JSON.stringify(items.map(n => n.id))); } catch (e) { /* sin almacenamiento */ }
    document.querySelectorAll('[data-notif-dot]').forEach(dot => { dot.hidden = true; });
}

function abrirNotif() {
    const panel = $('portal-notif');
    if (!panel) return;
    window._notifReturnFocus = document.activeElement;
    pintarNotif();
    panel.classList.remove('hidden');
    $('portal-notif-backdrop')?.classList.remove('hidden');
    document.body.classList.add('portal-notif-open');
    document.querySelectorAll('[aria-controls="portal-notif"]').forEach(b => b.setAttribute('aria-expanded', 'true'));
    marcarNotifVistas();
    panel.querySelector('.portal-notif-close')?.focus({ preventScroll: true });
}

function cerrarNotif() {
    const panel = $('portal-notif');
    if (!panel || panel.classList.contains('hidden')) return;
    panel.classList.add('hidden');
    $('portal-notif-backdrop')?.classList.add('hidden');
    document.body.classList.remove('portal-notif-open');
    document.querySelectorAll('[aria-controls="portal-notif"]').forEach(b => b.setAttribute('aria-expanded', 'false'));
    const back = window._notifReturnFocus;
    window._notifReturnFocus = null;
    if (back && typeof back.focus === 'function') back.focus({ preventScroll: true });
}

document.addEventListener('keydown', event => {
    if (event.key === 'Escape') cerrarNotif();
});

function volver() {
    portalLookupRequest++;
    try { localStorage.removeItem('jrstars_portal_session'); } catch {}
    closeMetricModal();
    if($('card-wrap'))$('card-wrap').replaceChildren();
    window._currentHistoryData=[];window._shareData=null;window._currentPlayerShareName='';
    resetShareDownload();
    $('ld')?.classList.add('hidden');
    if($('btnC'))$('btnC').disabled=false;
    marcarDemo(false);
    cerrarNotif();
    window._portalNotifs = [];
    const who = $('pt-nav-who');
    if (who) { who.textContent = ''; who.hidden = true; }
    document.body.classList.remove('portal-locked-view');
    mostrarPaneles('buscar');
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ── SCANNER QR ────────────────────────────────────────
let qrScanner = null;
let qrLocalizationObserver = null;

function localizePortalScanner() {
    const labels = {
        'html5-qrcode-button-camera-permission': 'PERMITIR CÁMARA',
        'html5-qrcode-button-camera-start': 'INICIAR CÁMARA',
        'html5-qrcode-button-camera-stop': 'DETENER CÁMARA',
        'html5-qrcode-anchor-scan-type-change': 'ESCANEAR DESDE UNA FOTO',
        'html5-qrcode-button-file-selection': 'ELEGIR FOTO'
    };
    Object.entries(labels).forEach(([id, label]) => {
        const control = document.getElementById(id);
        if (control && control.textContent !== label) control.textContent = label;
    });
}

function toggleScanner() {
    const container = $('scanner-container');
    if (!container) return;
    const opening = container.classList.contains('hidden');
    container.setAttribute('aria-hidden', String(!opening));
    document.body.classList.toggle('portal-scanner-open', opening);

    if (opening) {
        container.classList.remove('hidden');
        if (!qrScanner) {
            qrScanner = new Html5QrcodeScanner('reader', {
                fps: 15,
                qrbox: (viewWidth, viewHeight) => {
                    const size = Math.floor(Math.min(viewWidth, viewHeight) * .72);
                    return { width: size, height: size };
                },
                rememberLastUsedCamera: true,
                aspectRatio: 1
            });
            qrScanner.render(
                (decodedText) => {
                    try { if (qrScanner.getState() !== 3) qrScanner.pause(true); } catch {}
                    toggleScanner();
                    handleScanCode(decodedText);
                },
                () => {}
            );
            localizePortalScanner();
            const reader = $('reader');
            if (reader && !qrLocalizationObserver) {
                qrLocalizationObserver = new MutationObserver(localizePortalScanner);
                qrLocalizationObserver.observe(reader, { childList: true, subtree: true });
            }
        } else {
            try { if (qrScanner.getState() === 3) qrScanner.resume(); } catch {}
        }
    } else {
        container.classList.add('hidden');
        try { if (qrScanner && qrScanner.getState() !== 3) qrScanner.pause(true); } catch {}
    }
}

document.addEventListener('keydown', event => {
    const scanner = $('scanner-container');
    if (event.key === 'Escape' && scanner && !scanner.classList.contains('hidden')) toggleScanner();
});

// ── HANDLE CÓDIGO (QR o NFC) ──────────────────────────
function handleScanCode(rawCode) {
    const raw = extractPortalCredential(rawCode);

    const dniEl = $('dni');
    if (dniEl) dniEl.value = raw;
    buscar();
}

// ── NFC ───────────────────────────────────────────────
const NDEF_URI_PREFIXES_HOME = [
    '', 'http://www.', 'https://www.', 'http://', 'https://',
    'tel:', 'mailto:', 'ftp://anonymous:anonymous@', 'ftp://ftp.',
    'ftps://', 'sftp://', 'smb://', 'nfs://', 'ftp://', 'dav://',
    'news:', 'telnet://', 'imap:', 'rtsp://', 'urn:', 'pop:', 'sip:',
    'sips:', 'tftp:', 'btspp://', 'btl2cap://', 'btgoep://',
    'tcpobex://', 'irdaobex://', 'file://', 'urn:epc:id:',
    'urn:epc:tag:', 'urn:epc:pat:', 'urn:epc:raw:', 'urn:epc:', 'urn:nfc:',
];

function _homeNfcExtract(record) {
    let fullText = null;
    try {
        if (record.recordType === 'url') {
            const bytes = new Uint8Array(record.data.buffer, record.data.byteOffset, record.data.byteLength);
            fullText = (NDEF_URI_PREFIXES_HOME[bytes[0]] ?? '') + new TextDecoder('utf-8').decode(bytes.slice(1)).trim();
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
    return fullText || null;
}

async function initNFC() {
    if (!('NDEFReader' in window)) return;
    try {
        const ndef = new NDEFReader();
        await ndef.scan();
        ndef.addEventListener('reading', ({ message }) => {
            for (const record of message.records) {
                const raw = _homeNfcExtract(record);
                if (!raw) continue;
                try { if (qrScanner && !$('scanner-container').classList.contains('hidden')) toggleScanner(); } catch {}
                handleScanCode(raw);
                break;
            }
        });
    } catch (e) {
        console.warn('NFC no disponible:', e.message);
    }
}

// ── RENDER FICHA ──────────────────────────────────────
function escapePortalHtml(value) {
    return String(value ?? '').replace(/[&<>'"]/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    })[char]);
}

function buildMetricSparkline(history, key, unit, label) {
    const points = [...history].reverse().filter(item => Number.isFinite(item[key]));
    if (!points.length) return '';

    const W = 300, H = 100, PAD = 12;
    const values = points.map(item => item[key]);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const coords = points.map((item, i) => {
        const x = points.length === 1 ? W / 2 : PAD + (i * (W - PAD * 2) / (points.length - 1));
        const y = H - PAD - ((item[key] - min) / range) * (H - PAD * 2);
        return { x: +x.toFixed(1), y: +y.toFixed(1), val: item[key], fecha: item.fecha };
    });

    const linePts = coords.map(p => `${p.x},${p.y}`).join(' ');
    // Area fill: close path at bottom
    const first = coords[0], last2 = coords[coords.length - 1];
    const areaPath = `M${first.x},${first.y} ` + coords.slice(1).map(p => `L${p.x},${p.y}`).join(' ') + ` L${last2.x},${H} L${first.x},${H} Z`;

    const last = points[points.length - 1];
    const prev = points[points.length - 2];
    const diff = prev ? (last[key] - prev[key]) : 0;
    const trendArrow = diff > 0 ? '↑' : diff < 0 ? '↓' : '→';
    // Paleta de la academia: azul para la mejora, rojo para el retroceso.
    const trendColor = diff > 0 ? '#153a79' : diff < 0 ? '#E5191B' : '#091D45';
    // For sprint, lower is better — invert trend color
    const isInverse = key.startsWith('sprint_');
    const finalColor = isInverse ? (diff < 0 ? '#153a79' : diff > 0 ? '#E5191B' : '#091D45') : trendColor;

    // El cambio se muestra en la unidad que la familia entiende:
    // estatura en cm (no "0.0 m") y sprint con 2 decimales (no "0.0 s").
    const deltaUnits = {
        talla: { factor: 100, unit: 'cm', decimals: 0 },
        peso: { factor: 1, unit: 'kg', decimals: 1 },
        salto_cm: { factor: 1, unit: 'cm', decimals: 1 },
        sprint_10m_seg: { factor: 1, unit: 's', decimals: 2 },
        sprint_20m_seg: { factor: 1, unit: 's', decimals: 2 }
    };
    const du = deltaUnits[key] || { factor: 1, unit: unit, decimals: 1 };
    const deltaText = (Math.abs(diff) * du.factor).toFixed(du.decimals);
    const smallUnit = `<span style="text-transform:none">${du.unit}</span>`;
    // En velocidad, menos segundos es mejor: se dice con palabras.
    const trendText = isInverse && diff !== 0
        ? `${deltaText} ${smallUnit} más ${diff < 0 ? 'rápido' : 'lento'}`
        : `${trendArrow} ${deltaText} ${smallUnit}`;
    // Las métricas se muestran con la tipografía de titulares (Bebas), que no tiene
    // minúsculas: la unidad va en Inter para que se lea "m" y no "M".
    const realUnit = `<span class="pc-unit">${unit}</span>`;

    const mesCorto = raw => {
        const m = String(raw || '').match(/^(\d{4})-(\d{2})/);
        return m ? `${['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Set', 'Oct', 'Nov', 'Dic'][Number(m[2]) - 1]} ${m[1]}` : String(raw || '');
    };

    const gradId = `sg-${key}`;
    const colors = {
        talla: { line: '#e5191b', glow: 'rgba(229,25,27,.55)', fill: 'rgba(229,25,27,.15)' },
        peso:  { line: '#f5a623', glow: 'rgba(245,166,35,.5)',  fill: 'rgba(245,166,35,.12)' },
        salto_cm:      { line: '#153a79', glow: 'rgba(21,58,121,.45)', fill: 'rgba(21,58,121,.12)' },
        sprint_10m_seg: { line: '#76263a', glow: 'rgba(118,38,58,.45)', fill: 'rgba(118,38,58,.12)' },
    };
    const c = colors[key] || colors.talla;

    const iconMap = {
        salto_cm: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
        sprint_10m_seg: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2L4 14h7l-1 8 9-12h-7z"/></svg>',
        talla: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3v18M8 7h4M8 12h3M8 17h4"/></svg>',
        peso: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="3"/><path d="M9 11a3 3 0 0 1 6 0"/></svg>'
    };
    const metricIcon = `<span class="ms-label-icon">${iconMap[key] || iconMap.salto_cm}</span>`;

    return `
      <button type="button" class="ms-card ms-card--${key}" onclick="openMetricModal('${key}', '${unit}', '${label}')" aria-label="Ver historial de ${escapePortalHtml(label)}">
        <span class="ms-head">
          <span class="ms-head-left">
            <span class="ms-label">${metricIcon}${escapePortalHtml(label)}</span>
            <span class="ms-value">${escapePortalHtml(last[key])}${realUnit}</span>
          </span>
          <span class="ms-trend" style="color:${finalColor};">${trendText}</span>
        </span>
        <svg viewBox="0 0 ${W} ${H}" class="ms-svg" role="img" aria-label="Evolución de ${escapePortalHtml(label.replace(/[^\p{L}\p{N}\s.]/gu, '').trim().toLowerCase())}">
          <defs>
            <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="${c.line}" stop-opacity=".35"/>
              <stop offset="100%" stop-color="${c.line}" stop-opacity="0"/>
            </linearGradient>
          </defs>
          <path d="${areaPath}" fill="url(#${gradId})"/>
          <path class="ms-grid" d="M${PAD} ${Math.round(H*0.25)}H${W-PAD}M${PAD} ${Math.round(H*0.5)}H${W-PAD}M${PAD} ${Math.round(H*0.75)}H${W-PAD}"/>
          <polyline points="${linePts}" fill="none" stroke="${c.line}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="filter:drop-shadow(0 0 6px ${c.glow})"/>
          ${coords.map((p, i) => i === coords.length - 1
            ? `<circle cx="${p.x}" cy="${p.y}" r="5" fill="#fff" stroke="${c.line}" stroke-width="3"/>`
            : `<circle cx="${p.x}" cy="${p.y}" r="2.5" fill="${c.line}" opacity=".6"/>`
          ).join('')}
        </svg>
        <span class="ms-foot">
          <span>${escapePortalHtml(mesCorto(points[0].fecha) || 'Inicio')}</span>
          <span>${escapePortalHtml(mesCorto(last.fecha) || 'Hoy')}</span>
        </span>
      </button>`;
}

function renderCard(d) {
    const wrap = $('card-wrap');
    if (!wrap) return;

    const fullName = String(d.full_name || 'Jugador JR Stars').trim();
    window._currentPlayerShareName = fullName;
    const name = escapePortalHtml(fullName);
    const firstName = escapePortalHtml(fullName.split(/\s+/)[0] || 'Jugador');
    const season = Number(getPortalTodayISO().slice(0,4));
    const totalSessions = Number(d.total_sesiones) || 0;
    const monthSessions = Number(d.sesiones_mes) || 0;
    const streak = Number(d.racha) || 0;
    const physicalRecords = Number(d.registros_fisicos) || 0;
    const credits = Math.max(0, Number(d.batido_credits) || 0);
    const historyData = Array.isArray(d.historial_biometrico) ? d.historial_biometrico : [];
    const creditBalance = $('kiosk-credit-balance');
    const energyLabel = $('kiosk-energy-label');
    const energyBar = $('kiosk-energy-bar');
    if (creditBalance) creditBalance.textContent = `${credits} ${credits === 1 ? 'CRÉDITO' : 'CRÉDITOS'}`;
    if (energyLabel) energyLabel.textContent = credits >= 15 ? 'ALTA' : credits >= 5 ? 'MEDIA' : 'BAJA';
    if (energyBar) energyBar.style.width = `${Math.min(100, (credits / 20) * 100)}%`;

    const meta = [d.category, d.sede && `Sede ${d.sede}`, d.grupo && `Grupo ${d.grupo}`, d.turno, d.horario]
        .filter(Boolean)
        .map(item => `<span class="epic-chip">${escapePortalHtml(item)}</span>`)
        .join('');
    const status = d.debe
        ? '<span class="epic-status is-locked">Acceso restringido</span>'
        : '<span class="epic-status">Jugador activo</span>';
    const streakTitle = streak >= 8 ? 'Muy constante' : streak >= 4 ? 'Buen ritmo' : streak > 0 ? 'Racha encendida' : 'Aún sin racha';
    const streakCopy = d.racha_disponible === false ? 'Confirma su horario con la academia para calcular la racha.' : streak > 0
        ? (streak === 1 ? 'Vino al último entrenamiento.' : `Vino a ${streak} entrenamientos seguidos.`)
        : 'Cuando venga al siguiente entrenamiento empieza su racha.';
    const lastBio = historyData[0] || {};
    const saltoCmLatest = Number.isFinite(lastBio.salto_cm) ? `${lastBio.salto_cm}cm` : '—';
    const sprintLatest = Number.isFinite(lastBio.sprint_10m_seg) ? `${lastBio.sprint_10m_seg}s` : '—';

    // Chips en 4 bloques: categoría, sede, grupo y horario (turno + días juntos).
    const sedeTexto = d.sede ? String(d.sede).trim() : '';
    const sedeChip = sedeTexto
        ? (/^sede\b/i.test(sedeTexto) ? sedeTexto : `Sede ${sedeTexto}`)
        : null;
    const horarioChip = d.training_group?.label || [d.turno, d.horario].map(v => (v ? String(v).trim() : '')).filter(Boolean).join(' · ') || null;
    const nameLengthClass = fullName.length > 30
      ? ' is-xlong'
      : fullName.length > 23
        ? ' is-long'
        : fullName.length > 15
          ? ' is-medium'
          : '';

    // ── Datos en palabras para la familia ──────────────────────────────
    const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
        'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    const mesLabel = (raw) => {
        const m = String(raw || '').match(/^(\d{4})-(\d{2})$/);
        return m ? `${MESES[Number(m[2]) - 1]} ${m[1]}` : String(raw || '');
    };
    const vencText = (() => {
        const m = String(d.valid_until || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
        return m ? `${Number(m[3])} de ${MESES[Number(m[2]) - 1]}` : null;
    })();
    // Estado de la mensualidad: al día, dentro del plazo del mes o bloqueado.
    const estadoPago = d.estado_pago || (d.debe ? 'bloqueado' : 'al-dia');
    const plazoText = (() => {
        const m = String(d.limite_plazo || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (m) return `${Number(m[3])} de ${MESES[Number(m[2]) - 1]}`;
        return 'por confirmar con administración';
    })();

    // Resumen "antes → ahora": se entiende sin leer un gráfico.
    const primerControl = historyData.length ? historyData[historyData.length - 1] : null;
    const ultimoControl = historyData[0] || null;
    const valido = v => (Number.isFinite(v) ? v : null);
    const cambios = [];
    const u = txt => `<span class="pc-unit">${txt}</span>`;
    if (primerControl && ultimoControl) {
        if (valido(primerControl.talla) !== null && valido(ultimoControl.talla) !== null)
            cambios.push(['Estatura', `${Math.round(primerControl.talla * 100)}${u('cm')} → ${Math.round(ultimoControl.talla * 100)}${u('cm')}`]);
        if (valido(primerControl.peso) !== null && valido(ultimoControl.peso) !== null)
            cambios.push(['Peso', `${primerControl.peso}${u('kg')} → ${ultimoControl.peso}${u('kg')}`]);
        if (valido(primerControl.salto_cm) !== null && valido(ultimoControl.salto_cm) !== null)
            cambios.push(['Salto', `${primerControl.salto_cm}${u('cm')} → ${ultimoControl.salto_cm}${u('cm')}`]);
        if (valido(primerControl.sprint_10m_seg) !== null && valido(ultimoControl.sprint_10m_seg) !== null)
            cambios.push(['Sprint 10 m', `${primerControl.sprint_10m_seg}${u('s')} → ${ultimoControl.sprint_10m_seg}${u('s')}`]);
    }

    // ── Reto cercano: el siguiente hito de 5 entrenamientos de la temporada ──
    const siguienteHito = (Math.floor(totalSessions / 5) + 1) * 5;
    const faltanHito = Math.max(1, siguienteHito - totalSessions);
    const retoTexto = totalSessions === 0
        ? 'Su primera meta: <strong>5</strong> entrenamientos.'
        : `Le faltan <strong>${faltanHito}</strong> ${faltanHito === 1 ? 'entrenamiento' : 'entrenamientos'} para llegar a <strong>${siguienteHito}</strong> de la temporada.`;


    // Lo deportivo se compara consigo mismo. El cuerpo va aparte y plegado.
    const cuerpoKeys = ['Estatura', 'Peso'];
    const filaCambio = ([k, v]) => `<div><dt>${escapePortalHtml(k)}</dt><dd>${v}</dd></div>`;
    const cambiosCuerpoHtml = cambios.filter(c => cuerpoKeys.includes(c[0])).map(filaCambio).join('');

    const chartsJuego = historyData.length ? `
      <div class="pc-charts">
        ${buildMetricSparkline(historyData, 'salto_cm', 'cm', 'Salto')}
        ${buildMetricSparkline(historyData, 'sprint_10m_seg', 's', 'Velocidad 10 m')}
        ${buildMetricSparkline(historyData, 'sprint_20m_seg', 's', 'Velocidad 20 m')}
      </div>` : `
      <div class="performance-empty">
        <span aria-hidden="true">+</span>
        <div><strong>Aún sin mediciones</strong><p>Aparecerán después de su primer control.</p></div>
      </div>`;

    // ── Datos de la carta para redes ───────────────────────────────────
    const saltoIni = primerControl ? valido(primerControl.salto_cm) : null;
    const saltoFin = ultimoControl ? valido(ultimoControl.salto_cm) : null;
    const sprintIni = primerControl ? valido(primerControl.sprint_10m_seg) : null;
    const sprintFin = ultimoControl ? valido(ultimoControl.sprint_10m_seg) : null;
    const marcasDe = clave => historyData.map(h => valido(h[clave])).filter(v => v !== null && v > 0);
    const saltos = marcasDe('salto_cm'), sprints = marcasDe('sprint_10m_seg');
    window._shareData = {
        saltoMejor: saltos.length ? Math.max(...saltos) : null,
        sprintMejor: sprints.length ? Math.min(...sprints) : null,
        mejorMes: Math.max(0, ...(Array.isArray(d.meses) ? d.meses : []).map(m => Number(m.n) || 0)),
        nombre: fullName.split(/\s+/)[0] || 'Jugador',
        foto: d.foto_url || null,
        anio: season,
        total: totalSessions,
        mes: monthSessions,
        racha: d.racha_disponible === false ? 0 : streak,
        // En 10 metros mejora quien tarda menos.
        sprint: (sprintIni !== null && sprintFin !== null) ? Math.round((sprintIni - sprintFin) * 100) / 100 : 0,
        salto: (saltoIni !== null && saltoFin !== null) ? Math.round((saltoFin - saltoIni) * 10) / 10 : 0
    };

    // ── Ritmo por mes: la asistencia real, en columnas ────────────────
    const CORTOS = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SET', 'OCT', 'NOV', 'DIC'];
    const LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'];
    const mesesData = Array.isArray(d.meses) ? d.meses : [];
    const maxMes = Math.max(1, ...mesesData.map(m => Number(m.n) || 0));
    const mesHoy = Number(getPortalTodayISO().slice(5,7))-1;
    // Resumen hablado del gráfico: el dibujo solo no dice nada a un lector de pantalla.
    const ariaMeses = mesesData.length
        ? mesesData.map(m => `${LARGOS[m.m]}: ${m.n} ${m.n === 1 ? 'día' : 'días'}`).join('; ')
        : 'sin registros';
    const mesesHtml = mesesData.map(m => {
        const n = Number(m.n) || 0;
        const alto = n ? Math.max(8, Math.round((n / maxMes) * 80)) : 0;
        return `
          <div class="pc-ritmo-col${m.m === mesHoy ? ' is-actual' : ''}" style="--h:${alto}%">
            <span class="pc-ritmo-pista">
              ${n ? '<span class="pc-ritmo-relleno"></span>' : ''}
              <span class="pc-ritmo-num">${n}</span>
            </span>
            <span class="pc-ritmo-mes">${CORTOS[m.m]}</span>
          </div>`;
    }).join('');

    const datosJugador = [d.category, sedeChip, d.grupo ? `Grupo ${d.grupo}` : null, horarioChip]
        .filter(Boolean).map(escapePortalHtml).join(' · ');
    const abrirPago = "document.getElementById('modal-yape').classList.remove('hidden')";
    const estadoHtml = estadoPago === 'al-dia'
        ? `<p class="fj-pago is-ok">Mensualidad al día${vencText ? ` hasta el ${vencText}` : ''}</p>`
        : `<div class="fj-pago is-aviso">
             <p><strong>${estadoPago === 'bloqueado' ? 'Mensualidad vencida' : 'Mensualidad pendiente'}</strong>${estadoPago === 'en-plazo' ? `Plazo: ${plazoText}` : 'Coordina el pago con la academia'}</p>
             <button type="button" onclick="${abrirPago}">Pagar</button>
           </div>`;
    const fotoEnlace = `https://wa.me/51955515693?text=${encodeURIComponent('Hola, quisiera solicitar poner la foto de mi niño en el Portal del Jugador.')}`;

    const playerPanel = `
      <header class="fj-hero">
        <div class="fj-figura">
          <a class="fj-marco" href="${fotoEnlace}" target="_blank" rel="noopener" aria-label="${d.foto_url ? `Cambiar la foto de ${name}` : 'Poner su foto'} por WhatsApp">
            <span class="fj-marco-vacio">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.500A2.500 2.500 0 0 1 5.500 6H7l1.500-2.500h7L17 6h1.500A2.500 2.500 0 0 1 21 8.500v9a2.500 2.500 0 0 1-2.500 2.500h-13A2.500 2.500 0 0 1 3 17.500z"/><circle cx="12" cy="13" r="3.800"/></svg>
              Poner su foto
            </span>
            ${d.foto_url ? `<img class="fj-foto" src="${escapePortalHtml(d.foto_url)}" alt="Foto de ${name}" onerror="this.remove()">` : ''}
          </a>
          <img class="fj-jota" src="../img/jota-accion.webp" alt="" width="640" height="764">
        </div>
        <div class="fj-quien">
          <h1 class="fj-nombre${nameLengthClass}" id="ficha-nombre">${name}</h1>
          <p class="fj-datos">${datosJugador}</p>
          ${d.training_group?.saturday_note ? `<p class="fj-datos">${escapePortalHtml(d.training_group.saturday_note)}</p>` : ''}
          ${d.foto_url ? `<a class="fj-poner-foto" href="${fotoEnlace}" target="_blank" rel="noopener">Cambiar foto</a>` : ''}
        </div>
        ${estadoHtml}
        <dl class="fj-numeros">
          <div><dd data-contar="${monthSessions}">${monthSessions}</dd><dt>este mes</dt></div>
          <div><dd data-contar="${totalSessions}">${totalSessions}</dd><dt>en ${season}</dt></div>
          ${streak >= 2 && d.racha_disponible !== false
            ? `<div><dd data-contar="${streak}">${streak}</dd><dt>seguidos</dt></div>`
            : `<div><dd>${escapePortalHtml(String(d.ultima_sesion || '—').replace('-', ' '))}</dd><dt>última vez</dt></div>`}
        </dl>
      </header>`;

    // Administración al final y separada de lo deportivo.
    const adminPago = $('admin-pago');
    const adminPagoSub = $('admin-pago-sub');
    if (adminPago) {
        adminPago.textContent = estadoPago === 'al-dia' ? 'Al día' : estadoPago === 'en-plazo' ? 'Pendiente' : 'Vencida';
    }
    if (adminPagoSub) {
        adminPagoSub.textContent = estadoPago === 'al-dia'
            ? (vencText ? `Cubierta hasta el ${vencText}.` : 'Según el registro de la academia.')
            : `Plazo de regularización: ${plazoText}.`;
    }

    // La barra de escritorio oculta las secciones que no existen en esta vista.
    document.body.classList.toggle('portal-locked-view', estadoPago === 'bloqueado');

    // ── Novedades: solo datos que ya están en la ficha ─────────────────
    const notifs = [];
    if (estadoPago === 'al-dia') {
        notifs.push({
            id: `pago-al-dia-${d.valid_until || 'sin-fecha'}`,
            tone: 'ok',
            tag: 'Mensualidad',
            title: 'Mensualidad al día',
            body: vencText ? `Cubierta hasta el ${vencText}.` : 'Según el registro de la academia.'
        });
    } else if (estadoPago === 'en-plazo') {
        notifs.push({
            id: `pago-plazo-${d.limite_plazo || 'mes'}`,
            tone: 'warn',
            tag: 'Mensualidad',
            title: 'Mensualidad pendiente',
            body: `Plazo de regularización: ${plazoText}.`
        });
    } else {
        notifs.push({
            id: `pago-vencido-${d.valid_until || 'sin-fecha'}`,
            tone: 'warn',
            tag: 'Mensualidad',
            title: 'Mensualidad vencida',
            body: 'El historial sigue guardado. Regulariza el pago para volver a verlo.'
        });
    }
    if (streak > 0) {
        notifs.push({
            id: `racha-${streak}`,
            tone: 'ok',
            tag: 'Asistencia',
            title: `Racha de ${streak} ${streak === 1 ? 'entrenamiento' : 'entrenamientos'}`,
            body: `${streakTitle}.`
        });
    } else {
        notifs.push({
            id: 'racha-0',
            tone: 'info',
            tag: 'Asistencia',
            title: 'Sin racha activa',
            body: 'El próximo entrenamiento cuenta para empezar una nueva.'
        });
    }
    if (ultimoControl && ultimoControl.fecha) {
        notifs.push({
            id: `control-${ultimoControl.fecha}`,
            tone: 'info',
            tag: 'Evolución',
            title: 'Último control registrado',
            body: `${mesLabel(ultimoControl.fecha)}. Talla, peso, salto y sprint están en su evolución.`
        });
    }
    if (totalSessions > 0) {
        notifs.push({
            id: `hito-${siguienteHito}`,
            tone: 'info',
            tag: 'Temporada',
            title: `${totalSessions} de ${siguienteHito} entrenos`,
            body: `Le faltan ${faltanHito} ${faltanHito === 1 ? 'entrenamiento' : 'entrenamientos'} para el siguiente hito.`
        });
    }
    // La clave separa las novedades de cada jugador en el mismo dispositivo.
    let playerKey = 0;
    for (const ch of fullName) playerKey = (playerKey * 31 + ch.charCodeAt(0)) | 0;
    playerKey = (playerKey >>> 0).toString(36);
    notifs.forEach(n => { n.id = `${playerKey}-${n.id}`; });
    publicarNotif(notifs);

    if (estadoPago === 'bloqueado') {
        wrap.innerHTML = `
          <article class="fj is-locked" id="ficha-jugador" aria-labelledby="ficha-nombre">
            ${playerPanel}
            <section class="fj-bloque fj-pausa">
              <img src="../img/jota-anim/saludo-poster.webp" alt="" width="200" height="200">
              <h2>Su historial está guardado</h2>
              <p>Al regularizar la mensualidad, vuelves a ver el avance de ${firstName}.</p>
              <button type="button" class="fj-boton" onclick="${abrirPago}">Pagar con Yape o Plin</button>
            </section>
          </article>`;
        return;
    }

    // Guardar para el modal
    window._currentHistoryData = historyData;

    // Cinco balones: los entrenamientos que lleva hacia el siguiente hito.
    const llenos = totalSessions % 5;
    const balonesHtml = Array.from({ length: 5 }, (_, i) => i < llenos
        ? `<img src="../img/balon.svg" alt="" width="64" height="64" class="is-lleno" style="--i:${i}">`
        : `<span>${siguienteHito - 4 + i}</span>`).join('');

    const bannerPlaylist = estadoPago === 'al-dia'
        ? (streak >= 4
            ? ['siuu', 'trofeo', 'lamine', 'six-seven', 'dribling', 'dominadas']
            : ['trofeo', 'lamine', 'siuu', 'six-seven', 'dribling', 'dominadas'])
        : (estadoPago === 'en-plazo'
            ? ['dribling', 'dominadas', 'regate', 'lamine', 'saludo']
            : ['saludo', 'muecas', 'dribling']);
    const bannerFirstSlug = bannerPlaylist[0];

    wrap.innerHTML = `
      <article class="fj" id="ficha-jugador" aria-labelledby="ficha-nombre">
        ${playerPanel}

        <section class="fj-bloque" id="asistencia" aria-labelledby="ritmo-titulo">
          <h2 id="ritmo-titulo">Asistencia</h2>
          <div class="fj-balones" role="img" aria-label="Lleva ${llenos} de 5 entrenamientos hacia la siguiente meta">${balonesHtml}</div>
          <p class="fj-meta">${retoTexto}</p>
          ${mesesHtml ? `<div class="pc-ritmo-grafica" role="img" aria-label="Días entrenados por mes: ${escapePortalHtml(ariaMeses)}">
            ${mesesHtml}
          </div>` : ''}
          <p class="fj-nota">${streakCopy}</p>
        </section>

        <section class="fj-bloque" id="progreso" aria-labelledby="evo-titulo">
          <h2 id="evo-titulo">Su evolución</h2>
          ${chartsJuego}
          <p class="fj-nota">Se compara solo consigo mismo.</p>
          ${cambiosCuerpoHtml ? `
          <details class="pc-crecimiento">
            <summary>Ver estatura y peso</summary>
            <dl class="pc-compare">${cambiosCuerpoHtml}</dl>
            <p class="fj-nota">Medidas del entrenador. No evalúan su salud ni su rendimiento.</p>
          </details>` : ''}
        </section>

        <section class="fj-compartir" aria-label="Compartir su carta">
          <div class="jota-epic-stage jota-epic-stage--banner" data-jota-player data-jota-base="../img/jota-anim/" data-jota-playlist="${bannerPlaylist.join(',')}">
            <img class="jota-epic-img" src="../img/jota-anim/${bannerFirstSlug}.webp" alt="Jota celebrando" width="384" height="384">
          </div>
          <div>
            <h2>Presume su carta</h2>
            <button type="button" onclick="compartirProgreso()" class="fj-boton" id="btn-compartir">
              Ver y compartir
            </button>
          </div>
        </section>
      </article>`;

    // Los números entran contando y cada balón se llena: refuerzo breve, sin
    // retrasar la lectura ni mover nada de sitio.
    animarContadores(wrap);
    if (typeof window.initJotaPlayers === 'function') {
        window.initJotaPlayers(wrap);
    }
}

// Refuerzo visual: cuenta desde 0 hasta el dato. Se salta con movimiento
// reducido y sirve para cualquier elemento con data-contar.
function animarContadores(root) {
    const sinMovimiento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    root.querySelectorAll('[data-contar]').forEach(el => {
        const destino = Number(el.dataset.contar) || 0;
        if (sinMovimiento || destino <= 0) {
            el.textContent = String(destino);
            return;
        }
        const inicio = performance.now();
        const paso = (t) => {
            const p = Math.min(1, (t - inicio) / 700);
            el.textContent = String(Math.round(destino * (1 - Math.pow(1 - p, 3))));
            if (p < 1) requestAnimationFrame(paso);
        };
        requestAnimationFrame(paso);
    });
}

// ── RANKING ───────────────────────────────────────────
// El top 5 público de asistencias se retiró de la ficha: comparar niños entre
// sí desmotiva al que queda fuera y mezcla el esfuerzo propio con el de los
// demás. La RPC `portal_ranking` sigue en Supabase, disponible si se decide
// publicar una versión privada (solo la constancia del propio jugador).

// ── CARTA PARA REDES ─────────────────────────────────────────────────
// Se publica fuera del portal: lleva solo el primer nombre y sus logros.
// Nunca sede, grupo ni horario, porque dirían dónde y cuándo está el niño.
const CARTA_FORMATOS = {
    videojuego: { alto: 1920, nombre: 'Videojuego', dibujar: (d, alto) => dibujarCartaJuego(d, alto) },
    historia: { alto: 1920, nombre: 'Historia' },
    publicacion: { alto: 1350, nombre: 'Publicación' }
};

function getCartaDialog() {
    let dialogo = document.getElementById('carta-dialogo');
    if (dialogo) return dialogo;
    dialogo = document.createElement('dialog');
    dialogo.id = 'carta-dialogo';
    dialogo.className = 'carta';
    dialogo.setAttribute('aria-labelledby', 'carta-titulo');
    dialogo.innerHTML = `
      <header>
        <h2 id="carta-titulo">Su carta</h2>
        <button type="button" class="carta-cerrar" aria-label="Cerrar">×</button>
      </header>
      <div class="carta-formatos" role="group" aria-label="Tipo de carta">
        ${Object.entries(CARTA_FORMATOS).map(([clave, f]) => `<button type="button" data-formato="${clave}">${f.nombre}</button>`).join('')}
      </div>
      <div class="carta-vista" aria-live="polite"><img alt="" hidden></div>
      <div class="carta-acciones">
        <button type="button" class="fj-boton carta-compartir" hidden>Compartir</button>
        <a class="fj-boton carta-guardar" aria-disabled="true">Guardar imagen</a>
      </div>`;
    document.body.appendChild(dialogo);
    dialogo.querySelector('.carta-cerrar').addEventListener('click', () => dialogo.close());
    dialogo.addEventListener('click', e => { if (e.target === dialogo) dialogo.close(); });
    dialogo.querySelectorAll('[data-formato]').forEach(b => b.addEventListener('click', () => mostrarCarta(b.dataset.formato)));
    dialogo.querySelector('.carta-guardar').addEventListener('click', e => {
        if (!e.currentTarget.href) e.preventDefault();
    });
    dialogo.querySelector('.carta-compartir').addEventListener('click', enviarCarta);
    return dialogo;
}

// Dibuja (una sola vez por medida) y enseña la imagen tal como se publicará.
async function mostrarCarta(formato) {
    const dialogo = getCartaDialog();
    const sesion = window._carta;
    if (!sesion) return;
    sesion.formato = formato;
    const imagen = dialogo.querySelector('.carta-vista img');
    const guardar = dialogo.querySelector('.carta-guardar');
    const compartir = dialogo.querySelector('.carta-compartir');
    dialogo.querySelectorAll('[data-formato]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.formato === formato)));
    dialogo.querySelector('.carta-vista').dataset.tipo = formato;
    dialogo.querySelector('.carta-vista').style.setProperty('--medida', 1080 / CARTA_FORMATOS[formato].alto);
    imagen.hidden = true;
    compartir.hidden = true;
    guardar.removeAttribute('href');
    guardar.setAttribute('aria-disabled', 'true');
    try {
        if (!sesion.listas[formato]) {
            const canvas = await (CARTA_FORMATOS[formato].dibujar || dibujarCarta)(sesion.datos, CARTA_FORMATOS[formato].alto);
            const blob = await new Promise((ok, mal) => canvas.toBlob(b => b ? ok(b) : mal(new Error('Imagen vacía')), 'image/jpeg', 0.93));
            if (window._carta !== sesion) return;
            const archivo = new File([blob], getShareFileName(formato), { type: 'image/jpeg' });
            sesion.listas[formato] = { archivo, url: URL.createObjectURL(blob) };
        }
        if (window._carta !== sesion || sesion.formato !== formato) return;
        const { archivo, url } = sesion.listas[formato];
        imagen.src = url;
        imagen.alt = `Carta de ${sesion.datos.nombre}: ${sesion.datos.total} entrenamientos en ${sesion.datos.anio}`;
        imagen.hidden = false;
        guardar.href = url;
        guardar.download = archivo.name;
        guardar.removeAttribute('aria-disabled');
        compartir.hidden = !canShareProgressFile(archivo);
    } catch (error) {
        console.error('Error al crear la carta:', error);
        dialogo.close();
        showShareResult('No pudimos crear la imagen. Inténtalo nuevamente.', true);
    }
}

async function enviarCarta() {
    const sesion = window._carta;
    const lista = sesion && sesion.listas[sesion.formato];
    if (!lista) return;
    try {
        await navigator.share({ files: [lista.archivo] });
    } catch (error) {
        if (error && error.name === 'AbortError') return;
        showShareResult('No se pudo abrir el menú. Toca «Guardar imagen».', true);
    }
}

function compartirProgreso() {
    if (!window._shareData) return;
    const dialogo = getCartaDialog();
    const sesion = { datos: window._shareData, listas: {}, formato: 'videojuego' };
    window._carta = sesion;
    dialogo.addEventListener('close', () => {
        Object.values(sesion.listas).forEach(l => URL.revokeObjectURL(l.url));
        if (window._carta === sesion) window._carta = null;
    }, { once: true });
    dialogo.showModal();
    mostrarCarta('videojuego');
}

function getShareFileName(formato) {
    const jugador = String((window._shareData && window._shareData.nombre) || 'jugador')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
    return `jr-stars-${jugador || 'jugador'}-${formato}.jpg`;
}

function showShareResult(message, isError = false) {
    let toast = document.getElementById('share-result-toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'share-result-toast';
        toast.className = 'share-result-toast';
        toast.setAttribute('role', 'status');
        toast.setAttribute('aria-live', 'polite');
        document.body.appendChild(toast);
    }
    toast.classList.toggle('is-error', isError);
    toast.textContent = message;
    toast.classList.add('is-visible');
    window.clearTimeout(window._shareResultTimer);
    window._shareResultTimer = window.setTimeout(() => toast.classList.remove('is-visible'), 5000);
}

function isMobileShareDevice() {
    if (navigator.userAgentData && typeof navigator.userAgentData.mobile === 'boolean') {
        return navigator.userAgentData.mobile;
    }
    const userAgent = navigator.userAgent || '';
    return /Android|iPhone|iPod|IEMobile|Opera Mini/i.test(userAgent)
        || (/Macintosh/i.test(userAgent) && navigator.maxTouchPoints > 1);
}

function canShareProgressFile(file) {
    try {
        return isMobileShareDevice()
            && typeof navigator.share === 'function'
            && typeof navigator.canShare === 'function'
            && navigator.canShare({ files: [file] });
    } catch {
        return false;
    }
}

function canvasRoundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

function loadCardImage(src, allowCors = false) {
    return new Promise(resolve => {
        if (!src) { resolve(null); return; }
        const img = new Image();
        if (allowCors) img.crossOrigin = 'anonymous';
        const timer = window.setTimeout(() => resolve(null), 5000);
        img.onload = () => { window.clearTimeout(timer); resolve(img); };
        img.onerror = () => { window.clearTimeout(timer); resolve(null); };
        img.src = src;
    });
}

// Jota cambia de pose con cada nivel, y es distinto en cada tipo de carta.
const ENTRENOS_POR_NIVEL = 5;
const POSES_JOTA = ['jota-saludo', 'jota-accion', 'jota-carta/dominadas', 'jota-carta/regate', 'jota-celebra',
    'jota-carta/cabezazo', 'jota-carta/atajada', 'jota-carta/siuu', 'jota-carta/six-seven', 'jota-carta/trofeo'];
const nivelDe = total => Math.floor(total / ENTRENOS_POR_NIVEL) + 1;

async function cargarPiezasCarta(d, turno = 0) {
    const pose = POSES_JOTA[(nivelDe(d.total) - 1 + turno) % POSES_JOTA.length];
    if (document.fonts && document.fonts.load) {
        await Promise.race([
            Promise.allSettled([document.fonts.load('400 72px "Bebas Neue"'), document.fonts.load('700 34px "Inter"')]),
            new Promise(resolve => window.setTimeout(resolve, 5000))
        ]);
    }
    return Promise.all([
        loadCardImage('../img/escudo-512.png'),
        loadCardImage(`../img/${pose}.webp`).then(img => img || loadCardImage('../img/jota-accion.webp')),
        loadCardImage('../img/trama-jr.svg'),
        loadCardImage(d.foto, true)
    ]);
}

// Carta tipo videojuego. Nada se puntúa a dedo: el nivel sube cada 5
// entrenamientos y las cifras son sus propias marcas, sin comparar con nadie.

async function dibujarCartaJuego(d, H) {
    const [escudo, jota, trama, foto] = await cargarPiezasCarta(d);
    const W = 1080, C = W / 2;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    const bebas = px => `400 ${px}px "Bebas Neue", Impact, sans-serif`;
    const ajustar = (texto, max, ancho) => {
        ctx.font = bebas(max);
        const px = Math.min(max, Math.floor(max * ancho / ctx.measureText(texto).width));
        ctx.font = bebas(px);
        return px;
    };
    const silueta = m => {
        ctx.beginPath();
        ctx.moveTo(80 + m, 250 + m * 0.7);
        ctx.quadraticCurveTo(330, 250 + m, C, 140 + m);
        ctx.quadraticCurveTo(W - 330, 250 + m, W - 80 - m, 250 + m * 0.7);
        ctx.lineTo(W - 80 - m, 1585 - m * 0.4);
        ctx.quadraticCurveTo(W - 90 - m, 1690 - m, C, 1775 - m);
        ctx.quadraticCurveTo(90 + m, 1690 - m, 80 + m, 1585 - m * 0.4);
        ctx.closePath();
    };

    // Estadio de noche: reflectores que caen desde arriba
    ctx.fillStyle = '#050505';
    ctx.fillRect(0, 0, W, H);
    const noche = ctx.createRadialGradient(C, 760, 80, C, 860, 1150);
    noche.addColorStop(0, '#153A79');
    noche.addColorStop(1, '#091D45');
    ctx.fillStyle = noche;
    ctx.fillRect(0, 0, W, H);
    [[60, 520], [360, 700], [720, 380], [1020, 560]].forEach(([x, pie]) => {
        const luz = ctx.createLinearGradient(0, 0, 0, 1500);
        luz.addColorStop(0, 'rgba(255,255,255,.26)');
        luz.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = luz;
        ctx.beginPath();
        ctx.moveTo(x - 14, 0);
        ctx.lineTo(x + 14, 0);
        ctx.lineTo(pie + 250, 1500);
        ctx.lineTo(pie - 250, 1500);
        ctx.fill();
    });

    // Marco dorado y cuerpo de la carta
    const oro = ctx.createLinearGradient(80, 140, W - 80, 1775);
    [[0, '#F5A623'], [0.22, '#FFFFFF'], [0.42, '#F5A623'], [0.68, '#F5A623'], [0.84, '#FFFFFF'], [1, '#F5A623']].forEach(p => oro.addColorStop(...p));
    ctx.save();
    ctx.shadowColor = 'rgba(5,5,5,.7)';
    ctx.shadowBlur = 70;
    ctx.shadowOffsetY = 24;
    silueta(0);
    ctx.fillStyle = oro;
    ctx.fill();
    ctx.restore();
    ctx.save();
    silueta(15);
    ctx.clip();
    const cuerpo = ctx.createLinearGradient(0, 200, 0, 1100);
    cuerpo.addColorStop(0, '#153A79');
    cuerpo.addColorStop(1, '#091D45');
    ctx.fillStyle = cuerpo;
    ctx.fillRect(0, 0, W, H);
    if (trama) {
        ctx.drawImage(trama, 420, 150, 1200, 900);
        ctx.translate(W, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(trama, 760, 150, 1200, 900);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    const halo = ctx.createRadialGradient(630, 660, 30, 630, 660, 430);
    halo.addColorStop(0, 'rgba(255,255,255,.5)');
    halo.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 150, W, 1000);

    // Protagonista
    const piso = 1010;
    if (foto) {
        const fw = 540, fh = 640, fx = 385, fy = piso - fh + 30;
        ctx.save();
        ctx.fillStyle = oro;
        canvasRoundRect(ctx, fx - 9, fy - 9, fw + 18, fh + 18, 58);
        ctx.fill();
        canvasRoundRect(ctx, fx, fy, fw, fh, 50);
        ctx.clip();
        const escala = Math.max(fw / foto.naturalWidth, fh / foto.naturalHeight);
        const iw = foto.naturalWidth * escala, ih = foto.naturalHeight * escala;
        ctx.drawImage(foto, fx + (fw - iw) / 2, fy - (ih - fh) * 0.2, iw, ih);
        ctx.restore();
    }
    if (jota) {
        // Cada pose tiene otra forma: se ajusta a su espacio y se centra.
        const [ancho, alto, centro] = foto ? [250, 270, 300] : [600, 715, 645];
        const escala = Math.min(ancho / jota.naturalWidth, alto / jota.naturalHeight);
        const jw = jota.naturalWidth * escala, jh = jota.naturalHeight * escala;
        ctx.drawImage(jota, centro - jw / 2, piso - jh + 20, jw, jh);
    }

    // Nivel, escudo y temporada
    const nivel = nivelDe(d.total);
    const avance = d.total % ENTRENOS_POR_NIVEL;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = bebas(74);
    ctx.fillText('NIVEL', 235, 405);
    ctx.fillStyle = '#F5A623';
    ajustar(String(nivel), 260, 220);
    ctx.fillText(String(nivel), 235, 605);
    if (escudo) ctx.drawImage(escudo, 170, 630, 130, 130);

    // Nombre
    ctx.fillStyle = '#E5191B';
    ctx.beginPath();
    ctx.moveTo(0, 1012);
    ctx.lineTo(W, 972);
    ctx.lineTo(W, 1138);
    ctx.lineTo(0, 1178);
    ctx.fill();
    ctx.save();
    ctx.translate(C, 1075);
    ctx.rotate(-40 / W);
    ctx.fillStyle = '#FFFFFF';
    const nombre = d.nombre.toUpperCase();
    const px = ajustar(nombre, 176, 800);
    ctx.fillText(nombre, 0, px * 0.36);
    ctx.restore();

    // Barra de nivel: un tramo por entrenamiento
    const largo = 720, tramo = (largo - 12 * (ENTRENOS_POR_NIVEL - 1)) / ENTRENOS_POR_NIVEL;
    for (let i = 0; i < ENTRENOS_POR_NIVEL; i++) {
        ctx.fillStyle = i < avance ? '#F5A623' : 'rgba(255,255,255,.22)';
        canvasRoundRect(ctx, C - largo / 2 + i * (tramo + 12), 1204, tramo, 28, 10);
        ctx.fill();
    }
    const faltan = ENTRENOS_POR_NIVEL - avance;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = bebas(46);
    ctx.fillText(`${faltan === 1 ? 'FALTA 1 ENTRENAMIENTO' : `FALTAN ${faltan} ENTRENAMIENTOS`} PARA EL NIVEL ${nivel + 1}`, C, 1286);

    // Sus marcas: lo que aún no tiene dato no aparece
    const marcas = [];
    if (d.racha >= 2) marcas.push([d.racha, '', 'SEGUIDOS']);
    if (d.mes > 0) marcas.push([d.mes, '', 'ESTE MES']);
    if (d.total > 0) marcas.push([d.total, '', `EN ${d.anio}`]);
    if (d.saltoMejor) marcas.push([d.saltoMejor, 'CM', 'SALTO']);
    if (d.sprintMejor) marcas.push([d.sprintMejor, 'S', '10 METROS']);
    if (d.mejorMes > 0 && marcas.length > 3) marcas.push([d.mejorMes, '', 'MEJOR MES']);
    const filas = Math.ceil(marcas.length / 3);
    marcas.forEach(([cifra, unidad, rotulo], n) => {
        const fila = Math.floor(n / 3);
        const enFila = Math.min(3, marcas.length - fila * 3);
        const x = C + ((n % 3) - (enFila - 1) / 2) * 262;
        const y = (filas === 1 ? 1475 : 1408) + fila * 156;
        ctx.font = bebas(116);
        const a = ctx.measureText(String(cifra)).width;
        ctx.font = bebas(54);
        const b = unidad ? ctx.measureText(unidad).width + 8 : 0;
        ctx.textAlign = 'left';
        ctx.fillStyle = '#FFFFFF';
        ctx.font = bebas(116);
        ctx.fillText(String(cifra), x - (a + b) / 2, y);
        ctx.font = bebas(54);
        if (unidad) ctx.fillText(unidad, x - (a + b) / 2 + a + 8, y);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#F5A623';
        ctx.font = bebas(44);
        ctx.fillText(rotulo, x, y + 46);
    });
    if (!marcas.length) {
        ctx.fillStyle = '#FFFFFF';
        ajustar('YA SOY JR STARS', 150, 760);
        ctx.fillText('YA SOY JR STARS', C, 1490);
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.font = bebas(50);
    ctx.fillText(String(d.anio), C, 1716);

    // Reflejo de carta brillante
    const brillo = ctx.createLinearGradient(0, 300, W, 1100);
    [[0.3, 0], [0.42, 0.13], [0.46, 0.02], [0.52, 0.1], [0.62, 0]].forEach(([p, a]) => brillo.addColorStop(p, `rgba(255,255,255,${a})`));
    ctx.fillStyle = brillo;
    ctx.fillRect(0, 0, W, 960);
    ctx.restore();

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.font = '700 34px Inter, Arial, sans-serif';
    ctx.fillText('academiajrstars.com', C, 1850);
    return canvas;
}

async function dibujarCarta(d, H) {
    const [escudo, jota, trama, foto] = await cargarPiezasCarta(d, H > 1500 ? 3 : 7);
    const W = 1080, M = 70;
    const alta = H > 1500;
    // Medidas de cada formato: la historia deja libres los bordes que tapa la app.
    const z = alta
        ? { cabeza: 120, visual: 285, visualAlto: 570, nombre: 1100, nombreMax: 270, banda: 1135, bandaAlto: 235, fila: 172, cifra: 128, rotulo: 46 }
        : { cabeza: 40, visual: 175, visualAlto: 375, nombre: 735, nombreMax: 200, banda: 758, bandaAlto: 165, fila: 142, cifra: 100, rotulo: 40 };
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    const bebas = px => `400 ${px}px "Bebas Neue", Impact, sans-serif`;
    const ajustar = (texto, max, ancho) => {
        ctx.font = bebas(max);
        const px = Math.min(max, Math.floor(max * ancho / ctx.measureText(texto).width));
        ctx.font = bebas(px);
        return px;
    };

    // Fondo: azul del uniforme con su trama roja a los dos lados
    ctx.fillStyle = '#153A79';
    ctx.fillRect(0, 0, W, H);
    if (trama) {
        const altoT = z.banda + 80, anchoT = altoT * 4 / 3;
        ctx.drawImage(trama, W - anchoT * 0.62, -40, anchoT, altoT);
        ctx.save();
        ctx.translate(W, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(trama, W - anchoT * 0.4, -40, anchoT, altoT);
        ctx.restore();
    }

    // Cabecera
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#FFFFFF';
    if (escudo) ctx.drawImage(escudo, M - 10, z.cabeza - 10, 130, 130);
    ctx.textAlign = 'left';
    ctx.font = bebas(92);
    ctx.fillText('JR STARS', M + 140, z.cabeza + 88);
    ctx.textAlign = 'right';
    ctx.fillText(String(d.anio), W - M, z.cabeza + 88);

    // Protagonista: su foto con Jota al lado, o Jota en grande
    const piso = z.visual + z.visualAlto;
    if (foto) {
        const fh = z.visualAlto, fw = Math.round(fh * 0.86);
        ctx.save();
        ctx.translate(W / 2 + 60, z.visual + fh / 2);
        ctx.rotate(0.035);
        canvasRoundRect(ctx, -fw / 2 - 16, -fh / 2 - 16, fw + 32, fh + 32, 64);
        ctx.fill();
        canvasRoundRect(ctx, -fw / 2, -fh / 2, fw, fh, 50);
        ctx.clip();
        const escala = Math.max(fw / foto.naturalWidth, fh / foto.naturalHeight);
        const iw = foto.naturalWidth * escala, ih = foto.naturalHeight * escala;
        // Los rostros suelen estar arriba: si hay que recortar, se recorta abajo.
        ctx.drawImage(foto, -iw / 2, -fh / 2 - (ih - fh) * 0.2, iw, ih);
        ctx.restore();
    }
    if (jota) {
        const tope = foto ? z.visualAlto * 0.5 : z.visualAlto * 1.12;
        const escala = Math.min(tope / jota.naturalHeight, (foto ? 270 : 860) / jota.naturalWidth);
        const jh = jota.naturalHeight * escala, jw = jota.naturalWidth * escala;
        ctx.drawImage(jota, foto ? 34 : (W - jw) / 2, piso - jh + (foto ? 36 : 20), jw, jh);
    }

    // Nombre
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    const nombre = d.nombre.toUpperCase();
    ajustar(nombre, z.nombreMax, W - M * 2);
    ctx.fillText(nombre, W / 2, z.nombre);

    // Banda roja inclinada con el logro
    const b = z.banda, bh = z.bandaAlto;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, b + bh - 10, W, H);
    ctx.fillStyle = '#E5191B';
    ctx.beginPath();
    ctx.moveTo(0, b + 46);
    ctx.lineTo(W, b);
    ctx.lineTo(W, b + bh);
    ctx.lineTo(0, b + bh + 46);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.save();
    ctx.translate(W / 2, b + bh / 2 + 23);
    ctx.rotate(-46 / W);
    ctx.textBaseline = 'middle';
    const conRacha = d.racha >= 2;
    if (d.total > 0) {
        const grande = Math.round(bh * 1.05), chico = Math.round(bh * 0.4);
        const cifra = String(conRacha ? d.racha : d.total);
        const l1 = cifra === '1' ? 'ENTRENAMIENTO' : 'ENTRENAMIENTOS', l2 = conRacha ? 'SEGUIDOS SIN FALTAR' : `EN ${d.anio}`;
        ctx.font = bebas(grande);
        const an = ctx.measureText(cifra).width;
        ctx.font = bebas(chico);
        const x0 = -(an + 36 + Math.max(ctx.measureText(l1).width, ctx.measureText(l2).width)) / 2;
        ctx.textAlign = 'left';
        ctx.fillText(l1, x0 + an + 36, -chico * 0.42);
        ctx.fillText(l2, x0 + an + 36, chico * 0.56);
        ctx.font = bebas(grande);
        ctx.fillText(cifra, x0, grande * 0.05);
    } else {
        ctx.textAlign = 'center';
        ajustar('YA SOY JR STARS', Math.round(bh * 0.72), W - M * 2);
        ctx.fillText('YA SOY JR STARS', 0, 8);
    }
    ctx.restore();

    // Sus estadísticas: solo lo que suma. Una baja nunca sale en la carta.
    const logros = [];
    if (conRacha) logros.push([String(d.total), `ENTRENAMIENTOS EN ${d.anio}`]);
    if (d.mes > 0) logros.push([String(d.mes), 'ESTE MES']);
    if (d.salto > 0) logros.push([`+${d.salto} CM`, 'SALTA MÁS ALTO']);
    if (d.sprint > 0) logros.push([`${d.sprint} S`, 'MÁS RÁPIDO EN 10 M']);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'center';
    const pie = b + bh + 46, final = H - (alta ? 70 : 34);
    const filas = Math.ceil(logros.length / 2);
    const aire = (final - 40 - pie - filas * z.fila) / 2;
    logros.forEach(([cifra, rotulo], n) => {
        const sola = n === logros.length - 1 && n % 2 === 0;
        const x = sola ? W / 2 : W * (n % 2 ? 0.735 : 0.265);
        const y = pie + aire + Math.floor(n / 2) * z.fila;
        ctx.fillStyle = '#153A79';
        ctx.font = bebas(z.cifra);
        ctx.fillText(cifra, x, y + z.cifra * 0.78);
        ctx.fillStyle = '#091D45';
        ajustar(rotulo, z.rotulo, W / 2 - M);
        ctx.fillText(rotulo, x, y + z.cifra * 0.78 + z.rotulo * 0.98);
    });

    if (!logros.length) {
        ctx.fillStyle = '#153A79';
        const px = ajustar('SANGRE DE CAMPEÓN', alta ? 170 : 130, W - M * 2);
        ctx.fillText('SANGRE DE CAMPEÓN', W / 2, (pie + final - 40) / 2 + px * 0.36);
    }

    // Pie
    ctx.fillStyle = '#091D45';
    ctx.font = '700 32px Inter, Arial, sans-serif';
    ctx.fillText('academiajrstars.com', W / 2, final);
    return canvas;
}

// Barra del pulgar: marca la parte de la ficha que se está mirando.
(() => {
    const enlaces = [...document.querySelectorAll('.fj-tabs a')];
    if (!enlaces.length) return;
    let espera = false;
    const marcar = () => {
        espera = false;
        if (!document.body.classList.contains('portal-player-view')) return;
        const visibles = enlaces.filter(a => a.offsetParent && document.querySelector(a.hash));
        const alFinal = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
        const aqui = alFinal && window.scrollY > 0
            ? visibles[visibles.length - 1]
            : visibles.filter(a => document.querySelector(a.hash).getBoundingClientRect().top < window.innerHeight * 0.4).pop() || visibles[0];
        enlaces.forEach(a => {
            a.classList.toggle('is-aqui', a === aqui);
            if (a === aqui) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
        });
    };
    const pedir = () => { if (!espera) { espera = true; requestAnimationFrame(marcar); } };
    window.addEventListener('scroll', pedir, { passive: true });
    window.addEventListener('resize', pedir);
    new MutationObserver(pedir).observe(document.body, { attributes: true, attributeFilter: ['class'] });
})();
