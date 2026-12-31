// entrenador/entrenador.js — v3 Offline-First + Día, QR/NFC Medir y Filtro Automático
// ════════════════════════════════════════════════════════════════

// ── AUTH & PERFIL ─────────────────────────────────────────
const TOKEN_KEY = 'jr_entrenador_token';
const EMAIL_KEY = 'jr_entrenador_email';
const NAME_KEY = 'jr_entrenador_nombre';
const PROFILE_KEY = 'jr_entrenador_profile';
const SIGNING_KEY_SK = 'jr_signing_key';

const token = localStorage.getItem(TOKEN_KEY);
if (!token) window.location.href = './login';

let coachProfile = loadStoredCoachProfile();
let selectedDate = getLimaTodayISO();
let scanMode = 'asistencia'; // 'asistencia' | 'medir'
let modalBioOpen = false;
let lastBioContext = null;

let asistenciaData = [];
let rosterLoaded = false;
let filtroAsist = 'todos';
const attendanceBusy = new Set();

function loadStoredCoachProfile() {
    try {
        const raw = localStorage.getItem(PROFILE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                return {
                    id: parsed.id || null,
                    nombre: String(parsed.nombre || ''),
                    apellidos: String(parsed.apellidos || ''),
                    sede: String(parsed.sede || ''),
                    horarios: String(parsed.horarios || '')
                };
            }
        }
    } catch {}
    const fallbackName = (sessionStorage.getItem('jr_nombre') || localStorage.getItem(NAME_KEY) || '').trim();
    return { id: null, nombre: fallbackName, apellidos: '', sede: '', horarios: '' };
}

function saveCoachProfile(profile) {
    if (!profile || typeof profile !== 'object') return;
    coachProfile = {
        id: profile.id || coachProfile.id || null,
        nombre: String(profile.nombre ?? coachProfile.nombre ?? '').trim(),
        apellidos: String(profile.apellidos ?? coachProfile.apellidos ?? '').trim(),
        sede: String(profile.sede ?? '').trim(),
        horarios: String(profile.horarios ?? '').trim()
    };
    const fullName = [coachProfile.nombre, coachProfile.apellidos].filter(Boolean).join(' ').trim() || 'Profe';
    try {
        sessionStorage.setItem('jr_nombre', fullName);
        localStorage.setItem(NAME_KEY, fullName);
        localStorage.setItem(PROFILE_KEY, JSON.stringify(coachProfile));
    } catch {}
    updateCoachHeaderUI();
}

function updateCoachHeaderUI() {
    const fullName = [coachProfile.nombre, coachProfile.apellidos].filter(Boolean).join(' ').trim()
        || (sessionStorage.getItem('jr_nombre') || localStorage.getItem(NAME_KEY) || 'Profe').trim();
    const nameEl = document.getElementById('coach-email');
    if (nameEl) nameEl.textContent = fullName;
}

function escapeCoachHtml(value) {
    return String(value ?? '').replace(/[&<>'"]/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    })[char]);
}

function normalizeCoachSearch(value) {
    return String(value ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLocaleLowerCase('es-PE')
        .trim();
}

// ── FECHA EN AMERICA/LIMA ─────────────────────────────────
function getLimaTodayISO() {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Lima',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(new Date());
}

function shiftISODate(iso, deltaDays) {
    const [y, m, d] = String(iso || getLimaTodayISO()).split('-').map(Number);
    const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
    dt.setUTCDate(dt.getUTCDate() + deltaDays);
    return dt.toISOString().slice(0, 10);
}

function getDayOfWeekFromISO(iso) {
    const [y, m, d] = String(iso || getLimaTodayISO()).split('-').map(Number);
    return new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay();
}

function formatDateBanner(iso) {
    const today = getLimaTodayISO();
    const [y, m, d] = String(iso).split('-').map(Number);
    const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
    const formatted = new Intl.DateTimeFormat('es-PE', {
        timeZone: 'UTC',
        weekday: 'short',
        day: 'numeric',
        month: 'short'
    }).format(dt).replace(/[.,]/g, '');
    const cap = formatted.charAt(0).toUpperCase() + formatted.slice(1);
    if (iso === today) return `${cap} · Hoy`;
    if (iso === shiftISODate(today, -1)) return `${cap} · Ayer`;
    if (iso === shiftISODate(today, 1)) return `${cap} · Mañana`;
    return cap;
}

function formatBioMonth(iso) {
    const [y, m] = String(iso || getLimaTodayISO()).split('-').map(Number);
    const meses = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    return `${meses[(m || 1) - 1] || 'Ene'} ${y}`;
}

function updateDateBarUI() {
    const [y, m, d] = selectedDate.split('-').map(Number);
    const texto = new Intl.DateTimeFormat('es-PE', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(Date.UTC(y, m - 1, d, 12))).replace(',', '');
    const el = document.getElementById('coach-date-label');
    if (el) el.textContent = texto.charAt(0).toUpperCase() + texto.slice(1);
}

// ── INICIALIZACIÓN DE DOM & PWA ───────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    updateCoachHeaderUI();
    updateDateBarUI();
    setScanMode('asistencia');

    document.getElementById('scan-manual-form')?.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const input = document.getElementById('scan-manual-code');
        const value = input?.value.trim() || '';
        if (!value) {
            showCoachToast('Escribe el código o el DNI.', 'error');
            input?.focus();
            return;
        }
        input.value = '';
        escaner?.escribir(value);
    });

    const bioModal = document.getElementById('modal-biometria');
    bioModal?.addEventListener('cancel', (ev) => {ev.preventDefault(); cerrarBiometria();});
    bioModal?.addEventListener('click', (ev) => {
        if (ev.target === bioModal) cerrarBiometria();
    });
    document.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape' && modalBioOpen) cerrarBiometria();
    });

    if ('serviceWorker' in navigator) {
        let recargandoPorVersion = false;

        navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' })
            .then(reg => {
                reg.update().catch(() => {});

                reg.addEventListener('updatefound', () => {
                    const nuevo = reg.installing;
                    if (!nuevo) return;
                    nuevo.addEventListener('statechange', () => {
                        if (nuevo.state === 'installed' && navigator.serviceWorker.controller) {
                            nuevo.postMessage({ type: 'SKIP_WAITING' });
                        }
                    });
                });

                setInterval(() => reg.update().catch(() => {}), 5 * 60 * 1000);
                document.addEventListener('visibilitychange', () => {
                    if (document.visibilityState === 'visible') reg.update().catch(() => {});
                });
            })
            .catch(error => {
                console.warn('PWA entrenador no disponible:', error.message);
            });

        navigator.serviceWorker.addEventListener('controllerchange', () => {
            if (recargandoPorVersion) return;
            recargandoPorVersion = true;
            if (document.visibilityState === 'visible') location.reload();
        });
    }
});

// ── WEB WORKER DE SYNC ────────────────────────────────────
let syncWorker = null;
let pendingCount = 0;
let expiredPendingCount = 0;
const pendingQueueWrites = new Map();

function initSyncWorker() {
    if (!window.Worker) return;
    syncWorker = new Worker('../js/sync-worker.js?v=20261218a');
    syncWorker.postMessage({ type:'set_token',token,api_url:SUPABASE_URL,api_key:SUPABASE_ANON_KEY });
    syncWorker.postMessage({ type: 'count' });

    syncWorker.addEventListener('message', ({ data }) => {
        if (data.type === 'sync_ok' && (data.inserted || data.duplicates)) loadAsistencia(getLimaTodayISO(),{silent:true});
        if (data.type === 'queue_saved' || data.type === 'queue_error') {
            const pending=pendingQueueWrites.get(data.local_id);
            if(pending) { clearTimeout(pending.timer); pendingQueueWrites.delete(data.local_id); data.type==='queue_saved' ? pending.resolve() : pending.reject(new Error(data.error || 'No se guardó la asistencia pendiente.')); }
        }
        if (data.type === 'sync_error') {
            console.warn('[sync] Error:', data.error);
        }
        if (data.type === 'queue_count') {
            pendingCount = data.count;
            expiredPendingCount = data.expired || 0;
            updateOfflineBadge();
        }
        if (data.type === 'offline') {
            updateOfflineBadge();
        }
    });
}

function updateOfflineBadge() {
    const badge = document.getElementById('offline-badge');
    if (!badge) return;
    if (!navigator.onLine) {
        badge.textContent = pendingCount > 0
            ? `${pendingCount} pendiente${pendingCount !== 1 ? 's' : ''}`
            : 'Sin internet';
        badge.classList.add('visible');
    } else if (pendingCount > 0) {
        badge.textContent = expiredPendingCount ? `${expiredPendingCount} de otro día: avisa a la academia` : `${pendingCount} pendiente${pendingCount !== 1 ? 's' : ''}`;
        badge.classList.add('visible');
    } else {
        badge.classList.remove('visible');
    }
}

function queueScan(student_id,credential_id=null,source='qr') {
    if (!syncWorker) return Promise.reject(new Error('Este dispositivo no pudo guardar la cola local. Conéctate para marcar.'));
    const record={student_id,credential_id,source,timestamp:new Date().toISOString(),local_id:student_id+'_'+Date.now()};
    return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>{pendingQueueWrites.delete(record.local_id);reject(new Error('No se pudo confirmar el guardado local.'));},5000);
        pendingQueueWrites.set(record.local_id,{resolve,reject,timer});
        syncWorker.postMessage({type:'queue',record});
    });
}

window.addEventListener('online', () => {
    updateOfflineBadge();
    syncWorker?.postMessage({ type: 'flush', token });
});
window.addEventListener('offline', () => {
    updateOfflineBadge();
});

// ── CRYPTO: VALIDACIÓN HMAC LOCAL ─────────────────────────
let _cryptoKey = null;

function hexToBytes(hex) {
    const arr = new Uint8Array(hex.length / 2);
    for (let i = 0; i < hex.length; i += 2)
        arr[i / 2] = parseInt(hex.slice(i, i + 2), 16);
    return arr;
}

async function getCryptoKey() {
    if (_cryptoKey) return _cryptoKey;
    const keyHex = localStorage.getItem(SIGNING_KEY_SK);
    if (!keyHex) return null;
    try {
        _cryptoKey = await crypto.subtle.importKey(
            'raw', hexToBytes(keyHex),
            { name: 'HMAC', hash: 'SHA-256' },
            false, ['sign']
        );
        return _cryptoKey;
    } catch { return null; }
}

async function computeHmac(student_id, valid_yyyymmdd, name) {
    const key = await getCryptoKey();
    if (!key) return null;
    const msg = new TextEncoder().encode(`${student_id}|${valid_yyyymmdd}|${name}`);
    const sig = await crypto.subtle.sign('HMAC', key, msg);
    return Array.from(new Uint8Array(sig).slice(0, 8))
        .map(b => b.toString(16).padStart(2, '0')).join('');
}

function b64uDecode(str) {
    str = str.replace(/-/g, '+').replace(/_/g, '/');
    while (str.length % 4) str += '=';
    return decodeURIComponent(escape(atob(str)));
}

async function validateJRS(code) {
    if (!code.startsWith('JRS:')) return null;
    const parts = code.slice(4).split(':');
    if (parts.length !== 4) return null;

    const [student_id, valid_date, name_b64, sig] = parts;
    let name;
    try { name = b64uDecode(name_b64); } catch { return null; }

    const expected = await computeHmac(student_id, valid_date, name_b64);
    if (!expected || expected !== sig) return null;

    const vencimiento = valid_date.slice(0,4)+'-'+valid_date.slice(4,6)+'-'+valid_date.slice(6,8);
    return {student_id,name,valid_date,debe:shiftISODate(vencimiento,15)<getLimaTodayISO()};
}

// ── AUDIO ─────────────────────────────────────────────────
let _audioCtx = null;
function getAudioCtx() {
    if (_audioCtx) return _audioCtx;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    try { _audioCtx = new Ctx(); } catch { return null; }
    return _audioCtx;
}

function _tone(freq, type, dur, offset = 0) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    try {
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.connect(g); g.connect(ctx.destination);
        o.type = type; o.frequency.setValueAtTime(freq, ctx.currentTime + offset);
        g.gain.setValueAtTime(0.3, ctx.currentTime + offset);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + offset + dur);
        o.start(ctx.currentTime + offset);
        o.stop(ctx.currentTime + offset + dur);
    } catch {}
}

const playSuccess = () => { _tone(660, 'sine', .1); _tone(880, 'sine', .3, .1); };
const playMeasure = () => { _tone(523.25, 'sine', .09); _tone(783.99, 'sine', .18, .09); };
const playWarning = () => { _tone(440, 'sine', .15); _tone(440, 'sine', .15, .2); };
const playDebe = () => { [0, .18, .36].forEach((d, i) => _tone(380 - i * 40, 'sawtooth', .14, d)); };
const playError = () => _tone(300, 'sawtooth', .5);

// ── FLASH OVERLAY ─────────────────────────────────────────
const DURA_FLASH = { success: 1300, offline_ok: 1600 }; // si algo no se marcó, se queda más tiempo
const ICONO_FLASH = {
    si: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    ojo: '<path d="M12 6v8M12 18v.01"/>',
    no: '<path d="m6 6 12 12M18 6 6 18"/>'
};
const FLASH_CFG = {
    success: { icon: 'si', status: 'Llegó' },
    warning: { icon: 'ojo', status: 'Ya estaba marcado' },
    debe: { icon: 'no', status: 'No se marcó' },
    error: { icon: 'no', status: 'No se marcó' },
    offline_ok: { icon: 'si', status: 'Guardado sin internet' },
    offline_need: { icon: 'no', status: 'Sin internet' }
};

let flashHideTimer = null;
function showFlash(estado, nombre, detalle) {
    const overlay = document.getElementById('flash-overlay');
    const iconEl = document.getElementById('flash-icon');
    const nameEl = document.getElementById('flash-name');
    const statusEl = document.getElementById('flash-status');
    const detEl = document.getElementById('flash-detalle');
    const barEl = document.getElementById('flash-bar');
    if (!overlay) return;

    clearTimeout(flashHideTimer);
    const cfg = FLASH_CFG[estado] || FLASH_CFG.error;
    const dura = DURA_FLASH[estado] || 2600;
    window.jrEscaner?.vibrar({ si: 'ok', ojo: 'ojo', no: 'no' }[cfg.icon]);
    overlay.className = `flash-overlay show ${estado}`;
    iconEl.innerHTML = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONO_FLASH[cfg.icon]}</svg>`;
    nameEl.textContent = nombre || '';
    statusEl.textContent = cfg.status;
    detEl.textContent = detalle || '';

    barEl.style.cssText = '';
    void barEl.offsetWidth;
    barEl.style.setProperty('--flash-dur', `${dura}ms`);

    flashHideTimer = setTimeout(() => { overlay.className = 'flash-overlay'; }, dura);
}

// ── HISTORIAL DE ESCANEOS / MEDICIONES ────────────────────
const histItems = [];
function addHistory(estado, nombre, { method = 'QR', action = 'Asistencia', student = null } = {}) {
    const ul = document.getElementById('scan-history');
    if (!ul) return;
    const hora = new Date().toLocaleTimeString('es-PE', { timeZone: 'America/Lima', hour: 'numeric', minute: '2-digit', hour12: true });
    histItems.unshift({ estado, nombre, hora, method, action, student });
    if (histItems.length > 25) histItems.pop();

    ul.innerHTML = histItems.map((h, idx) => `
        <li class="${h.estado}">
            <div><strong>${escapeCoachHtml(h.nombre)}</strong><span>${escapeCoachHtml(`${h.action} · ${h.hora}`)}</span></div>
            ${h.student?.id ? `<button type="button" class="boton history-medir-btn" data-hist-idx="${idx}">Medir</button>` : ''}
        </li>`).join('');

    ul.querySelectorAll('.history-medir-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const item = histItems[Number(btn.dataset.histIdx)];
            if (item?.student?.id) {
                abrirBiometria(item.student.id, item.student.full_name || item.nombre, item.student);
            }
        });
    });
}

// ── MODO ESCÁNER (ASISTENCIA VS MEDIR) ────────────────────
function setScanMode(mode) {
    scanMode = mode === 'medir' ? 'medir' : 'asistencia';
    const medir = scanMode === 'medir';
    document.getElementById('mode-asistencia')?.setAttribute('aria-pressed', String(!medir));
    document.getElementById('mode-medir')?.setAttribute('aria-pressed', String(medir));
    document.getElementById('scan-hint').textContent = medir ? 'Escanea para anotar talla, peso y velocidad' : 'Acerca el QR o el medallón del alumno';
}

// ── RESOLUCIÓN DE ALUMNO & ESCÁNER QR/NFC ─────────────────

function findLocalStudentByCode(code) {
    const clean = String(code || '').trim();
    if (!clean || !asistenciaData.length) return null;
    const upper = clean.toUpperCase();
    return asistenciaData.find(s =>
        String(s.id || '').toUpperCase() === upper
        || String(s.id || '').toUpperCase().startsWith(upper)
        || (s.dni && String(s.dni).trim() === clean)
        || (s.codigo_legacy && String(s.codigo_legacy).trim().toUpperCase() === upper)
    ) || null;
}

function isRpcMissingError(error) {
    if (!error) return false;
    const code = String(error.code || '');
    const msg = String(error.message || '').toLowerCase();
    return code === 'PGRST202' || code === '42883' || msg.includes('could not find the function') || msg.includes('does not exist');
}

async function callMarcarAsistenciaRpc(studentId, credentialId, fechaISO, source) {
    if (fechaISO !== getLimaTodayISO()) throw new Error('Solo puedes modificar la lista de hoy.');
    const payload = {
        p_token: token,
        p_student_id: studentId,
        p_credential_id: credentialId || null,
        p_fecha: fechaISO,
        p_source: source || 'scanner'
    };
    const res = await window.supabaseClient.rpc('entrenador_marcar_asistencia', payload);
    if (!res.error) return res.data || { status: 'ok' };
    if (isRpcMissingError(res.error) && fechaISO === getLimaTodayISO()) {
        const legacy = await window.supabaseClient.rpc('entrenador_marcar_asistencia', {
            p_token: token,
            p_student_id: studentId,
            p_credential_id: credentialId || null
        });
        if (legacy.error) throw legacy.error;
        return legacy.data || { status: 'ok' };
    }
    throw res.error;
}

// Pausa corta para que el siguiente alumno no tape el resultado de este.
const respiro = () => new Promise(si => setTimeout(si, 900));

async function resolveStudentForScan(code) {
    // Online resolution is authoritative for every format, including signed JRS.
    // Never turn a revoked credential or an authorization failure into a cached match.
    if (navigator.onLine) {
        const {data:look,error}=await window.supabaseClient.rpc('entrenador_lookup',{p_token:token,p_code:code});
        if(error)throw error;
        if(!look?.found || !look.student)return {found:false};
        const local=findLocalStudentByCode(look.student.id);
        return {found:true,student:{...(local || {}),...look.student},credential_id:look.credential_id || null};
    }
    if(!code.startsWith('JRS:'))return {offlineNeed:true};
    const parsed=await validateJRS(code);
    if(!parsed)return {offlineNeed:true};
    const local=findLocalStudentByCode(parsed.student_id);
    if(!local || !/^[0-9a-f-]{36}$/i.test(local.id))return {offlineNeed:true};
    return {found:true,offlineParsed:parsed,student:local,credential_id:null};
}

function computeIsDebtor(student) {
    if (!student) return false;
    if (typeof student.debe === 'boolean') return student.debe;
    if (!student.valid_until) return false;
    return String(student.valid_until).slice(0,10) < getLimaTodayISO();
}

// jr-escaner.js espera a que termine antes de aceptar otra lectura.
async function handleScan(code, source = 'qr') {
    const medir = scanMode === 'medir' && document.getElementById('tab-scanner').classList.contains('active');
    if (!medir && !canEditAttendanceToday()) return;
    const methodLabel = { nfc: 'NFC', manual: 'Código' }[source] || 'QR';

    try {
        const resolved = await window.jrEscaner.conTiempo(resolveStudentForScan(code));

        if (resolved.invalid) {
            playError();
            showFlash('error', 'QR no válido', resolved.reason || '');
            addHistory('error', 'Credencial inválida', { method: methodLabel, action: 'Error' });
            await respiro();
            return;
        }

        if (resolved.offlineNeed) {
            playError();
            showFlash('offline_need', '', 'Este carné necesita internet.');
            addHistory('error', 'Sin conexión', { method: methodLabel, action: 'Sin red' });
            await respiro();
            return;
        }

        if (!resolved.found || !resolved.student) {
            playError();
            showFlash('error', 'Alumno no encontrado', 'Búscalo por su nombre en Lista.');
            addHistory('error', 'No encontrado', { method: methodLabel, action: 'Error' });
            await respiro();
            return;
        }

        const student = resolved.student;
        const nombreFinal = student.full_name || 'Alumno';

        // ── MODO MEDIR FÍSICA ──────────────────────────────
        if (medir) {
            playMeasure();
            abrirBiometria(student.id, nombreFinal, student, { viaMethod: methodLabel });
            return;
        }

        // ── MODO ASISTENCIA ────────────────────────────────
        if (student.is_active === false) {
            playDebe();
            showFlash('debe', nombreFinal, 'Está inactivo. Avisa a la academia.');
            addHistory('debe', nombreFinal, { method: methodLabel, action: 'Inactivo', student });
            await respiro();
            return;
        }

        const debe = resolved.offlineParsed ? resolved.offlineParsed.debe : !!student.valid_until && shiftISODate(String(student.valid_until).slice(0,10),15)<getLimaTodayISO();
        if (debe) {
            playDebe();
            showFlash('debe', nombreFinal, 'Mensualidad vencida. Avisa a la academia.');
            addHistory('debe', nombreFinal, { method: methodLabel, action: 'Vencido', student });
            await respiro();
            return;
        }

        // Offline con JRS válido
        if (resolved.offlineParsed && !navigator.onLine) {
            if (selectedDate !== getLimaTodayISO()) {
                playError();
                showFlash('offline_need', 'SIN CONEXIÓN', 'Para marcar otra fecha necesitas internet.');
                await respiro();
                return;
            }
            await queueScan(student.id,resolved.credential_id,source);
            student.pending_sync=true;
            playWarning();
            showFlash('offline_ok', nombreFinal, 'Se enviará al volver el internet.');
            addHistory('success', nombreFinal, { method: methodLabel, action: 'Asistencia offline', student });
            markLocalStudentAttendance(student.id, true, new Date().toISOString(), source);
            await respiro();
            return;
        }

        // Online: registrar vía RPC
        const marcado = await window.jrEscaner.conTiempo(callMarcarAsistenciaRpc(student.id, resolved.credential_id, selectedDate, source));

        if (marcado.status === 'duplicado') {
            playWarning();
            showFlash('warning', nombreFinal, '');
            addHistory('warning', nombreFinal, { method: methodLabel, action: 'Ya marcado', student });
            markLocalStudentAttendance(student.id, true, marcado.time || new Date().toISOString(), source);
            await respiro();
            return;
        }

        playSuccess();
        showFlash('success', nombreFinal, '');
        addHistory('success', nombreFinal, { method: methodLabel, action: 'Asistencia', student });
        markLocalStudentAttendance(student.id, true, marcado.time || new Date().toISOString(), source);
    } catch (e) {
        console.error(e);
        playError();
        showFlash('error', '', window.jrEscaner.fallaDeRed(e) ? 'Revisa tu internet y pásalo otra vez.' : 'Pásalo otra vez.');
        addHistory('error', 'Sin confirmar', { method: methodLabel, action: 'Error' });
    }
    await respiro();
}

// ── NAVEGACIÓN TABS ───────────────────────────────────────
function goTab(name) {
    document.querySelectorAll('.tab-page').forEach(p => p.classList.toggle('active', p.id === 'tab-' + name));
    document.querySelectorAll('[data-tab]').forEach(b => b.dataset.tab === name ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
    if (name === 'scanner') {
        abrirEscaner();
    } else {
        escaner?.detener({ dejarNfc: true }); // el medallón se puede pasar desde cualquier pestaña
        if (name === 'asistencia' && Date.now() - ultimaCarga > 60000) loadAsistencia(selectedDate, { silent: true });
        if (name === 'horarios') pintarHorarios();
    }
    window.scrollTo(0, 0);
}

// ── QR SCANNER ────────────────────────────────────────────

window.addEventListener('load', () => {
    loadAsistencia(selectedDate, { silent: true });
    refreshCoachProfileFromServer();
    try { initSyncWorker(); } catch (e) { console.warn('Cola sin internet:', e.message); }
});

let escaner = null;
function abrirEscaner() {
    if (!window.jrEscaner) return;
    escaner ||= window.jrEscaner.crear({
        visor: document.getElementById('reader'),
        nfc: document.getElementById('nfc-badge'),
        activo: () => !modalBioOpen && !document.querySelector('dialog[open]'),
        alLeer: handleScan,
        avisar: texto => showCoachToast(texto)
    });
    escaner.iniciar();
}

async function refreshCoachProfileFromServer() {
    if (!navigator.onLine || !window.supabaseClient?.rpc) return;
    try {
        const { data, error } = await window.supabaseClient.rpc('verify_entrenador_access', { p_token: token });
        if (!error && data?.valid) { saveCoachProfile(data); }
        else if(!error && data?.valid===false) {
            [TOKEN_KEY,NAME_KEY,PROFILE_KEY].forEach(k=>localStorage.removeItem(k));
            window.location.replace('./login');
        }
    } catch {}
}

// ── HORARIOS Y LISTA ──────────────────────────────────────
const HORARIOS_KEY = 'jr_entrenador_horarios'; // solo grupos y horas, sin datos de alumnos
const SEDE_KEY = 'jr_entrenador_sede';
const DIAS_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const CATEGORIAS = { competencia: 'Competencia', formativo: 'Formativo', partido: 'Partidos', opcional: 'Opcional' };

let horarios = leerHorariosGuardados();
let sedeActual = '';
let grupoActual = ''; // id del grupo elegido en la lista; vacío = todos los de hoy
let diaHorario = getDayOfWeekFromISO(selectedDate);
let eleccionInicial = false;
const recienMarcados = new Set(); // siguen a la vista en «Faltan» para que la lista no salte bajo el dedo

function leerHorariosGuardados() {
    try {
        const h = JSON.parse(localStorage.getItem(HORARIOS_KEY));
        if (Array.isArray(h?.grupos) && Array.isArray(h?.sedes)) return { anios: [], sin_clase: [], ...h };
    } catch {}
    return { sedes: [], grupos: [], anios: [], sin_clase: [] };
}

async function cargarHorarios() {
    try {
        const res = await window.supabaseClient.rpc('entrenador_horarios', { p_token: token });
        let h = res.data;
        if (isRpcMissingError(res.error)) {
            // Mientras falte la consulta en Supabase: grupos y horas del catálogo, sin años.
            const cat = await window.supabaseClient.rpc('public_catalogo_inscripcion');
            if (cat.error) throw cat.error;
            h = {
                sedes: cat.data?.sedes || [],
                grupos: (cat.data?.groups || []).map(g => ({ ...g, sede: g.sede_nombre }))
            };
        } else if (res.error) throw res.error;
        if (!Array.isArray(h?.grupos)) return;
        horarios = { sedes: h.sedes || [], grupos: h.grupos, anios: h.anios || [], sin_clase: h.sin_clase || [] };
        try { localStorage.setItem(HORARIOS_KEY, JSON.stringify(horarios)); } catch {}
    } catch (e) { console.warn('Horarios:', e?.message || e); }
}

const igual = (a, b) => normalizeCoachSearch(a) === normalizeCoachSearch(b);
const enMinutos = t => { const [h, m] = String(t || '').split(':').map(Number); return h * 60 + (m || 0); };
const horaCorta = t => { const m = enMinutos(t); return `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, '0')}`; };
const parteDia = t => enMinutos(t) < 720 ? 'a. m.' : 'p. m.';
const rangoHoras = g => `${horaCorta(g.starts_at)} – ${horaCorta(g.ends_at)} ${parteDia(g.ends_at)}`.replace(/ /g, '\u00a0');
const aliasSede = nombre => horarios.sedes.find(s => igual(s.nombre, nombre))?.alias || nombre || '';
const entrena = (codigo, dia) => Boolean(jrHorario.dias(codigo)?.includes(dia));
const entrenaHoy = a => entrena(a.horario, getDayOfWeekFromISO(selectedDate));
const grupoDe = a => horarios.grupos.find(g => igual(g.sede, a.sede) && igual(g.code, a.grupo)) || null;
const gruposDelDia = (sede, dia) => horarios.grupos
    .filter(g => igual(g.sede, sede) && entrena(g.day_pattern, dia))
    .sort((a, b) => enMinutos(a.starts_at) - enMinutos(b.starts_at) || a.code.localeCompare(b.code));
const alumnosDeGrupo = g => asistenciaData.filter(a => igual(a.sede, g.sede) && igual(a.grupo, g.code));

function minutosLima() {
    return enMinutos(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()));
}
// Un grupo está «ahora» desde 15 minutos antes de empezar, que es cuando se toma lista.
function esAhora(g, dia = getDayOfWeekFromISO(getLimaTodayISO())) {
    const m = minutosLima();
    return dia === getDayOfWeekFromISO(getLimaTodayISO()) && entrena(g.day_pattern, dia)
        && m >= enMinutos(g.starts_at) - 15 && m < enMinutos(g.ends_at);
}
const sinClase = (iso, sede) => horarios.sin_clase.find(x => String(x.fecha).slice(0, 10) === iso && (!x.sede || igual(x.sede, sede)));

function sedesDisponibles() {
    const nombres = horarios.sedes.map(s => s.nombre);
    asistenciaData.forEach(a => { if (a.sede && !nombres.some(n => igual(n, a.sede))) nombres.push(a.sede); });
    return nombres.filter(n => horarios.grupos.some(g => igual(g.sede, n)) || asistenciaData.some(a => igual(a.sede, n)));
}

// Al abrir: la sede del profesor y, si hay uno solo en curso, el grupo que entrena ahora.
function elegirAlInicio() {
    const sedes = sedesDisponibles();
    if (!sedes.length) return;
    if (!sedes.some(s => igual(s, sedeActual))) {
        const buscar = v => v && sedes.find(s => igual(s, v) || igual(aliasSede(s), v));
        let guardada = '';
        try { guardada = localStorage.getItem(SEDE_KEY) || ''; } catch {}
        const enCurso = horarios.grupos.find(g => esAhora(g));
        sedeActual = buscar(coachProfile.sede) || buscar(guardada) || buscar(enCurso?.sede) || sedes[0];
    }
    if (!eleccionInicial && horarios.grupos.length) {
        eleccionInicial = true;
        elegirGrupoEnCurso();
    }
    if (grupoActual && !horarios.grupos.some(g => String(g.id) === grupoActual)) grupoActual = '';
}
function elegirGrupoEnCurso() {
    const ahora = gruposDelDia(sedeActual, getDayOfWeekFromISO(selectedDate)).filter(g => esAhora(g));
    grupoActual = ahora.length === 1 ? String(ahora[0].id) : '';
}
function elegirSede(nombre) {
    sedeActual = nombre;
    try { localStorage.setItem(SEDE_KEY, nombre); } catch {}
    recienMarcados.clear();
    elegirGrupoEnCurso();
    pintarTodo();
}

// ── CARGA ─────────────────────────────────────────────────
function mapStudentRow(student) {
    return {
        id: student.id,
        full_name: student.full_name,
        first_names: student.first_names || '',
        last_names: student.last_names || '',
        codigo_legacy: student.codigo_legacy || '',
        dni: student.dni || '',
        horario: student.horario || '',
        sede: student.sede || '',
        grupo: student.grupo || '',
        present: Boolean(student.present),
        time: student.time || null,
        attendance_source: student.attendance_source || null,
        last_bio: student.last_bio || null,
        debe: computeIsDebtor(student),
        valid_until: student.valid_until || null
    };
}

const ESQUELETO = `<div class="esqueleto" role="status"><span class="sr-only">Cargando la lista</span>${'<i></i>'.repeat(6)}</div>`;
let ultimaCarga = 0;

async function loadAsistencia(fechaISO = selectedDate, { silent = false } = {}) {
    if (selectedDate !== getLimaTodayISO()) {
        selectedDate = getLimaTodayISO();
        diaHorario = getDayOfWeekFromISO(selectedDate);
        recienMarcados.clear();
        elegirGrupoEnCurso();
    }
    fechaISO = selectedDate;
    updateDateBarUI();
    const listEl = document.getElementById('asistencia-list');
    const boton = document.getElementById('btn-actualizar');
    if (listEl && !rosterLoaded) listEl.innerHTML = ESQUELETO;
    boton?.classList.add('girando');

    try {
        const [resDia] = await Promise.all([
            window.supabaseClient.rpc('entrenador_asistencia_dia', { p_token: token, p_fecha: fechaISO }),
            cargarHorarios()
        ]);
        let roster = null;
        if (!resDia.error && resDia.data && !Array.isArray(resDia.data)) {
            if (resDia.data.coach && typeof resDia.data.coach === 'object') saveCoachProfile(resDia.data.coach);
            roster = Array.isArray(resDia.data.students) ? resDia.data.students : [];
        } else if (!resDia.error && Array.isArray(resDia.data)) {
            roster = resDia.data;
        } else if (isRpcMissingError(resDia.error)) {
            const resHoy = await window.supabaseClient.rpc('entrenador_asistencia_hoy', { p_token: token });
            if (resHoy.error) throw resHoy.error;
            roster = Array.isArray(resHoy.data) ? resHoy.data : [];
        } else {
            throw resDia.error || new Error('Sin respuesta');
        }

        // Lo marcado sin internet sigue marcado hasta que el servidor lo confirme.
        const pendientes = new Map(asistenciaData.filter(a => a.pending_sync).map(a => [String(a.id), a]));
        asistenciaData = roster.map(fila => {
            const a = mapStudentRow(fila), p = pendientes.get(String(a.id));
            if (p && !a.present && pendingCount > 0) Object.assign(a, { present: true, time: p.time, pending_sync: true });
            return a;
        });
        rosterLoaded = true;
        ultimaCarga = Date.now();
        pintarTodo();
    } catch (e) {
        console.error(e);
        if (e?.code === '42501') { [TOKEN_KEY, NAME_KEY, PROFILE_KEY].forEach(k => localStorage.removeItem(k)); window.location.replace('./login'); return; }
        if (!rosterLoaded) {
            pintarHorarios();
            if (listEl) listEl.innerHTML = '<div class="vacio"><strong>No se pudo cargar la lista</strong><p>Revisa tu internet.</p><button type="button" class="boton rojo" data-reintentar>Reintentar</button></div>';
        } else if (!silent) showCoachToast('No se pudo actualizar. Revisa tu internet.', 'error');
    } finally { boton?.classList.remove('girando'); }
}

function pintarTodo() {
    elegirAlInicio();
    updateDateBarUI();
    renderAsistencia();
    pintarHorarios();
}

const chipsSedes = () => {
    const sedes = sedesDisponibles();
    return sedes.length < 2 ? '' : sedes.map(s => `<button type="button" data-sede="${escapeCoachHtml(s)}" aria-pressed="${igual(s, sedeActual)}">${escapeCoachHtml(aliasSede(s))}</button>`).join('');
};

// ── LISTA ─────────────────────────────────────────────────
const alumnosDeHoy = () => asistenciaData.filter(a => igual(a.sede, sedeActual) && (entrenaHoy(a) || a.present));

function setFiltroAsist(filtro) {
    filtroAsist = filtro;
    recienMarcados.clear();
    document.querySelectorAll('[data-estado]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.estado === filtro)));
    renderAsistencia();
}

function filaAlumno(a, conGrupo) {
    const id = escapeCoachHtml(a.id), nombre = escapeCoachHtml(a.full_name);
    const g = grupoDe(a);
    const datos = [];
    if (conGrupo) datos.push([a.grupo && `Grupo ${a.grupo}`, g && `${horaCorta(g.starts_at)} ${parteDia(g.starts_at)}`, conGrupo === 'sede' && aliasSede(a.sede)].filter(Boolean).join(' · '));
    if (!entrenaHoy(a)) datos.push('Hoy no le toca');
    if (a.pending_sync) datos.push('Falta enviar');
    const hora = a.time ? new Date(a.time).toLocaleTimeString('es-PE', { timeZone: 'America/Lima', hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s*[ap]\.?\s*m\.?/i, '') : '';
    return `<li class="alumno ${a.present ? 'llego' : ''}">
        <button type="button" class="alumno-nombre" data-history-id="${id}" aria-label="Ver ficha de ${nombre}"><strong>${nombre}</strong>${datos.length || a.debe ? `<span>${escapeCoachHtml(datos.filter(Boolean).join(' · '))}${a.debe ? '<em>Pago por revisar</em>' : ''}</span>` : ''}</button>
        <button type="button" class="marcar" data-att-id="${id}" aria-pressed="${a.present}" ${attendanceBusy.has(String(a.id)) ? 'disabled' : ''} aria-label="${a.present ? 'Quitar asistencia de' : 'Marcar asistencia de'} ${nombre}">${a.present ? `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg><span>${hora || 'Llegó'}</span>` : 'Marcar'}</button>
    </li>`;
}

function renderAsistencia() {
    const listEl = document.getElementById('asistencia-list');
    if (!listEl || !rosterLoaded) return;
    const dia = getDayOfWeekFromISO(selectedDate);
    const grupos = gruposDelDia(sedeActual, dia);
    if (grupoActual && !grupos.some(g => String(g.id) === grupoActual)) grupoActual = '';
    const elegido = grupos.find(g => String(g.id) === grupoActual) || null;
    const hoy = alumnosDeHoy();
    const base = elegido ? hoy.filter(a => igual(a.grupo, elegido.code)) : hoy;
    const llegaron = base.filter(a => a.present).length;

    document.getElementById('hoy-titulo').textContent = elegido ? `Grupo ${elegido.code}` : 'Asistencia';
    document.getElementById('hoy-cuenta').innerHTML = `<strong>${llegaron}</strong><span>de ${base.length}<br>llegaron</span>`;
    document.getElementById('hoy-barra').style.width = `${base.length ? Math.round(llegaron / base.length * 100) : 0}%`;

    const aviso = document.getElementById('sin-clase'), cerrado = sinClase(selectedDate, sedeActual);
    aviso.hidden = !cerrado;
    aviso.textContent = cerrado ? `Hoy no hay clases: ${cerrado.motivo || 'Feriado'}` : '';

    document.getElementById('lista-sedes').innerHTML = chipsSedes();
    document.getElementById('lista-grupos').innerHTML = grupos.length ? [
        `<button type="button" data-grupo="" aria-pressed="${!elegido}"><strong>Todos</strong><span>${hoy.length} hoy</span></button>`,
        ...grupos.map(g => `<button type="button" data-grupo="${escapeCoachHtml(g.id)}" aria-pressed="${g === elegido}"><strong>${escapeCoachHtml(g.code)}</strong><span>${horaCorta(g.starts_at)} ${parteDia(g.starts_at)}</span>${esAhora(g) ? '<em>Ahora</em>' : ''}</button>`)
    ].join('') : '';

    const busca = normalizeCoachSearch(document.getElementById('filtro-ent-nombre')?.value);
    const foco = document.activeElement?.dataset?.attId;
    let html = '';
    if (busca) {
        // Buscar mira a todos los alumnos, también a los que hoy no entrenan o son de otra sede.
        const hallados = asistenciaData.filter(a => normalizeCoachSearch(`${a.full_name} ${a.first_names} ${a.last_names} ${a.dni} ${a.codigo_legacy}`).includes(busca))
            .sort((a, b) => entrenaHoy(b) - entrenaHoy(a)).slice(0, 40);
        html = hallados.length ? `<ul>${hallados.map(a => filaAlumno(a, 'sede')).join('')}</ul>` : '<div class="vacio"><strong>Nadie con ese nombre</strong></div>';
    } else {
        const ver = base.filter(a => filtroAsist === 'todos' || (filtroAsist === 'presentes' ? a.present : !a.present || recienMarcados.has(String(a.id))));
        if (!ver.length) {
            const proximo = !base.length && [1, 2, 3, 4, 5, 6].map(n => (dia + n) % 7).find(d => gruposDelDia(sedeActual, d).length);
            const texto = !base.length ? 'Hoy no entrena nadie aquí' : filtroAsist === 'ausentes' ? 'Ya llegaron todos' : 'Todavía no llega nadie';
            html = `<div class="vacio"><strong>${texto}</strong>${proximo !== undefined && proximo !== false ? `<p>Próximo entrenamiento: ${DIAS_SEMANA[proximo].toLowerCase()}.</p>` : ''}</div>`;
        } else if (elegido) {
            html = `<ul>${ver.map(a => filaAlumno(a)).join('')}</ul>`;
        } else {
            const usados = new Set();
            html = grupos.map(g => {
                const suyos = ver.filter(a => igual(a.grupo, g.code));
                suyos.forEach(a => usados.add(a));
                if (!suyos.length) return '';
                const todos = base.filter(a => igual(a.grupo, g.code));
                return `<h2>${escapeCoachHtml(g.code)}<span>${rangoHoras(g)}</span><small>${todos.filter(a => a.present).length} de ${todos.length}</small></h2><ul>${suyos.map(a => filaAlumno(a)).join('')}</ul>`;
            }).join('');
            const otros = ver.filter(a => !usados.has(a));
            if (otros.length) html += `${html ? '<h2>Otros</h2>' : ''}<ul>${otros.map(a => filaAlumno(a, 'grupo')).join('')}</ul>`;
        }
    }
    listEl.innerHTML = html;
    if (foco) [...listEl.querySelectorAll('[data-att-id]')].find(b => b.dataset.attId === foco)?.focus({ preventScroll: true });
}

// ── HORARIOS ──────────────────────────────────────────────
function aniosHtml(g, dia) {
    const clase = c => c.opcional ? 'opcional' : c.tipo;
    const filas = horarios.anios.filter(c => String(c.group_id) === String(g.id) && c.dia === dia);
    return Object.keys(CATEGORIAS).flatMap(k => filas.filter(c => clase(c) === k).sort((a, b) => a.anio - b.anio)
        .map(c => `<b class="anio ${k}" title="${CATEGORIAS[k]}">${Number(c.anio)}</b>`)).join('');
}
// La próxima fecha de ese día de la semana, contando hoy.
function proximaFecha(dia) {
    const hoy = getLimaTodayISO();
    return shiftISODate(hoy, (dia - getDayOfWeekFromISO(hoy) + 7) % 7);
}

function pintarHorarios() {
    const lista = document.getElementById('horario-lista');
    if (!lista) return;
    elegirAlInicio();
    const hoy = getDayOfWeekFromISO(getLimaTodayISO());
    document.getElementById('horario-sedes').innerHTML = chipsSedes();
    document.getElementById('horario-dias').innerHTML = [1, 2, 3, 4, 5, 6, 0].map(d => {
        const n = gruposDelDia(sedeActual, d).length;
        return `<button type="button" data-dia="${d}" aria-pressed="${d === diaHorario}" class="${n ? '' : 'libre'} ${d === hoy ? 'es-hoy' : ''}" aria-label="${DIAS_SEMANA[d]}${d === hoy ? ', hoy' : ''}${n ? '' : ', sin clase'}"><strong>${DIAS_SEMANA[d].slice(0, 3)}</strong><span>${d === hoy ? 'Hoy' : Number(proximaFecha(d).slice(8))}</span></button>`;
    }).join('');

    if (!horarios.grupos.length) {
        lista.innerHTML = rosterLoaded ? '<div class="vacio"><strong>No se pudieron cargar los horarios</strong><button type="button" class="boton rojo" data-reintentar>Reintentar</button></div>' : ESQUELETO;
        return;
    }
    const fecha = proximaFecha(diaHorario), cerrado = sinClase(fecha, sedeActual);
    const grupos = gruposDelDia(sedeActual, diaHorario);
    const clases = Object.keys(CATEGORIAS).filter(k => horarios.anios.some(c => c.dia === diaHorario && grupos.some(g => String(g.id) === String(c.group_id)) && (c.opcional ? 'opcional' : c.tipo) === k));
    lista.innerHTML = (cerrado ? `<p class="sin-clase">${formatDateBanner(fecha)}: no hay clases, ${escapeCoachHtml(cerrado.motivo || 'Feriado')}</p>` : '')
        + (grupos.length ? `<div class="tarjetas">${grupos.map(g => {
            const n = alumnosDeGrupo(g).length;
            return `<button type="button" class="tarjeta" data-ver-grupo="${escapeCoachHtml(g.id)}">
                <span class="tarjeta-hora">${rangoHoras(g)}${esAhora(g, diaHorario) ? '<em>Ahora</em>' : ''}</span>
                <strong>${escapeCoachHtml(g.code)}</strong>
                <span class="tarjeta-n">${rosterLoaded ? `${n} ${n === 1 ? 'alumno' : 'alumnos'}` : ''}</span>
                <span class="anios">${aniosHtml(g, diaHorario)}</span></button>`;
        }).join('')}</div>` : `<div class="vacio"><strong>${DIAS_SEMANA[diaHorario]} sin entrenamiento</strong></div>`)
        + (clases.length ? `<p class="leyenda">${clases.map(k => `<span><b class="anio ${k}"></b>${CATEGORIAS[k]}</span>`).join('')}</p>` : '');
}

function abrirGrupo(id) {
    const g = horarios.grupos.find(x => String(x.id) === String(id));
    if (!g) return;
    const hoy = getDayOfWeekFromISO(getLimaTodayISO());
    const esHoy = entrena(g.day_pattern, hoy);
    const alumnos = alumnosDeGrupo(g);
    document.getElementById('grupo-titulo').textContent = `Grupo ${g.code}`;
    document.getElementById('grupo-meta').textContent = `${jrHorario.largo(g.day_pattern)} · ${rangoHoras(g)}`;
    document.getElementById('grupo-cuerpo').innerHTML = `${esHoy ? `<button type="button" class="boton rojo ancho" data-tomar="${escapeCoachHtml(g.id)}">Tomar lista de hoy</button>` : ''}
        <h3>${alumnos.length} ${alumnos.length === 1 ? 'alumno' : 'alumnos'}</h3>
        <ul class="nombres">${alumnos.map(a => `<li><button type="button" data-history-id="${escapeCoachHtml(a.id)}">${escapeCoachHtml(a.full_name)}${a.present ? '<em>Llegó</em>' : ''}</button></li>`).join('')}</ul>`;
    document.getElementById('grupo').showModal();
}

// ── FICHA DEL ALUMNO ──────────────────────────────────────
let historyRequest = 0;
let fichaId = null;
function pintarFicha() {
    const a = asistenciaData.find(s => String(s.id) === String(fichaId));
    if (!a) return;
    const g = grupoDe(a), boton = document.getElementById('ficha-marcar');
    document.getElementById('history-student-name').textContent = a.full_name;
    document.getElementById('ficha-meta').textContent = [a.grupo && `Grupo ${a.grupo}`, jrHorario.largo(a.horario), g && rangoHoras(g), aliasSede(a.sede)].filter(Boolean).join(' · ');
    boton.textContent = a.present ? 'Quitar asistencia' : 'Marcar asistencia';
    boton.classList.toggle('rojo', !a.present);
    boton.disabled = attendanceBusy.has(String(a.id));
}

async function abrirHistorialAsistencia(studentId) {
    const student = asistenciaData.find(s => String(s.id) === String(studentId));
    if (!student) return;
    fichaId = student.id;
    pintarFicha();
    const dialog = document.getElementById('ficha');
    const content = document.getElementById('attendance-history-content');
    const bio = formatBioSummary(student.last_bio);
    const extra = `${student.debe ? '<p class="nota-pago">Pago por revisar con la academia</p>' : ''}${bio ? `<h3>Última medición</h3><p class="ultimo-registro">${escapeCoachHtml(bio)}</p>` : ''}`;
    content.innerHTML = `<div class="racha"><i class="esq-num"></i><span>entrenamientos<br>seguidos</span></div>${extra}`;
    if (!dialog.open) dialog.showModal();
    const request = ++historyRequest;
    try {
        const { data, error } = await window.supabaseClient.rpc('entrenador_historial_asistencia', { p_token: token, p_student_id: student.id });
        if (error) throw error;
        if (request !== historyRequest || !dialog.open) return;
        const sessions = data?.sessions || [], hoy = getLimaTodayISO();
        const estado = s => s.present ? ['si', 'Vino'] : s.date === hoy ? ['', 'Hoy'] : ['no', 'Faltó'];
        content.innerHTML = `<div class="racha"><strong>${data?.streak ?? '—'}</strong><span>${data?.streak === 1 ? 'entrenamiento<br>seguido' : 'entrenamientos<br>seguidos'}</span></div>
            <h3>Últimas clases</h3>${sessions.length ? `<ol class="clases">${sessions.map(s => `<li class="${estado(s)[0]}"><time>${escapeCoachHtml(formatDateBanner(s.date).replace(/ · .*/, ''))}</time><span>${estado(s)[1]}</span></li>`).join('')}</ol>` : '<p class="vacio">Aún no tiene asistencias</p>'}${extra}`;
    } catch {
        if (request === historyRequest) content.innerHTML = `<p class="vacio">No se pudo cargar su historial. Revisa tu internet.</p>${extra}`;
    }
}

// ── MARCAR Y QUITAR ───────────────────────────────────────
function markLocalStudentAttendance(studentId, present, time = null, source = null) {
    const item = asistenciaData.find(s => String(s.id) === String(studentId));
    if (!item) return;
    item.present = present;
    item.time = present ? (time || new Date().toISOString()) : null;
    item.attendance_source = present ? (source || 'manual') : null;
    if (present) recienMarcados.add(String(item.id));
    renderAsistencia();
}

function canEditAttendanceToday() {
    if (selectedDate === getLimaTodayISO()) return true;
    showCoachToast('Empezó otro día. Actualizando la lista.', 'error');
    loadAsistencia();
    return false;
}

let alConfirmar = null;
function confirmar(titulo, texto, boton, accion) {
    document.getElementById('confirmar-titulo').textContent = titulo;
    document.getElementById('confirmar-texto').textContent = texto;
    document.getElementById('confirmar-si').textContent = boton;
    alConfirmar = accion;
    document.getElementById('confirmar').showModal();
}

// Un toque marca. Solo pregunta cuando hoy no hay clases o al alumno no le toca.
function tocarAsistencia(studentId) {
    const a = asistenciaData.find(s => String(s.id) === String(studentId));
    if (!a || !canEditAttendanceToday()) return;
    if (a.present) return confirmar('¿Quitar la asistencia?', `${a.full_name} quedará sin asistencia hoy.`, 'Quitar', () => quitarAsistenciaManual(a.id));
    const cerrado = sinClase(selectedDate, a.sede);
    if (cerrado) return confirmar('Hoy no hay clases', `${cerrado.motivo || 'Feriado'}. ¿Marcar igual a ${a.full_name}?`, 'Marcar', () => marcarAsistenciaManual(a.id));
    if (!entrenaHoy(a)) return confirmar('Hoy no le toca entrenar', `¿Marcar igual a ${a.full_name}?`, 'Marcar', () => marcarAsistenciaManual(a.id));
    marcarAsistenciaManual(a.id);
}

function ocupar(key, si) {
    si ? attendanceBusy.add(key) : attendanceBusy.delete(key);
    renderAsistencia();
    pintarFicha();
}

async function marcarAsistenciaManual(studentId) {
    const student = asistenciaData.find(s => String(s.id) === String(studentId));
    const key = String(studentId);
    if (!student || student.present || attendanceBusy.has(key) || !canEditAttendanceToday()) return;
    // La asistencia manual necesita respuesta del servidor para no perder el aviso al administrador.
    if (!navigator.onLine) { showCoachToast('Sin internet. Usa el QR del alumno o conéctate.', 'error'); return; }
    ocupar(key, true);
    try {
        const res = await callMarcarAsistenciaRpc(student.id, null, selectedDate, 'manual');
        const actual = asistenciaData.find(s => String(s.id) === key) || student;
        actual.pending_sync = false;
        markLocalStudentAttendance(key, true, res.time, 'manual');
        navigator.vibrate?.(30);
        showCoachToast(`${student.full_name}: llegó`, 'success', res.status === 'duplicado' ? null : () => quitarAsistenciaManual(key));
    } catch (e) { showCoachToast('No se pudo marcar. ' + (e.message || 'Revisa tu internet.'), 'error'); }
    finally { ocupar(key, false); }
}

async function quitarAsistenciaManual(studentId) {
    const student = asistenciaData.find(s => String(s.id) === String(studentId));
    const key = String(studentId);
    if (!student || attendanceBusy.has(key) || !canEditAttendanceToday()) return;
    ocupar(key, true);
    try {
        const { error } = await window.supabaseClient.rpc('entrenador_quitar_asistencia', { p_token: token, p_student_id: student.id, p_fecha: selectedDate });
        if (error) throw error;
        recienMarcados.delete(key);
        markLocalStudentAttendance(key, false);
        showCoachToast('Asistencia quitada');
    } catch (e) { showCoachToast('No se pudo quitar. ' + (e.message || 'Revisa tu internet.'), 'error'); }
    finally { ocupar(key, false); }
}

function formatBioSummary(bio) {
    if (!bio || typeof bio !== 'object') return '';
    const parts = [];
    if (bio.talla != null) parts.push(`${bio.talla} m`);
    if (bio.peso != null) parts.push(`${bio.peso} kg`);
    if (bio.tiempo_sprint != null) parts.push(`20 m en ${bio.tiempo_sprint} s`);
    if (!parts.length) return '';
    return bio.fecha ? `${parts.join(' · ')} (${bio.fecha})` : parts.join(' · ');
}

// ── TOQUES ────────────────────────────────────────────────
document.addEventListener('click', event => {
    const b = event.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if ('cerrar' in d) b.closest('dialog').close();
    else if (d.tab) goTab(d.tab);
    else if (d.sede) elegirSede(d.sede);
    else if ('grupo' in d) { grupoActual = d.grupo; recienMarcados.clear(); renderAsistencia(); }
    else if (d.estado) setFiltroAsist(d.estado);
    else if (d.attId) tocarAsistencia(d.attId);
    else if (d.historyId) { document.getElementById('grupo').close(); abrirHistorialAsistencia(d.historyId); }
    else if (d.dia) { diaHorario = Number(d.dia); pintarHorarios(); }
    else if (d.verGrupo) abrirGrupo(d.verGrupo);
    else if (d.tomar) { document.getElementById('grupo').close(); grupoActual = d.tomar; setFiltroAsist('todos'); goTab('asistencia'); }
    else if ('reintentar' in d || b.id === 'btn-actualizar') loadAsistencia();
    else if (b.id === 'ficha-marcar') tocarAsistencia(fichaId);
    else if (b.id === 'ficha-medir') { const a = asistenciaData.find(s => String(s.id) === String(fichaId)); if (a) { document.getElementById('ficha').close(); abrirBiometria(a.id, a.full_name, a); } }
    else if (b.id === 'confirmar-si') { document.getElementById('confirmar').close(); const hacer = alConfirmar; alConfirmar = null; hacer?.(); }
    else if (b.id === 'mode-asistencia') setScanMode('asistencia');
    else if (b.id === 'mode-medir') setScanMode('medir');
    else if (b.id === 'btn-close-bio') cerrarBiometria();
    else if (b.id === 'btn-save-bio') guardarBiometria();
});
document.addEventListener('click', event => { if (event.target.matches('dialog.hoja:not(#modal-biometria)')) event.target.close(); });
document.getElementById('filtro-ent-nombre')?.addEventListener('input', renderAsistencia);
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && (Date.now() - ultimaCarga > 60000 || selectedDate !== getLimaTodayISO())) loadAsistencia(selectedDate, { silent: true });
});

// ── MODAL DE BIOMETRÍA ────────────────────────────────────
function abrirBiometria(id, nombre, studentObj = null, context = null) {
    const modal = document.getElementById('modal-biometria');
    if (!modal) return;

    const student = studentObj || asistenciaData.find(s => String(s.id) === String(id)) || null;
    lastBioContext = context ? { ...context, student: student || { id, full_name: nombre } } : null;

    document.getElementById('bio-student-id').value = id;
    document.getElementById('bio-student-name').textContent = nombre || 'Alumno';

    const metaEl = document.getElementById('bio-student-meta');
    if (metaEl) metaEl.textContent = [student?.grupo && `Grupo ${student.grupo}`, aliasSede(student?.sede)].filter(Boolean).join(' · ');

    const lastEl = document.getElementById('bio-last-record');
    const summary = formatBioSummary(student?.last_bio);
    if (lastEl) {
        if (summary) {
            lastEl.textContent = `Última: ${summary}`;
            lastEl.hidden = false;
        } else {
            lastEl.textContent = '';
            lastEl.hidden = true;
        }
    }

    document.getElementById('bio-fecha').value = formatBioMonth(selectedDate);
    document.getElementById('bio-talla').value = '';
    document.getElementById('bio-peso').value = '';
    document.getElementById('bio-sprint').value = '';

    modalBioOpen = true;
    if (!modal.open) modal.showModal();
    setTimeout(() => document.getElementById('bio-talla')?.focus(), 60);
}

function cerrarBiometria() {
    const modal = document.getElementById('modal-biometria');
    if (modal?.open) modal.close();
    modalBioOpen = false;
    lastBioContext = null;
}

async function guardarBiometria() {
    const id = document.getElementById('bio-student-id').value;
    const nombre = document.getElementById('bio-student-name')?.textContent || 'Alumno';
    const fechaTxt = document.getElementById('bio-fecha')?.value.trim() || formatBioMonth(selectedDate);

    const rawTalla = document.getElementById('bio-talla').value.trim();
    const rawPeso = document.getElementById('bio-peso').value.trim();
    const rawSprint = document.getElementById('bio-sprint').value.trim();

    const talla = rawTalla !== '' ? parseFloat(rawTalla) : null;
    const peso = rawPeso !== '' ? parseFloat(rawPeso) : null;
    const sprint = rawSprint !== '' ? parseFloat(rawSprint) : null;

    if (!id) return;

    if (talla === null && peso === null && sprint === null) {
        showCoachToast('Ingresa al menos talla, peso o tiempo de sprint.', 'error');
        return;
    }

    if (talla !== null && (!Number.isFinite(talla) || talla <= 0 || talla > 2.5)) {
        const hintCm = Number.isFinite(talla) && talla > 3 && talla <= 250
            ? ` (en metros, ej. ${(talla / 100).toFixed(2)})`
            : '';
        showCoachToast(`Estatura inválida${hintCm}. Usa metros entre 0.50 y 2.50.`, 'error');
        return;
    }
    if (peso !== null && (!Number.isFinite(peso) || peso <= 0 || peso > 200)) {
        showCoachToast('Peso inválido. Usa kg entre 1 y 200.', 'error');
        return;
    }
    if (sprint !== null && (!Number.isFinite(sprint) || sprint <= 0 || sprint > 60)) {
        showCoachToast('Tiempo de sprint inválido (1 a 60 seg).', 'error');
        return;
    }

    const saveBtn = document.getElementById('btn-save-bio');
    if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Guardando…';
    }

    try {
        let savedRecord = { fecha: fechaTxt, talla, peso, tiempo_sprint: sprint };
        const res = await window.supabaseClient.rpc('entrenador_guardar_biometria', {
            p_token: token,
            p_student_id: id,
            p_talla: talla,
            p_peso: peso,
            p_sprint: sprint,
            p_fecha: fechaTxt
        });

        if (res.error) {
            if (isRpcMissingError(res.error)) {
                const legacy = await window.supabaseClient.rpc('entrenador_guardar_biometria', {
                    p_token: token,
                    p_student_id: id,
                    p_talla: talla,
                    p_peso: peso,
                    p_sprint: sprint
                });
                if (legacy.error) throw legacy.error;
            } else {
                throw res.error;
            }
        } else if (res.data?.record) {
            savedRecord = res.data.record;
        }

        const localStudent = asistenciaData.find(s => String(s.id) === String(id));
        if (localStudent) localStudent.last_bio = savedRecord;

        if (lastBioContext?.viaMethod) {
            addHistory('success', nombre, {
                method: lastBioContext.viaMethod,
                action: 'Medición',
                student: localStudent || { id, full_name: nombre, last_bio: savedRecord }
            });
        }

        cerrarBiometria();
        playSuccess();
        showCoachToast(`Medición guardada: ${nombre}`, 'success');
    } catch (e) {
        console.error(e);
        showCoachToast('No se pudo guardar: ' + (e.message || 'problema de conexión.'), 'error');
    } finally {
        if (saveBtn) {
            saveBtn.disabled = false;
            saveBtn.textContent = 'Guardar medición';
        }
    }
}

let coachToastTimer = null;
function showCoachToast(message, type = '', deshacer = null) {
    const toast = document.getElementById('coach-toast');
    if (!toast) return;
    clearTimeout(coachToastTimer);
    toast.textContent = message;
    toast.className = `coach-toast show ${type}`.trim();
    if (deshacer) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = 'Deshacer';
        b.addEventListener('click', () => { toast.className = 'coach-toast'; deshacer(); }, { once: true });
        toast.append(b);
    }
    // Encima de cualquier ventana abierta.
    if (toast.showPopover) { toast.popover = 'manual'; try { toast.hidePopover(); } catch {} toast.showPopover(); }
    coachToastTimer = setTimeout(() => { toast.className = 'coach-toast'; try { toast.hidePopover?.(); } catch {} }, deshacer ? 5000 : 3400);
}
