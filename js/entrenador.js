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

const CAL_SCHEDULE = {
    LMV: [1, 3, 5],
    LXS: [1, 3, 6],
    MJS: [2, 4, 6]
};

const COACH_HORARIOS_MULTI_VALUE = '__coach_horarios__';

let coachProfile = loadStoredCoachProfile();
let selectedDate = getLimaTodayISO();
let scanMode = 'asistencia'; // 'asistencia' | 'medir'
let cameraPausedByUser = false;
let modalBioOpen = false;
let lastBioContext = null;

let asistenciaData = [];
let rosterLoaded = false;
let filtroAsist = 'todos';
let onlyScheduledDay = true;
const attendanceBusy = new Set();
let coachDefaultsApplied = false;
let userTouchedFilters = false;
let coachDefaultFilterState = { sede: '', horario: '', horariosMulti: [], turno: '', grupo: '' };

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
    const shortName = fullName.split(/\s+/)[0] || 'Profe';
    const nameEl = document.getElementById('coach-email');
    const avatarEl = document.getElementById('coach-avatar');
    const assignEl = document.getElementById('coach-assignment');
    if (nameEl) nameEl.textContent = fullName;
    if (avatarEl) avatarEl.textContent = shortName.charAt(0).toUpperCase() || 'P';
    if (assignEl) {
        const parts = [coachProfile.sede, coachProfile.horarios].filter(Boolean);
        assignEl.textContent = parts.length ? parts.join(' · ') : 'ENTRENADOR JR STARS';
    }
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
    }).format(dt).replace('.', '');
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

function getScheduledHorariosForDate(iso) {
    const dow = getDayOfWeekFromISO(iso);
    return Object.entries(CAL_SCHEDULE)
        .filter(([, days]) => days.includes(dow))
        .map(([code]) => code);
}

function doesHorarioTrainOnDate(horario, iso) {
    const key = String(horario || '').trim().toUpperCase();
    const days = CAL_SCHEDULE[key];
    if (!days) return false;
    return days.includes(getDayOfWeekFromISO(iso));
}

function updateDateBarUI() {
    const today = getLimaTodayISO();
    const isToday = selectedDate === today;
    const dateInput = document.getElementById('coach-date');
    const dateLabel = document.getElementById('coach-date-label');
    const daySchedule = document.getElementById('coach-day-schedule');
    const todayBtn = document.getElementById('btn-date-today');
    const scanDateBanner = document.getElementById('scan-date-banner');
    const historyPill = document.getElementById('history-date-pill');
    const chipDia = document.getElementById('chip-dia');

    if (dateInput && dateInput.value !== selectedDate) dateInput.value = selectedDate;
    if (dateLabel) dateLabel.textContent = formatDateBanner(selectedDate);
    if (todayBtn) todayBtn.hidden = isToday;

    const scheduled = getScheduledHorariosForDate(selectedDate);
    if (daySchedule) {
        if (scheduled.length) {
            daySchedule.textContent = scheduled.join(' · ');
            daySchedule.hidden = false;
        } else {
            daySchedule.textContent = 'Domingo';
            daySchedule.hidden = false;
        }
    }

    if (chipDia) {
        chipDia.textContent = isToday ? 'Entrenan hoy' : 'Entrenan este día';
    }

    if (historyPill) {
        historyPill.textContent = isToday ? 'HOY' : selectedDate.slice(5).split('-').reverse().join('/');
    }

    if (scanDateBanner) {
        if (isToday) {
            scanDateBanner.hidden = true;
            scanDateBanner.textContent = '';
        } else {
            scanDateBanner.hidden = false;
            scanDateBanner.textContent = `Sesión en otra fecha: los registros de asistencia se guardarán para ${formatDateBanner(selectedDate)}.`;
        }
    }
}

function setSelectedDate(nextISO) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(nextISO || ''))) return;
    if (nextISO !== getLimaTodayISO()) return;
    if (nextISO === selectedDate) return;
    selectedDate = nextISO;
    updateDateBarUI();
    loadAsistencia(selectedDate);
}

// ── INICIALIZACIÓN DE DOM & PWA ───────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    updateCoachHeaderUI();
    updateDateBarUI();
    setScanMode('asistencia');

    document.getElementById('btn-date-prev')?.addEventListener('click', () => {
        setSelectedDate(shiftISODate(selectedDate, -1));
    });
    document.getElementById('btn-date-next')?.addEventListener('click', () => {
        setSelectedDate(shiftISODate(selectedDate, 1));
    });
    document.getElementById('btn-date-today')?.addEventListener('click', () => {
        setSelectedDate(getLimaTodayISO());
    });
    document.getElementById('coach-date')?.addEventListener('change', (ev) => {
        if (ev.target.value) setSelectedDate(ev.target.value);
    });

    document.getElementById('btn-camera-toggle')?.addEventListener('click', toggleCameraPause);
    document.getElementById('nfc-badge')?.addEventListener('click', () => initNFC({ interactive: true }));
    document.getElementById('scan-manual-form')?.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const input = document.getElementById('scan-manual-code');
        const value = input?.value.trim() || '';
        if (!value) {
            showCoachToast('Ingresa o lee un código QR / NFC / DNI primero.', 'error');
            input?.focus();
            return;
        }
        input.value = '';
        handleScan(value, 'nfc');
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
            : 'Modo sin conexión';
        badge.classList.add('visible');
    } else if (pendingCount > 0) {
        badge.textContent = expiredPendingCount ? `${expiredPendingCount} de días anteriores: avisar al admin` : `${pendingCount} pendiente${pendingCount !== 1 ? 's' : ''}`;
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
const FLASH_DUR = 3200;
const FLASH_CFG = {
    success: { icon: '✅', status: '¡BIENVENIDO!' },
    warning: { icon: '⚠️', status: 'YA REGISTRADO' },
    debe: { icon: '🚫', status: 'MENSUALIDAD VENCIDA' },
    error: { icon: '❌', status: 'CREDENCIAL INVÁLIDA' },
    offline_ok: { icon: '📶', status: 'REGISTRADO OFFLINE' },
    offline_need: { icon: '📡', status: 'REQUIERE CONEXIÓN' }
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
    overlay.className = `flash-overlay show ${estado}`;
    iconEl.textContent = cfg.icon;
    nameEl.textContent = nombre || '';
    statusEl.textContent = cfg.status;
    detEl.textContent = detalle || '';

    barEl.style.cssText = '';
    void barEl.offsetWidth;
    barEl.style.setProperty('--flash-dur', `${FLASH_DUR}ms`);

    flashHideTimer = setTimeout(() => { overlay.className = 'flash-overlay'; }, FLASH_DUR);
}

// ── HISTORIAL DE ESCANEOS / MEDICIONES ────────────────────
const histItems = [];
function addHistory(estado, nombre, { method = 'QR', action = 'Asistencia', student = null } = {}) {
    const ul = document.getElementById('scan-history');
    if (!ul) return;
    const hora = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    histItems.unshift({ estado, nombre, hora, method, action, student });
    if (histItems.length > 25) histItems.pop();

    ul.innerHTML = histItems.map((h, idx) => {
        const meta = `${h.action} · ${h.method} · ${h.hora}`;
        const canMeasure = Boolean(h.student && h.student.id);
        return `
        <li class="history-item ${h.estado}">
            <div class="history-item-main">
                <div class="h-dot"></div>
                <div class="history-item-copy">
                    <span class="h-name">${escapeCoachHtml(h.nombre)}</span>
                    <span class="h-meta">${escapeCoachHtml(meta)}</span>
                </div>
            </div>
            <div class="history-item-actions">
                ${canMeasure ? `<button type="button" class="history-medir-btn" data-hist-idx="${idx}">Medir</button>` : ''}
            </div>
        </li>`;
    }).join('');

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
    document.getElementById('roster-mode-label').textContent = scanMode === 'medir' ? 'Mediciones físicas' : 'Lista de hoy';
    document.getElementById('roster-measure-label').textContent = scanMode === 'medir' ? 'Volver a llamar lista' : 'Abrir mediciones físicas';
    renderAsistencia();
    const isMedir = scanMode === 'medir';

    const btnAsist = document.getElementById('mode-asistencia');
    const btnMedir = document.getElementById('mode-medir');
    const box = document.getElementById('scanner-box');
    const label = document.getElementById('scanner-mode-label');
    const hint = document.getElementById('scan-hint');
    const accent = document.getElementById('scanner-title-accent');

    btnAsist?.classList.toggle('active', !isMedir);
    btnAsist?.setAttribute('aria-selected', String(!isMedir));
    btnMedir?.classList.toggle('active', isMedir);
    btnMedir?.setAttribute('aria-selected', String(isMedir));
    box?.classList.toggle('is-measure-mode', isMedir);

    if (accent) accent.textContent = isMedir ? 'MIDE.' : 'CONFIRMA.';
    if (label) {
        label.textContent = isMedir
            ? 'MODO MEDIR FÍSICA · CÁMARA / NFC'
            : 'MODO ASISTENCIA · CÁMARA / NFC';
    }
    if (hint) {
        hint.textContent = isMedir
            ? 'Acerca el QR o medallón NFC del alumno para abrir su ficha de talla, peso y sprint'
            : 'Acerca el QR o medallón NFC del alumno para marcar asistencia';
    }
}

// ── RESOLUCIÓN DE ALUMNO & ESCÁNER QR/NFC ─────────────────
let processing = false;
const RESUME_DELAY = 2200;

function extractCodeFromScan(decodedText) {
    let code = String(decodedText || '').replace(/[\x00-\x1F\x7F-\x9F]/g, '').trim();
    if (!code) return '';
    try {
        const url = new URL(code);
        code = url.searchParams.get('code') || code;
    } catch {
        const match = code.match(/[?&]code=([^&]+)/i);
        if (match) {
            try { code = decodeURIComponent(match[1]); } catch { code = match[1]; }
        }
    }
    return code.trim();
}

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

function pauseQrReader() {
    try { qrScanner?.pause(true); } catch {}
}

function resumeQrReader() {
    if (cameraPausedByUser || modalBioOpen || !document.getElementById('tab-scanner')?.classList.contains('active')) return;
    try { qrScanner?.resume(); } catch {}
}

function toggleCameraPause() {
    cameraPausedByUser = !cameraPausedByUser;
    const btn = document.getElementById('btn-camera-toggle');
    if (btn) btn.textContent = cameraPausedByUser ? 'Reanudar cámara' : 'Pausar cámara';
    if (cameraPausedByUser) {
        pauseQrReader();
    } else {
        resumeQrReader();
    }
}

async function handleScan(decodedText, source = 'qr') {
    if (processing || modalBioOpen) return;
    if (scanMode === 'asistencia' && !canEditAttendanceToday()) return;
    const code = extractCodeFromScan(decodedText);
    if (!code) return;

    processing = true;
    pauseQrReader();

    const methodLabel = source === 'nfc' ? 'NFC' : 'QR';

    try {
        const resolved = await resolveStudentForScan(code);

        if (resolved.invalid) {
            playError();
            showFlash('error', 'QR INVÁLIDO', resolved.reason || 'Firma incorrecta.');
            addHistory('error', 'Credencial inválida', { method: methodLabel, action: 'Error' });
            scheduleResume();
            return;
        }

        if (resolved.offlineNeed) {
            playError();
            showFlash('offline_need', 'SIN CONEXIÓN', 'Esta credencial requiere internet.');
            addHistory('error', 'Sin conexión', { method: methodLabel, action: 'Sin red' });
            scheduleResume();
            return;
        }

        if (!resolved.found || !resolved.student) {
            playError();
            showFlash('error', 'NO ENCONTRADO', 'Alumno o credencial no registrada.');
            addHistory('error', 'No encontrado', { method: methodLabel, action: 'Error' });
            scheduleResume();
            return;
        }

        const student = resolved.student;
        const nombreFinal = student.full_name || 'Alumno';

        // ── MODO MEDIR FÍSICA ──────────────────────────────
        if (scanMode === 'medir') {
            playMeasure();
            processing = false;
            abrirBiometria(student.id, nombreFinal, student, { viaMethod: methodLabel });
            return;
        }

        // ── MODO ASISTENCIA ────────────────────────────────
        if (student.is_active === false) {
            playDebe();
            showFlash('debe', nombreFinal, 'Este alumno está marcado como inactivo.');
            addHistory('debe', nombreFinal, { method: methodLabel, action: 'Inactivo', student });
            scheduleResume();
            return;
        }

        const debe = resolved.offlineParsed ? resolved.offlineParsed.debe : !!student.valid_until && shiftISODate(String(student.valid_until).slice(0,10),15)<getLimaTodayISO();
        if (debe) {
            playDebe();
            showFlash('debe', nombreFinal, 'Mensualidad vencida. Contacta al administrador.');
            addHistory('debe', nombreFinal, { method: methodLabel, action: 'Vencido', student });
            scheduleResume();
            return;
        }

        // Offline con JRS válido
        if (resolved.offlineParsed && !navigator.onLine) {
            if (selectedDate !== getLimaTodayISO()) {
                playError();
                showFlash('offline_need', 'SIN CONEXIÓN', 'Para marcar otra fecha necesitas internet.');
                scheduleResume();
                return;
            }
            await queueScan(student.id,resolved.credential_id,source);
            student.pending_sync=true;
            playWarning();
            showFlash('offline_ok', nombreFinal, 'Pendiente de sincronizar; aún no es asistencia confirmada.');
            addHistory('success', nombreFinal, { method: methodLabel, action: 'Asistencia offline', student });
            markLocalStudentAttendance(student.id, true, new Date().toISOString(), source);
            scheduleResume();
            return;
        }

        // Online: registrar vía RPC
        const marcado = await callMarcarAsistenciaRpc(student.id, resolved.credential_id, selectedDate, source);

        if (marcado.status === 'duplicado') {
            playWarning();
            showFlash('warning', nombreFinal, `Ya marcó asistencia (${formatDateBanner(selectedDate)}).`);
            addHistory('warning', nombreFinal, { method: methodLabel, action: 'Ya marcado', student });
            markLocalStudentAttendance(student.id, true, marcado.time || new Date().toISOString(), source);
            scheduleResume();
            return;
        }

        playSuccess();
        showFlash('success', nombreFinal, selectedDate === getLimaTodayISO() ? '' : `Registrado para ${formatDateBanner(selectedDate)}`);
        addHistory('success', nombreFinal, { method: methodLabel, action: 'Asistencia', student });
        markLocalStudentAttendance(student.id, true, marcado.time || new Date().toISOString(), source);
    } catch (e) {
        console.error(e);
        playError();
        showFlash('error', 'ERROR', e.message || 'Fallo al procesar lectura.');
    }

    scheduleResume();
}

function scheduleResume() {
    setTimeout(() => {
        processing = false;
        resumeQrReader();
    }, RESUME_DELAY);
}

// ── NAVEGACIÓN TABS ───────────────────────────────────────
function goTab(name, btn) {
    document.querySelectorAll('.tab-page').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.bnav-btn').forEach(b => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
    });
    document.getElementById('tab-' + name)?.classList.add('active');
    btn?.classList.add('active');
    btn?.setAttribute('aria-selected', 'true');
    if (name === 'asistencia') {
        pauseQrReader();
        loadAsistencia(selectedDate);
    } else {
        startCoachScanner();
        resumeQrReader();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ── QR SCANNER ────────────────────────────────────────────
let qrScanner = null;

window.addEventListener('load', () => {
    initSyncWorker();
    refreshCoachProfileFromServer();
    loadAsistencia(selectedDate, { silent: true });

});

let coachScannerStarted = false;
function startCoachScanner() {
    if (coachScannerStarted) return;
    coachScannerStarted = true;
    setTimeout(() => {
        const readerEl = document.getElementById('reader');
        if (readerEl && typeof Html5QrcodeScanner === 'function') {
            try {
                qrScanner = new Html5QrcodeScanner('reader', {
                    fps: 15,
                    qrbox: { width: 240, height: 240 },
                    rememberLastUsedCamera: true,
                    showTorchButtonIfSupported: true
                });
                qrScanner.render(
                    decoded => handleScan(decoded, 'qr'),
                    () => {}
                );
            } catch (err) {
                console.warn('Cámara QR no iniciada:', err?.message || err);
            }
        }
        initNFC({ interactive: false });
    }, 350);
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

// ── NFC (WEB NFC + NFC USB) ───────────────────────────────
const NDEF_URI_PREFIXES_ENT = [
    '', 'http://www.', 'https://www.', 'http://', 'https://',
    'tel:', 'mailto:', 'ftp://anonymous:anonymous@', 'ftp://ftp.',
    'ftps://', 'sftp://', 'smb://', 'nfs://', 'ftp://', 'dav://',
    'news:', 'telnet://', 'imap:', 'rtsp://', 'urn:', 'pop:', 'sip:',
    'sips:', 'tftp:', 'btspp://', 'btl2cap://', 'btgoep://',
    'tcpobex://', 'irdaobex://', 'file://', 'urn:epc:id:',
    'urn:epc:tag:', 'urn:epc:pat:', 'urn:epc:raw:', 'urn:epc:', 'urn:nfc:',
];

let nfcReaderActive = false;

function setNfcBadgeState(state, text) {
    const badge = document.getElementById('nfc-badge');
    if (!badge) return;
    badge.classList.remove('is-ready', 'is-active', 'is-usb', 'visible');
    if (state === 'active') badge.classList.add('is-active', 'visible');
    else if (state === 'ready') badge.classList.add('is-ready');
    else badge.classList.add('is-usb');
    const span = badge.querySelector('span');
    if (span) span.textContent = text;
}

function _entNfcExtract(record) {
    let fullText = null;
    try {
        if (record.recordType === 'url') {
            const bytes = new Uint8Array(record.data.buffer, record.data.byteOffset, record.data.byteLength);
            const prefix = NDEF_URI_PREFIXES_ENT[bytes[0]] ?? '';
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
        } catch {}
        const idx = fullText.indexOf('?code=');
        if (idx !== -1) return decodeURIComponent(fullText.slice(idx + 6));
        return null;
    }
    if (fullText.startsWith('JRS:') || fullText.startsWith('STU-')) return fullText;
    if (fullText.includes('?code=')) return decodeURIComponent(fullText.split('?code=')[1]);
    return fullText;
}

async function initNFC({ interactive = false } = {}) {
    if (!('NDEFReader' in window)) {
        setNfcBadgeState('usb', 'NFC USB / Manual');
        if (interactive) {
            showCoachToast('Este navegador usa lector NFC USB o entrada manual abajo.', '');
            document.getElementById('scan-manual-code')?.focus();
        }
        return;
    }

    if (nfcReaderActive) {
        if (interactive) showCoachToast('NFC ya está escuchando.', 'success');
        return;
    }

    try {
        const ndef = new NDEFReader();
        await ndef.scan();
        nfcReaderActive = true;
        setNfcBadgeState('active', 'NFC Activo');
        if (interactive) showCoachToast('NFC activado. Acerca una tarjeta o medallón.', 'success');

        ndef.addEventListener('reading', ({ message, serialNumber }) => {
            let extracted = null;
            for (const record of (message?.records || [])) {
                const code = _entNfcExtract(record);
                if (code) {
                    extracted = code;
                    break;
                }
            }
            if (!extracted && serialNumber) {
                extracted = String(serialNumber).replace(/[^a-zA-Z0-9:-]/g, '').trim();
            }
            if (extracted) handleScan(extracted, 'nfc');
        });
    } catch (e) {
        setNfcBadgeState('ready', 'Activar NFC');
        if (interactive) {
            showCoachToast('No se pudo activar NFC: ' + (e.message || 'permiso denegado.'), 'error');
        }
    }
}

// ── PARSER DE SEDE Y HORARIO DEL ENTRENADOR ───────────────
function normalizeSedeAlias(value) {
    const norm = normalizeCoachSearch(value);
    if (!norm) return '';
    if (norm.includes('bosque') || norm.includes('molina')) return 'la molina';
    if (norm.includes('yecilu') || norm.includes('yesilu') || norm.includes('torrecita')) return 'las torrecitas';
    if (norm.includes('misti')) return 'el misti';
    return norm;
}

function extractHorarioPatternsFromText(rawText) {
    const norm = normalizeCoachSearch(rawText);
    if (!norm) return [];
    const found = new Set();

    if (/\blmv\b/.test(norm)) found.add('LMV');
    if (/\blxs\b/.test(norm)) found.add('LXS');
    if (/\bmjs\b/.test(norm)) found.add('MJS');

    const hasLu = /\blun(es)?\b/.test(norm);
    const hasMa = /\bmar(tes)?\b/.test(norm);
    const hasMi = /\bmier(coles)?\b/.test(norm);
    const hasJu = /\bjue(ves)?\b/.test(norm);
    const hasVi = /\bvie(rnes)?\b/.test(norm);
    const hasSa = /\bsab(ado)?\b/.test(norm);

    if (hasMa && hasJu) found.add('MJS');
    if (hasLu && hasMi && hasVi) found.add('LMV');
    if (hasLu && hasMi && hasSa && !hasVi) found.add('LXS');
    if (hasLu && hasMi && !hasVi && !hasSa) found.add('LXS');

    return [...found];
}

function extractTurnoFromText(rawText) {
    const norm = normalizeCoachSearch(rawText);
    if (!norm) return '';

    const hasMananaWord = /\bmanan(a|as)\b/.test(norm);
    const hasTardeWord = /\b(tarde|tardes|noche)\b/.test(norm);
    if (hasMananaWord && !hasTardeWord) return 'Mañana';
    if (hasTardeWord && !hasMananaWord) return 'Tarde';
    if (hasMananaWord && hasTardeWord) return '';

    const timeMatches = [...norm.matchAll(/(\d{1,2})(?::(\d{2}))?\s*(a\.?\s*m\.?|p\.?\s*m\.?|am|pm)?/g)];
    const turnos = new Set();
    for (const m of timeMatches) {
        let hour = Number(m[1]);
        const meridiem = (m[3] || '').replace(/[.\s]/g, '');
        if (!meridiem) continue;
        if (meridiem === 'pm' && hour < 12) hour += 12;
        if (meridiem === 'am' && hour === 12) hour = 0;
        turnos.add(hour < 12 ? 'Mañana' : 'Tarde');
    }
    if (turnos.size === 1) return [...turnos][0];
    return '';
}

function extractGroupFromText(rawText, availableGrupos = []) {
    const norm = normalizeCoachSearch(rawText);
    if (!norm || !availableGrupos.length) return '';

    const matches = new Set();
    availableGrupos.forEach(grupo => {
        const gNorm = normalizeCoachSearch(grupo);
        if (!gNorm) return;
        if (gNorm.length === 1) {
            const re = new RegExp(`\\bgrupo\\s+${gNorm}\\b`, 'i');
            if (re.test(norm)) matches.add(grupo);
        } else {
            const re = new RegExp(`\\b${gNorm}\\b`, 'i');
            if (re.test(norm)) matches.add(grupo);
        }
    });

    return matches.size === 1 ? [...matches][0] : '';
}

function parseCoachScheduleFilters(coach, availableOptions, selectedDateISO) {
    const result = { sede: '', horario: '', horariosMulti: [], turno: '', grupo: '' };
    if (!coach) return result;

    // 1. Sede (solo si el entrenador tiene sede asignada)
    const rawSede = String(coach.sede || '').trim();
    if (rawSede && Array.isArray(availableOptions.sedes)) {
        const targetNorm = normalizeCoachSearch(rawSede);
        const targetAlias = normalizeSedeAlias(rawSede);
        const exactMatch = availableOptions.sedes.find(s => normalizeCoachSearch(s) === targetNorm);
        const aliasMatch = exactMatch || availableOptions.sedes.find(s => normalizeSedeAlias(s) === targetAlias);
        if (aliasMatch) result.sede = aliasMatch;
    }

    // 2. Horarios (solo si el entrenador tiene horarios asignados)
    const rawHorarios = String(coach.horarios || '').trim();
    if (!rawHorarios) return result;

    const patterns = extractHorarioPatternsFromText(rawHorarios)
        .filter(p => (availableOptions.horarios || []).includes(p));

    if (patterns.length === 1) {
        result.horario = patterns[0];
    } else if (patterns.length > 1) {
        const trainingToday = patterns.filter(p => doesHorarioTrainOnDate(p, selectedDateISO));
        if (trainingToday.length === 1) {
            result.horario = trainingToday[0];
        } else {
            result.horariosMulti = patterns;
            result.horario = COACH_HORARIOS_MULTI_VALUE;
        }
    }

    const detectedTurno = extractTurnoFromText(rawHorarios);
    if (detectedTurno && (availableOptions.turnos || []).includes(detectedTurno)) {
        result.turno = detectedTurno;
    }

    const detectedGrupo = extractGroupFromText(rawHorarios, availableOptions.grupos || []);
    if (detectedGrupo) {
        result.grupo = detectedGrupo;
    }

    return result;
}

function applyCoachDefaultFilters({ force = false } = {}) {
    const availableOptions = {
        sedes: [...new Set(asistenciaData.map(item => item.sede).filter(Boolean))],
        horarios: [...new Set(asistenciaData.map(item => item.horario).filter(Boolean))],
        turnos: [...new Set(asistenciaData.map(item => item.turno).filter(Boolean))],
        grupos: [...new Set(asistenciaData.map(item => item.grupo).filter(Boolean))]
    };

    coachDefaultFilterState = parseCoachScheduleFilters(coachProfile, availableOptions, selectedDate);
    const hasDefaults = Boolean(
        coachDefaultFilterState.sede
        || coachDefaultFilterState.horario
        || coachDefaultFilterState.turno
        || coachDefaultFilterState.grupo
    );

    const applyBtn = document.getElementById('btn-apply-coach-defaults');
    if (applyBtn) applyBtn.hidden = !hasDefaults;

    if (!hasDefaults) {
        updateCoachFilterBanner();
        return false;
    }

    if (!force && (coachDefaultsApplied || userTouchedFilters)) {
        updateCoachFilterBanner();
        return false;
    }

    const selSede = document.getElementById('filtro-ent-sede');
    const selHorario = document.getElementById('filtro-ent-horario');
    const selTurno = document.getElementById('filtro-ent-turno');
    const selGrupo = document.getElementById('filtro-ent-grupo');

    if (selSede) selSede.value = coachDefaultFilterState.sede || '';
    if (selHorario) {
        if (coachDefaultFilterState.horario === COACH_HORARIOS_MULTI_VALUE
            && ![...selHorario.options].some(o => o.value === COACH_HORARIOS_MULTI_VALUE)) {
            selHorario.add(new Option(
                `Mis horarios (${coachDefaultFilterState.horariosMulti.join(' / ')})`,
                COACH_HORARIOS_MULTI_VALUE
            ));
        }
        selHorario.value = coachDefaultFilterState.horario || '';
    }
    if (selTurno) selTurno.value = coachDefaultFilterState.turno || '';
    if (selGrupo) selGrupo.value = coachDefaultFilterState.grupo || '';

    coachDefaultsApplied = true;
    if (force) {
        userTouchedFilters = false;
        renderAsistencia();
    }
    updateCoachFilterBanner();
    return true;
}

function updateCoachFilterBanner() {
    const banner = document.getElementById('coach-auto-filter-banner');
    const textEl = document.getElementById('coach-auto-filter-text');
    const btnMyFilter = document.getElementById('btn-banner-my-filter');
    const btnShowAll = document.getElementById('btn-banner-show-all');
    if (!banner || !textEl) return;

    const hasDefaults = Boolean(
        coachDefaultFilterState.sede
        || coachDefaultFilterState.horario
        || coachDefaultFilterState.turno
        || coachDefaultFilterState.grupo
    );

    if (!hasDefaults) {
        banner.hidden = true;
        return;
    }

    const qSede = document.getElementById('filtro-ent-sede')?.value || '';
    const qHorario = document.getElementById('filtro-ent-horario')?.value || '';
    const qTurno = document.getElementById('filtro-ent-turno')?.value || '';
    const qGrupo = document.getElementById('filtro-ent-grupo')?.value || '';

    const matchesDefaults =
        qSede === (coachDefaultFilterState.sede || '')
        && qHorario === (coachDefaultFilterState.horario || '')
        && qTurno === (coachDefaultFilterState.turno || '')
        && qGrupo === (coachDefaultFilterState.grupo || '');

    const parts = [];
    if (coachDefaultFilterState.sede) parts.push(`Sede: ${coachDefaultFilterState.sede}`);
    if (coachDefaultFilterState.horario === COACH_HORARIOS_MULTI_VALUE) {
        parts.push(`Horarios: ${coachDefaultFilterState.horariosMulti.join(', ')}`);
    } else if (coachDefaultFilterState.horario) {
        parts.push(`Horario: ${coachDefaultFilterState.horario}`);
    }
    if (coachDefaultFilterState.turno) parts.push(`Turno: ${coachDefaultFilterState.turno}`);
    if (coachDefaultFilterState.grupo) parts.push(`Grupo: ${coachDefaultFilterState.grupo}`);

    banner.hidden = false;
    if (matchesDefaults) {
        textEl.textContent = `Filtro automático activo — ${parts.join(' · ')}`;
        if (btnMyFilter) btnMyFilter.hidden = true;
        if (btnShowAll) btnShowAll.hidden = false;
    } else {
        textEl.textContent = `Mostrando vista personalizada (tu asignación: ${parts.join(' · ')})`;
        if (btnMyFilter) btnMyFilter.hidden = false;
        if (btnShowAll) btnShowAll.hidden = qSede === '' && qHorario === '' && qTurno === '' && qGrupo === '';
    }
}

// ── ASISTENCIA & CARGA POR FECHA ──────────────────────────
function normalizeTurnoLabel(rawTurno, horarioFallback) {
    const val = normalizeCoachSearch(rawTurno);
    if (val === 'manana') return 'Mañana';
    if (val === 'tarde') return 'Tarde';
    return inferTurno(horarioFallback);
}

function inferTurno(horario) {
    const value = String(horario || '').trim().toLowerCase();
    if (!value) return '';
    if (value.includes('mañana') || value.includes('manana')) return 'Mañana';
    if (value.includes('tarde')) return 'Tarde';
    const match = value.match(/(\d{1,2})(?::\d{2})?\s*(a\.?\s*m\.?|p\.?\s*m\.?)?/i);
    if (!match) return '';
    let hour = Number(match[1]);
    const meridiem = (match[2] || '').replace(/[.\s]/g, '');
    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
    return hour < 12 ? 'Mañana' : 'Tarde';
}

function mapStudentRow(student) {
    const debe = computeIsDebtor(student);
    return {
        id: student.id,
        full_name: student.full_name,
        first_names: student.first_names || '',
        last_names: student.last_names || '',
        codigo_legacy: student.codigo_legacy || '',
        dni: student.dni || '',
        horario: student.horario || '',
        turno: normalizeTurnoLabel(student.turno, student.horario),
        sede: student.sede || '',
        grupo: student.grupo || '',
        categoria: student.categoria || '',
        present: Boolean(student.present),
        time: student.time || null,
        attendance_source: student.attendance_source || null,
        last_bio: student.last_bio || null,
        debe,
        valid_until: student.valid_until || null
    };
}

async function loadAsistencia(fechaISO = selectedDate, { silent = false } = {}) {
    selectedDate = getLimaTodayISO();
    fechaISO = selectedDate;
    updateDateBarUI();
    const listEl = document.getElementById('asistencia-list');
    if (listEl && (!silent || !rosterLoaded)) listEl.innerHTML = '<div class="loading-msg">Cargando...</div>';

    try {
        let roster = null;
        let usedLegacy = false;

        const resDia = await window.supabaseClient.rpc('entrenador_asistencia_dia', {
            p_token: token,
            p_fecha: fechaISO
        });

        if (!resDia.error && resDia.data && !Array.isArray(resDia.data)) {
            if (resDia.data.coach && typeof resDia.data.coach === 'object') {
                saveCoachProfile(resDia.data.coach);
            }
            roster = Array.isArray(resDia.data.students) ? resDia.data.students : [];
        } else if (!resDia.error && Array.isArray(resDia.data)) {
            roster = resDia.data;
        } else if (isRpcMissingError(resDia.error)) {
            const resHoy = await window.supabaseClient.rpc('entrenador_asistencia_hoy', { p_token: token });
            if (resHoy.error) throw resHoy.error;
            roster = Array.isArray(resHoy.data) ? resHoy.data : [];
            usedLegacy = true;
        } else {
            throw resDia.error;
        }

        if (usedLegacy && !silent && fechaISO !== getLimaTodayISO()) {
            showCoachToast('El servidor aún solo devuelve la asistencia de hoy hasta aplicar la migración SQL.', 'error');
        }

        asistenciaData = (roster || []).map(mapStudentRow);
        rosterLoaded = true;
        populateAttendanceFilters();
        applyCoachDefaultFilters();
        renderAsistencia();
    } catch (e) {
        console.error(e);
        if(e?.code==='42501') { [TOKEN_KEY,NAME_KEY,PROFILE_KEY].forEach(k=>localStorage.removeItem(k)); window.location.replace('./login'); return; }
        if (listEl && (!silent || !rosterLoaded)) {
            listEl.innerHTML = '<div class="loading-msg" style="color:var(--red2)">Error al cargar. ¿Hay conexión?</div>';
        }
    }
}

function populateAttendanceFilters() {
    const configs = [
        ['filtro-ent-sede', 'Todas', 'sede'],
        ['filtro-ent-horario', 'Todos', 'horario'],
        ['filtro-ent-turno', 'Todos', 'turno'],
        ['filtro-ent-grupo', 'Todos', 'grupo']
    ];
    configs.forEach(([id, allLabel, key]) => {
        const select = document.getElementById(id);
        if (!select) return;
        const current = select.value;
        const values = [...new Set(asistenciaData.map(item => item[key]).filter(Boolean))]
            .sort((a, b) => String(a).localeCompare(String(b), 'es'));
        const field = select.closest('.filter-field');
        if (field) field.hidden = values.length === 0;
        select.innerHTML = `<option value="">${allLabel}</option>` + values
            .map(value => `<option value="${escapeCoachHtml(value)}">${escapeCoachHtml(value)}</option>`)
            .join('');
        if (current === COACH_HORARIOS_MULTI_VALUE && coachDefaultFilterState.horariosMulti?.length > 1) {
            select.add(new Option(
                `Mis horarios (${coachDefaultFilterState.horariosMulti.join(' / ')})`,
                COACH_HORARIOS_MULTI_VALUE
            ));
            select.value = COACH_HORARIOS_MULTI_VALUE;
        } else if (values.includes(current)) {
            select.value = current;
        }
    });
}

function onManualFilterChange() {
    userTouchedFilters = true;
    renderAsistencia();
    updateCoachFilterBanner();
}

function onManualFilterInput() {
    renderAsistencia();
}

function resetAsistenciaFilters({ preserveCoachDefaults = false } = {}) {
    filtroAsist = 'todos';
    onlyScheduledDay = true;
    const chipDia = document.getElementById('chip-dia');
    chipDia?.classList.add('is-day-active');
    chipDia?.setAttribute('aria-pressed', 'true');

    ['filtro-ent-sede', 'filtro-ent-horario', 'filtro-ent-turno', 'filtro-ent-grupo', 'filtro-ent-nombre'].forEach(id => {
        const control = document.getElementById(id);
        if (control) control.value = '';
    });

    document.querySelectorAll('.asistencia-chips .chip').forEach(chip => chip.classList.remove('active'));
    document.getElementById('chip-todos')?.classList.add('active');

    if (preserveCoachDefaults) {
        applyCoachDefaultFilters({ force: true });
    } else {
        userTouchedFilters = true;
        renderAsistencia();
        updateCoachFilterBanner();
    }
}

function setFiltroAsist(filtro, btn) {
    filtroAsist = filtro;
    document.querySelectorAll('.asistencia-chips .chip:not(#chip-dia)')
        .forEach(c => c.classList.remove('active'));
    if (btn) btn.classList.add('active');
    document.querySelectorAll('.asistencia-chips .chip').forEach(c => c.setAttribute('aria-pressed', String(c === btn)));
    renderAsistencia();
}

function toggleFiltroDia() {
    onlyScheduledDay = !onlyScheduledDay;
    const chipDia = document.getElementById('chip-dia');
    chipDia?.classList.toggle('is-day-active', onlyScheduledDay);
    chipDia?.setAttribute('aria-pressed', String(onlyScheduledDay));
    renderAsistencia();
}

function matchesBaseFilters(a, filters) {
    if (filters.qSede && (a.sede || '').toLowerCase() !== filters.qSede.toLowerCase()) return false;
    if (filters.qHorario === COACH_HORARIOS_MULTI_VALUE) {
        const multi = coachDefaultFilterState.horariosMulti || [];
        if (multi.length && !multi.some(h => h.toLowerCase() === (a.horario || '').toLowerCase())) return false;
    } else if (filters.qHorario && (a.horario || '').toLowerCase() !== filters.qHorario.toLowerCase()) {
        return false;
    }
    if (filters.qTurno && (a.turno || '').toLowerCase() !== filters.qTurno.toLowerCase()) return false;
    if (filters.qGrupo && (a.grupo || '').toLowerCase() !== filters.qGrupo.toLowerCase()) return false;
    if (filters.onlyScheduledDay && !doesHorarioTrainOnDate(a.horario, selectedDate)) return false;
    if (filters.qNombre && !normalizeCoachSearch(`${a.full_name || ''} ${a.first_names || ''} ${a.last_names || ''} ${a.dni || ''} ${a.codigo_legacy || ''}`).includes(filters.qNombre)) {
        return false;
    }
    return true;
}

function formatBioSummary(bio) {
    if (!bio || typeof bio !== 'object') return '';
    const parts = [];
    if (bio.talla != null) parts.push(`${bio.talla}m`);
    if (bio.peso != null) parts.push(`${bio.peso}kg`);
    if (bio.tiempo_sprint != null) parts.push(`${bio.tiempo_sprint}s`);
    if (!parts.length) return '';
    return bio.fecha ? `${parts.join(' · ')} (${bio.fecha})` : parts.join(' · ');
}

function renderAsistencia() {
    const listEl = document.getElementById('asistencia-list');
    const statsEl = document.getElementById('asistencia-stats');
    if (!listEl || !rosterLoaded) return;

    const filters = {
        qSede: document.getElementById('filtro-ent-sede')?.value || '',
        qHorario: document.getElementById('filtro-ent-horario')?.value || '',
        qTurno: document.getElementById('filtro-ent-turno')?.value || '',
        qGrupo: document.getElementById('filtro-ent-grupo')?.value || '',
        qNombre: normalizeCoachSearch(document.getElementById('filtro-ent-nombre')?.value),
        onlyScheduledDay
    };

    const baseStats = asistenciaData.filter(a => matchesBaseFilters(a, filters));
    const datos = baseStats.filter(a => {
        if (filtroAsist === 'presentes' && !a.present) return false;
        if (filtroAsist === 'ausentes' && a.present) return false;
        if (filtroAsist === 'deudores' && !a.debe) return false;
        return true;
    });

    const total = baseStats.length;
    const presentes = baseStats.filter(a => a.present).length;
    const ausentes = total - presentes;

    if (statsEl) {
        statsEl.innerHTML = `
            <div class="stat-pill"><div class="stat-pill-num">${total}</div><div class="stat-pill-label">En tu lista</div></div>
            <div class="stat-pill"><div class="stat-pill-num green">${presentes}</div><div class="stat-pill-label">Presentes</div></div>
            <div class="stat-pill"><div class="stat-pill-num red">${ausentes}</div><div class="stat-pill-label">Por llegar</div></div>`;
    }

    updateCoachFilterBanner();
    renderCoachFilterButtons();

    if (!datos.length) {
        listEl.innerHTML = '<div class="loading-msg">Sin alumnos para los filtros seleccionados.</div>';
        return;
    }

    const lastFocus = document.activeElement?.dataset?.attId;
    renderCoachFilterButtons();
    listEl.innerHTML = `<div class="asistencia-grid">${datos.map(a => {
        const safeId = escapeCoachHtml(a.id);
        const safeName = escapeCoachHtml(a.full_name);
        const meta = [a.grupo ? `Grupo ${a.grupo}` : '', a.sede, a.turno].filter(Boolean).join(' · ');
        const isMedir = scanMode === 'medir';
        const hora = a.time ? new Date(a.time).toLocaleTimeString('es-PE', {timeZone:'America/Lima',hour:'2-digit',minute:'2-digit'}) : '';
        return `<article class="alumno-card ${a.present ? 'presente' : 'pendiente'}">
            <span class="attendance-mark" aria-hidden="true">${a.present ? '✓' : '○'}</span>
            <div class="alumno-info"><button class="student-history-link" type="button" data-history-id="${safeId}">${safeName}<span>Racha e historial ›</span></button><div class="alumno-meta">${escapeCoachHtml(meta)}</div>${a.debe ? '<span class="payment-note">Pago por revisar</span>' : ''}${a.pending_sync ? '<span class="payment-note">Pendiente de sincronizar</span>' : ''}</div>
            <button type="button" class="${isMedir ? 'bio-action' : 'att-action'} ${a.present ? 'is-present' : ''}" ${isMedir ? 'data-measure-id' : 'data-att-id'}="${safeId}" ${attendanceBusy.has(String(a.id)) ? 'disabled' : ''} aria-label="${isMedir ? 'Medir a ' : a.present ? 'Quitar asistencia de ' : 'Marcar asistencia de '}${safeName}" ${!isMedir ? `aria-pressed="${a.present}"` : ''}>${isMedir ? '↔ Medir' : a.present ? `✓ Presente${hora ? `<small>${hora}</small>` : ''}` : 'Marcar'}</button>
        </article>`;
    }).join('')}</div>`;
    listEl.querySelectorAll('[data-att-id]').forEach(button => button.addEventListener('click', () => {
        const student = asistenciaData.find(s => String(s.id) === button.dataset.attId);
        if (student) student.present ? solicitarQuitarAsistencia(student.id) : marcarAsistenciaManual(student.id);
    }));
    listEl.querySelectorAll('[data-history-id]').forEach(button => button.addEventListener('click', () => abrirHistorialAsistencia(button.dataset.historyId)));
    listEl.querySelectorAll('[data-measure-id]').forEach(button => button.addEventListener('click', () => {
        const student = asistenciaData.find(s => String(s.id) === button.dataset.measureId);
        if (student) abrirBiometria(student.id, student.full_name, student);
    }));
    if (lastFocus) [...listEl.querySelectorAll('[data-att-id]')].find(b => b.dataset.attId === lastFocus)?.focus({preventScroll:true});
}

function renderCoachFilterButtons() {
    const container = document.getElementById('coach-filter-buttons');
    if (!container) return;
    container.innerHTML = ['sede', 'horario', 'turno', 'grupo'].map(key => {
        const select = document.getElementById('filtro-ent-' + key);
        if (!select || select.options.length < 2) return '';
        return `<fieldset><legend>${({sede:'Sede',horario:'Días',turno:'Turno',grupo:'Grupo'})[key]}</legend><div>${[...select.options].map(o => `<button type="button" class="chip ${o.value === select.value ? 'active' : ''}" aria-pressed="${o.value === select.value}" data-filter-key="${key}" data-filter-value="${escapeCoachHtml(o.value)}">${escapeCoachHtml(o.text)}</button>`).join('')}</div></fieldset>`;
    }).join('');
    container.querySelectorAll('[data-filter-key]').forEach(btn => btn.addEventListener('click', () => {
        document.getElementById('filtro-ent-' + btn.dataset.filterKey).value = btn.dataset.filterValue;
        onManualFilterChange();
    }));
    document.getElementById('filter-summary').textContent = ['sede','horario','turno','grupo'].map(k => {
        const select = document.getElementById('filtro-ent-' + k);
        return select?.value ? select.selectedOptions[0]?.textContent : '';
    }).filter(Boolean).join(' · ');
}

let historyRequest = 0;
async function abrirHistorialAsistencia(studentId) {
    const student = asistenciaData.find(s => String(s.id) === String(studentId));
    if (!student) return;
    const dialog = document.getElementById('attendance-history');
    const content = document.getElementById('attendance-history-content');
    document.getElementById('history-student-name').textContent = student.full_name;
    content.innerHTML = '<p class="loading-msg">Cargando asistencias…</p>';
    if (!dialog.open) dialog.showModal();
    const request = ++historyRequest;
    try {
        const {data,error} = await window.supabaseClient.rpc('entrenador_historial_asistencia', {p_token:token,p_student_id:student.id});
        if (error) throw error;
        if (request !== historyRequest || !dialog.open) return;
        const sessions = data.sessions || [];
        content.innerHTML = `<div class="streak-summary"><strong>${data.streak ?? '—'}</strong><span>asistencias seguidas</span></div><p class="history-explainer">Racha según su horario actual, desde su primera asistencia registrada (últimos 12 meses). Hoy no interrumpe la racha mientras la sesión está pendiente.</p><h3>Últimas sesiones</h3><ol class="session-history">${sessions.map(s => `<li><time>${escapeCoachHtml(formatDateBanner(s.date))}</time><span class="${s.present ? 'history-present' : ''}">${s.present ? '✓ Presente' : s.date === getLimaTodayISO() ? 'Por llegar' : 'Sin registro'}</span></li>`).join('') || '<li>Aún no hay asistencias registradas.</li>'}</ol><p class="history-explainer">El historial es de consulta. Solo puedes corregir la asistencia de hoy.</p>`;
    } catch {
        if (request === historyRequest) content.innerHTML = '<p class="loading-msg">No se pudo cargar el historial. Revisa tu conexión y vuelve a abrirlo.</p>';
    }
}

function markLocalStudentAttendance(studentId, present, time = null, source = null) {
    const item = asistenciaData.find(s => String(s.id) === String(studentId));
    if (!item) return;
    item.present = present;
    item.time = present ? (time || new Date().toISOString()) : null;
    item.attendance_source = present ? (source || 'manual') : null;
    if (document.getElementById('tab-asistencia')?.classList.contains('active')) {
        renderAsistencia();
    }
}

function canEditAttendanceToday() {
    if (selectedDate === getLimaTodayISO()) return true;
    showCoachToast('Cambió el día. Actualiza la lista para continuar.', 'error');
    return false;
}

async function marcarAsistenciaManual(studentId) {
    const student = asistenciaData.find(s => String(s.id) === String(studentId));
    const key = String(studentId);
    if (!student || student.present || attendanceBusy.has(key) || !canEditAttendanceToday()) return;
    // Manual attendance needs a server confirmation so the admin alert is never lost.
    if (!navigator.onLine) { showCoachToast('Conéctate para confirmar la asistencia manual y el aviso de pago.', 'error'); return; }
    attendanceBusy.add(key);
    renderAsistencia();
    try {
        const res = await callMarcarAsistenciaRpc(student.id, null, selectedDate, 'manual');
        student.pending_sync = false;
        markLocalStudentAttendance(student.id, true, res.time, 'manual');
        showCoachToast(res.admin_notified ? '✓ Presente · aviso de pago enviado al administrador.' : '✓ Asistencia guardada.', 'success');
    } catch (e) { showCoachToast('No se pudo marcar: ' + (e.message || 'Revisa la conexión.'), 'error'); }
    finally { attendanceBusy.delete(key); renderAsistencia(); }
}

let undoStudentId = null;
function solicitarQuitarAsistencia(studentId) {
    const student = asistenciaData.find(s => String(s.id) === String(studentId));
    if (!student || !canEditAttendanceToday()) return;
    undoStudentId = student.id;
    document.getElementById('undo-student-name').textContent = student.full_name;
    document.getElementById('attendance-undo').showModal();
}
function confirmarQuitarAsistencia() {
    document.getElementById('attendance-undo').close();
    const id = undoStudentId;
    undoStudentId = null;
    if (id) quitarAsistenciaManual(id);
}
async function quitarAsistenciaManual(studentId) {
    const student = asistenciaData.find(s => String(s.id) === String(studentId));
    const key = String(studentId);
    if (!student || attendanceBusy.has(key) || !canEditAttendanceToday()) return;
    attendanceBusy.add(key);
    renderAsistencia();
    try {
        const {error} = await window.supabaseClient.rpc('entrenador_quitar_asistencia', {p_token:token,p_student_id:student.id,p_fecha:selectedDate});
        if (error) throw error;
        markLocalStudentAttendance(student.id, false);
        showCoachToast('Asistencia de hoy retirada.');
    } catch (e) { showCoachToast('No se pudo quitar: ' + (e.message || 'Revisa la conexión.'), 'error'); }
    finally { attendanceBusy.delete(key); renderAsistencia(); }
}

// ── MODAL DE BIOMETRÍA ────────────────────────────────────
function abrirBiometria(id, nombre, studentObj = null, context = null) {
    const modal = document.getElementById('modal-biometria');
    if (!modal) return;

    const student = studentObj || asistenciaData.find(s => String(s.id) === String(id)) || null;
    lastBioContext = context ? { ...context, student: student || { id, full_name: nombre } } : null;

    document.getElementById('bio-student-id').value = id;
    document.getElementById('bio-student-name').textContent = nombre || 'ALUMNO';

    const metaParts = student
        ? [student.sede, student.horario, student.grupo ? `Grupo ${student.grupo}` : ''].filter(Boolean)
        : [];
    const metaEl = document.getElementById('bio-student-meta');
    if (metaEl) {
        metaEl.textContent = metaParts.length
            ? `Pruebas físicas · ${metaParts.join(' · ')}`
            : 'Registrar Pruebas Físicas';
    }

    const lastEl = document.getElementById('bio-last-record');
    const summary = formatBioSummary(student?.last_bio);
    if (lastEl) {
        if (summary) {
            lastEl.textContent = `Último registro: ${summary}`;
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
    pauseQrReader();
    if (!modal.open) modal.showModal();
    modal.classList.add('show');
    setTimeout(() => document.getElementById('bio-talla')?.focus(), 60);
}

function cerrarBiometria() {
    const modal = document.getElementById('modal-biometria');
    modal?.classList.remove('show');
    if (modal?.open) modal.close();
    modalBioOpen = false;
    lastBioContext = null;
    processing = false;
    resumeQrReader();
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
        saveBtn.textContent = 'GUARDANDO...';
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

        if (document.getElementById('tab-asistencia')?.classList.contains('active')) {
            renderAsistencia();
        }

        cerrarBiometria();
        playSuccess();
        showCoachToast(`Control físico guardado: ${nombre}`, 'success');
    } catch (e) {
        console.error(e);
        showCoachToast('No se pudo guardar: ' + (e.message || 'problema de conexión.'), 'error');
    } finally {
        if (saveBtn) {
            saveBtn.disabled = false;
            saveBtn.textContent = 'GUARDAR MEDICIÓN';
        }
    }
}

let coachToastTimer = null;
function showCoachToast(message, type = '') {
    const toast = document.getElementById('coach-toast');
    if (!toast) return;
    clearTimeout(coachToastTimer);
    toast.textContent = message;
    toast.className = `coach-toast show ${type}`.trim();
    coachToastTimer = setTimeout(() => { toast.className = 'coach-toast'; }, 3400);
}
