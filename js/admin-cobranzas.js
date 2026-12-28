// Pagos y Cobranzas unificado: Faltan pagar (ciclo 1-15), Ya pagaron, Deudas y saldos, y WhatsApp inteligente.
const cobranzasById = new Map();
const cobranzasSelectedIds = new Set();
const cobranzasAllStudentsById = new Map();
const cobranzasDebtsById = new Map();
const cobranzasOpenDebtsByStudent = new Map();

const COBRANZAS_ALERTS_ENABLED_KEY = 'jr_admin_cobranzas_alerts_enabled';
const COBRANZAS_ALERTS_STATE_KEY = 'jr_admin_cobranzas_alerts_state_v2';
const COBRANZAS_ALERTS_MORNING_HOUR = 6;
const COBRANZAS_ALERTS_EVENING_HOUR = 18;

let adminServiceWorkerRegistration = null;
let cobranzasRows = []; // Faltan pagar (mes actual)
let cobranzasPaidRows = []; // Ya pagaron (mes actual)
let cobranzasDebtsRows = []; // Deudas y saldos (student_debts)
let cobranzasActiveTab = 'pendientes'; // 'pendientes' | 'pagados' | 'deudas'
let cobranzasDebtsTableMissing = false;
let cobranzasReferenceNow = new Date();
let cobranzasPendingCount = null;

window.getCobranzasCache = () => cobranzasRows;
window.getCobranzasDebtsByStudent = () => cobranzasOpenDebtsByStudent;

function escapeCobranzasHtml(value) {
    return String(value ?? '').replace(/[&<>'"]/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    }[char]));
}

function getLimaDateParts(now = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Lima',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(now);
    const get = (type) => Number(parts.find(p => p.type === type)?.value || 0);
    return {
        year: get('year') || now.getFullYear(),
        month: get('month') || (now.getMonth() + 1),
        day: get('day') || now.getDate()
    };
}

function getCobranzasLimit() {
    const { year, month } = getLimaDateParts(new Date());
    const monthEnd = new Date(year, month, 0);
    return `${monthEnd.getFullYear()}-${String(monthEnd.getMonth() + 1).padStart(2, '0')}-${String(monthEnd.getDate()).padStart(2, '0')}`;
}

function getCurrentMonthStartLimaIso(now = new Date()) {
    const { year, month } = getLimaDateParts(now);
    return `${year}-${String(month).padStart(2, '0')}-01T00:00:00-05:00`;
}

// ── Regla de pago (mes calendario · ciclo del 1 al 15) ────────────────────
function jrsUltimoDiaMes(now = new Date()) {
    const { year, month } = getLimaDateParts(now);
    return new Date(year, month, 0);
}

function jrsPagadoEsteMes(valid_until, now = new Date()) {
    if (!valid_until) return false;
    const vu = new Date(`${String(valid_until).slice(0, 10)}T00:00:00`);
    if (Number.isNaN(vu.getTime())) return false;
    return vu >= jrsUltimoDiaMes(now);
}
window.jrsPagadoEsteMes = jrsPagadoEsteMes;

function jrsCorteMes(now = new Date()) {
    const { year, month } = getLimaDateParts(now);
    return new Date(year, month - 1, 15);
}

function getLocalDateKey(now = new Date()) {
    const { year, month, day } = getLimaDateParts(now);
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getDebtRemainingAmount(debt) {
    if (!debt) return 0;
    if (debt.remaining_amount !== undefined && debt.remaining_amount !== null) {
        const val = Number(debt.remaining_amount);
        return Number.isFinite(val) ? Math.max(0, val) : 0;
    }
    const total = Number(debt.total_amount ?? 0);
    const paid = Number(debt.paid_amount ?? 0);
    return Math.max(0, (Number.isFinite(total) ? total : 0) - (Number.isFinite(paid) ? paid : 0));
}

function isMissingRelationError(error, tableName) {
    const code = String(error?.code || '');
    const msg = String(error?.message || '').toLowerCase();
    return code === '42P01'
        || code === 'PGRST205'
        || msg.includes(`relation "public.${tableName}" does not exist`)
        || msg.includes(`could not find the table 'public.${tableName}'`)
        || (msg.includes(tableName) && msg.includes('does not exist'));
}

function getCurrentCobranzaNotification(student, now = new Date()) {
    const notifications = student?.historial_notificaciones || [];
    if (!notifications.length) return null;

    const { year, month } = getLimaDateParts(now);
    const monthStart = new Date(`${year}-${String(month).padStart(2, '0')}-01T00:00:00-05:00`);

    return notifications.reduce((latest, notification) => {
        if (!notification?.fecha_envio) return latest;
        const sentAt = new Date(notification.fecha_envio);
        if (Number.isNaN(sentAt.getTime()) || sentAt < monthStart) return latest;
        if (!latest || sentAt > new Date(latest)) return notification.fecha_envio;
        return latest;
    }, null);
}

function getStudentCobranzaNotification(student) {
    return Object.prototype.hasOwnProperty.call(student || {}, '_last_notified_at')
        ? student._last_notified_at
        : getCurrentCobranzaNotification(student, cobranzasReferenceNow);
}

function updateCobranzasAlertsUi() {
    const container = document.getElementById('cobranzas-alerts');
    const status = document.getElementById('cobranzas-alerts-status');
    const state = document.getElementById('cobranzas-alerts-state');
    const button = document.getElementById('cobranzas-alerts-button');
    if (!container || !status || !button) return;

    container.classList.remove('is-enabled', 'is-denied');
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
        status.textContent = 'Este navegador no admite notificaciones de la aplicación.';
        if (state) state.textContent = 'No disponibles';
        button.textContent = 'No disponible';
        button.disabled = true;
        return;
    }

    const enabled = Notification.permission === 'granted'
        && localStorage.getItem(COBRANZAS_ALERTS_ENABLED_KEY) === 'true';
    if (enabled) {
        container.classList.add('is-enabled');
        status.textContent = 'Verás los nombres pendientes durante el día y, desde las 6 p. m., un recordatorio con lo que aún falte.';
        if (state) state.textContent = 'Activas';
        button.textContent = 'Desactivar';
        button.disabled = false;
        return;
    }

    if (Notification.permission === 'denied') {
        container.classList.add('is-denied');
        status.textContent = 'El navegador bloqueó las notificaciones. Habilítalas desde los permisos del sitio.';
        if (state) state.textContent = 'Bloqueadas';
        button.textContent = 'Bloqueadas';
        button.disabled = true;
        return;
    }

    status.textContent = Notification.permission === 'granted'
        ? 'Las alertas están pausadas en este dispositivo.'
        : 'Actívalas para recibir recordatorios visibles con los alumnos pendientes de aviso.';
    if (state) state.textContent = 'Desactivadas';
    button.textContent = 'Activar alertas';
    button.disabled = false;
}

async function registerAdminPwa() {
    if (!('serviceWorker' in navigator)) {
        updateCobranzasAlertsUi();
        return null;
    }
    try {
        adminServiceWorkerRegistration = await navigator.serviceWorker.register('./sw.js', { scope: './' });
        updateCobranzasAlertsUi();
        return adminServiceWorkerRegistration;
    } catch (error) {
        console.warn('No se pudo registrar la PWA de administración:', error);
        updateCobranzasAlertsUi();
        return null;
    }
}

async function toggleCobranzasAlerts() {
    if (!('Notification' in window) || !('serviceWorker' in navigator)) return;

    const enabled = Notification.permission === 'granted'
        && localStorage.getItem(COBRANZAS_ALERTS_ENABLED_KEY) === 'true';
    if (enabled) {
        localStorage.setItem(COBRANZAS_ALERTS_ENABLED_KEY, 'false');
        updateCobranzasAlertsUi();
        showToast('Alertas de cobranzas desactivadas.');
        return;
    }

    const permission = Notification.permission === 'granted'
        ? 'granted'
        : await Notification.requestPermission();
    if (permission === 'granted') {
        localStorage.setItem(COBRANZAS_ALERTS_ENABLED_KEY, 'true');
        await registerAdminPwa();
        showToast('Alertas de cobranzas activadas.');
        await refreshCobranzasNavState();
    }
    updateCobranzasAlertsUi();
}

async function maybeNotifyCobranzas(rows = []) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if (localStorage.getItem(COBRANZAS_ALERTS_ENABLED_KEY) !== 'true') return;

    const now = new Date();
    const hour = now.getHours();
    if (hour < COBRANZAS_ALERTS_MORNING_HOUR) return;

    const period = hour >= COBRANZAS_ALERTS_EVENING_HOUR ? 'evening' : 'morning';
    const date = getLocalDateKey(now);
    let state = { date, sent: {} };
    try {
        const saved = JSON.parse(localStorage.getItem(COBRANZAS_ALERTS_STATE_KEY) || 'null');
        if (saved?.date === date && saved.sent) state = saved;
    } catch {
        localStorage.removeItem(COBRANZAS_ALERTS_STATE_KEY);
    }
    if (state.sent[period]) return;

    const pending = rows
        .filter(student => !getStudentCobranzaNotification(student))
        .sort((a, b) => getCobranzaDayDifference(a.valid_until, now) - getCobranzaDayDifference(b.valid_until, now));
    if (!pending.length) return;

    const registration = adminServiceWorkerRegistration || await registerAdminPwa();
    if (!registration) return;

    const count = pending.length;
    const names = pending.slice(0, 2).map(student => {
        const parts = String(student.full_name || 'Alumno').trim().split(/\s+/);
        return parts.slice(0, 2).join(' ');
    });
    const nameSummary = count > 2
        ? `${names.join(', ')} y ${count - 2} más`
        : names.join(' y ');
    const title = period === 'evening'
        ? `⏰ Tienes ${count} ${count === 1 ? 'alumno' : 'alumnos'} por notificar`
        : `💳 ${count} ${count === 1 ? 'pago pendiente' : 'pagos pendientes'} de aviso`;
    const body = period === 'evening'
        ? `Antes de cerrar, aún falta notificar ${count === 1 ? 'el pago' : 'los pagos'} de ${nameSummary}.`
        : `Notifica ${count === 1 ? 'el pago' : 'los pagos'} de ${nameSummary}. Toca para abrir Cobranzas.`;

    await registration.showNotification(title, {
        body,
        icon: './icons/red-white/pwa-admin-192.png',
        badge: './icons/red-white/favicon-32.png',
        tag: `jr-admin-cobranzas-${period}`,
        renotify: true,
        requireInteraction: true,
        vibrate: [220, 100, 220, 100, 320],
        actions: [{ action: 'open-cobranzas', title: 'Ver cobranzas' }],
        data: { url: './?section=cobranzas', period }
    });
    state.sent[period] = { at: now.toISOString(), count };
    localStorage.setItem(COBRANZAS_ALERTS_STATE_KEY, JSON.stringify(state));
}

function setCobranzasNavState(pendingCount = cobranzasPendingCount) {
    cobranzasPendingCount = pendingCount;
    window.syncAdminNavBadges?.({ cobranzas: pendingCount });
    const button = document.getElementById('bnav-cobranzas');
    if (!button) return;
    button.classList.remove('has-pending', 'is-clear');
    if (cobranzasPendingCount === null) return;

    const hasPending = cobranzasPendingCount > 0;
    button.classList.add(hasPending ? 'has-pending' : 'is-clear');
    button.setAttribute(
        'aria-label',
        hasPending ? `Cobros, ${cobranzasPendingCount} pendientes` : 'Cobros, todo al día'
    );
}

async function refreshCobranzasNavState() {
    if (!window.supabaseClient) return;
    const { data, error } = await window.supabaseClient
        .from('students')
        .select('id, full_name, valid_until, historial_notificaciones(fecha_envio)')
        .eq('is_active', true)
        .or(`valid_until.lte.${getCobranzasLimit()},valid_until.is.null`);

    const rows = (data || []).filter(student => !jrsPagadoEsteMes(student.valid_until));
    setCobranzasNavState(error ? null : rows.length);
    if (!error) maybeNotifyCobranzas(rows).catch(console.warn);
}

function setCobranzasMetrics(rows = []) {
    const total = rows.length;
    const notified = rows.filter(s => Boolean(s._last_notified_at)).length;
    const pendingNotice = total - notified;
    const expired = rows.filter(s => (s._due?.days ?? 0) < 0).length;

    const setTxt = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = String(val);
    };
    setTxt('cobranzas-total', total);
    setTxt('cobranzas-sin-avisar', pendingNotice);
    setTxt('cobranzas-avisados', notified);
    setTxt('cobranzas-vencidos', expired);
    setTxt('cobranzas-proximos', Math.max(0, total - expired));
}

function updateCobranzasTabCounts() {
    const openDebtsCount = cobranzasDebtsRows.filter(d => d.status === 'pendiente' || d.status === 'parcial').length;
    const setTxt = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = String(val);
    };
    setTxt('cobranzas-tab-count-pendientes', cobranzasRows.length);
    setTxt('cobranzas-tab-count-pagados', cobranzasPaidRows.length);
    setTxt('cobranzas-tab-count-deudas', openDebtsCount);
}

function updateCobranzasCycleBanner(rows = [], now = new Date()) {
    const banner = document.getElementById('cobranzas-cycle-banner');
    const badge = document.getElementById('cobranzas-cycle-badge');
    const text = document.getElementById('cobranzas-cycle-text');
    const amountEl = document.getElementById('cobranzas-cycle-amount');
    if (!banner || !badge || !text || !amountEl) return;

    const { day } = getLimaDateParts(now);
    const monthLabel = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', month: 'long' }).format(now);
    const totalPorCobrar = rows.reduce((acc, s) => {
        const fee = Number(s.tarifa_mensual ?? 80);
        return acc + (Number.isFinite(fee) && fee > 0 ? fee : 0);
    }, 0);

    banner.classList.remove('is-early', 'is-warning', 'is-mora');
    if (day <= 5) {
        banner.classList.add('is-early');
        badge.textContent = `Día ${day} de ${monthLabel} · Ventana abierta (1 al 15)`;
        text.textContent = `Inicio de mes: envía recordatorios preventivos antes del 15 para cobrar sin retrasos.`;
    } else if (day <= 12) {
        banner.classList.add('is-early');
        badge.textContent = `Día ${day} de ${monthLabel} · En plazo hasta el 15`;
        text.textContent = `Faltan ${15 - day} días para el corte del 15 de ${monthLabel}.`;
    } else if (day <= 15) {
        banner.classList.add('is-warning');
        badge.textContent = day === 15
            ? `Hoy 15 de ${monthLabel} · Último día de plazo`
            : `Día ${day} de ${monthLabel} · Faltan ${15 - day} día(s) para el corte`;
        text.textContent = `Últimos días de la ventana del 1 al 15: prioriza avisar a los que aún faltan.`;
    } else {
        banner.classList.add('is-mora');
        badge.textContent = `Día ${day} de ${monthLabel} · Corte del 15 vencido`;
        text.textContent = `Pasó el 15 de ${monthLabel}: los pendientes figuran en mora (${day - 15} día(s) de atraso).`;
    }

    amountEl.textContent = `S/ ${totalPorCobrar.toFixed(2)}`;
}

function formatCobranzasDate(value, options = {}) {
    if (!value) return 'Sin fecha';
    return new Date(`${String(value).slice(0, 10)}T12:00:00`).toLocaleDateString('es-PE', options);
}

function formatCobranzasDateTime(value) {
    if (!value) return 'Sin fecha';
    const dt = new Date(value);
    if (Number.isNaN(dt.getTime())) return String(value);
    return dt.toLocaleString('es-PE', {
        timeZone: 'America/Lima',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

function formatCobranzasShortTime(value) {
    if (!value) return '';
    const dt = new Date(value);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleString('es-PE', {
        timeZone: 'America/Lima',
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit'
    });
}

function getCobranzaDayDifference(value, now = new Date()) {
    if (!value) return Number.POSITIVE_INFINITY;
    const { year, month, day } = getLimaDateParts(now);
    const today = new Date(year, month - 1, day);
    const due = new Date(`${String(value).slice(0, 10)}T00:00:00`);
    return Math.round((due - today) / 864e5);
}

function getCobranzaDueMeta(value, now = new Date()) {
    const corte = jrsCorteMes(now);
    const { year, month, day } = getLimaDateParts(now);
    const hoy = new Date(year, month - 1, day);
    const dayOfMonth = hoy.getDate();
    const days = Math.round((corte - hoy) / 864e5);

    const monthName = new Intl.DateTimeFormat('es-PE', { month: 'long' }).format(corte);
    const corteStr = `${corte.getFullYear()}-${String(corte.getMonth() + 1).padStart(2, '0')}-${String(corte.getDate()).padStart(2, '0')}`;
    const shortDate = formatCobranzasDate(corteStr, { day: 'numeric', month: 'short' });
    const fullDate = formatCobranzasDate(corteStr, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

    if (days < 0) {
        return { days, state: 'expired', headline: `Corte vencido (${shortDate})`, phrase: `venció el 15 de ${monthName} y está en mora`, fullDate };
    }
    if (days === 0) {
        return { days, state: 'today', headline: 'Vence hoy (15)', phrase: `vence hoy 15 de ${monthName}`, fullDate };
    }
    if (days === 1) {
        return { days, state: 'tomorrow', headline: 'Vence mañana (15)', phrase: `vence mañana 15 de ${monthName}`, fullDate };
    }
    if (dayOfMonth <= 5) {
        return { days, state: 'upcoming', headline: `En plazo (1 al 15 · ${shortDate})`, phrase: `corresponde a ${monthName} (puede abonarse del 1 al 15)`, fullDate };
    }
    return { days, state: 'upcoming', headline: `Vence el ${shortDate}`, phrase: `vence este 15 de ${monthName}`, fullDate };
}

function formatNotificationAge(value, now = new Date()) {
    if (!value) return '';
    const elapsedMinutes = Math.max(0, Math.floor((now - new Date(value)) / 60000));
    if (elapsedMinutes < 1) return 'hace un momento';
    if (elapsedMinutes < 60) return `hace ${elapsedMinutes} min`;
    const hours = Math.floor(elapsedMinutes / 60);
    if (hours < 24) return `hace ${hours} h`;
    const days = Math.floor(hours / 24);
    if (days === 1) return 'ayer';
    if (days < 7) return `hace ${days} días`;
    return `el ${new Date(value).toLocaleDateString('es-PE', { day: 'numeric', month: 'short' })}`;
}

function normalizePeruPhone(value) {
    const digits = String(value ?? '').replace(/\D/g, '');
    if (digits.length === 11 && digits.startsWith('51')) return digits;
    if (digits.length === 9) return `51${digits}`;
    return '';
}

function normalizeCobranzasSearch(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function prepareCobranzaStudent(student) {
    student._last_notified_at = getCurrentCobranzaNotification(student, cobranzasReferenceNow);
    student._due = getCobranzaDueMeta(student.valid_until, cobranzasReferenceNow);
    return student;
}

// ── WhatsApp inteligente (recordar mes vs avisar saldo vs confirmar al día) ──
function getSmartWhatsAppPlan(student, openDebts = null, options = {}) {
    const now = options.now || new Date();
    const debts = Array.isArray(openDebts)
        ? openDebts
        : (cobranzasOpenDebtsByStudent.get(String(student?.id)) || []);
    const activeDebts = debts.filter(d => getDebtRemainingAmount(d) > 0 && d.status !== 'pagado' && d.status !== 'anulado');
    const totalDebt = activeDebts.reduce((sum, d) => sum + getDebtRemainingAmount(d), 0);

    const paidThisMonth = Boolean(options.hasCurrentMonthPayment) || jrsPagadoEsteMes(student?.valid_until, now);
    const parentName = student?.parent_name || 'apoderado';
    const studentName = student?.full_name || 'el alumno';
    const monthName = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', month: 'long' }).format(now);
    const validUntilLabel = student?.valid_until
        ? formatCobranzasDate(student.valid_until, { day: 'numeric', month: 'long', year: 'numeric' })
        : '';
    const credits = Number(student?.batido_credits ?? 0);

    // Caso 1: NO pagó el mes actual
    if (!paidThisMonth && !options.forceDebtOnly) {
        const due = student?._due || getCobranzaDueMeta(student?.valid_until, now);
        return {
            mode: 'remind_month',
            paidThisMonth: false,
            totalDebt,
            buttonLabel: options.fromCaja ? 'Recordar pago' : 'Avisar',
            logHistory: true,
            message: buildCobranzaWhatsAppMessage(student, due)
        };
    }

    // Caso 2: YA pagó el mes actual (o se pide aviso específico de saldo) Y tiene deudas abiertas
    if (totalDebt > 0) {
        const conceptLines = activeDebts.slice(0, 4).map(d => {
            const rem = getDebtRemainingAmount(d);
            return `• ${d.concept || 'Saldo pendiente'}: *S/ ${rem.toFixed(2)}*`;
        });
        if (activeDebts.length > 4) {
            conceptLines.push(`• Otros saldos: *${activeDebts.length - 4} más*`);
        }

        const headerLine = paidThisMonth
            ? `Hola ${parentName}. Te confirmamos que la mensualidad de *${monthName}* de *${studentName}* ya figura *AL DÍA*${validUntilLabel ? ` (vigente hasta el ${validUntilLabel})` : ''}.`
            : `Hola ${parentName}. Te saludamos de *JR Stars* respecto a *${studentName}*.`;

        const msg = [
            headerLine,
            '',
            `Te escribimos únicamente para recordarte el *saldo pendiente* registrado:`,
            ...conceptLines,
            `• *Total saldo pendiente: S/ ${totalDebt.toFixed(2)}*`,
            '',
            `Puedes abonarlo por Yape, Plin o efectivo en cancha. ¡Gracias por tu apoyo!`
        ].join('\n');

        return {
            mode: 'remind_debt',
            paidThisMonth,
            totalDebt,
            buttonLabel: `Avisar saldo (S/ ${totalDebt.toFixed(2)})`,
            logHistory: false,
            message: msg
        };
    }

    // Caso 3: YA pagó el mes actual y NO tiene deudas
    const lines = [
        `Hola ${parentName}. Te confirmamos que la mensualidad de *${monthName}* de *${studentName}* ya figura *PAGADA*${validUntilLabel ? ` (vigente hasta el *${validUntilLabel}*)` : ''}.`
    ];
    if (credits > 0) {
        lines.push(`• Créditos de batidos disponibles: *${credits}*`);
    }
    lines.push('', '¡Nos vemos en los entrenamientos!');

    return {
        mode: 'confirm_paid',
        paidThisMonth: true,
        totalDebt: 0,
        buttonLabel: 'Confirmar al día',
        logHistory: false,
        message: lines.join('\n')
    };
}
window.getSmartWhatsAppPlan = getSmartWhatsAppPlan;

async function fetchStudentOpenDebts(studentId) {
    if (!window.supabaseClient || !studentId) return { debts: [], missingTable: false };
    try {
        const { data, error } = await window.supabaseClient
            .from('student_debts')
            .select('*')
            .eq('student_id', studentId)
            .in('status', ['pendiente', 'parcial'])
            .order('created_at', { ascending: false });
        if (error) {
            if (isMissingRelationError(error, 'student_debts')) {
                cobranzasDebtsTableMissing = true;
                return { debts: [], missingTable: true };
            }
            throw error;
        }
        const debts = (data || []).filter(d => getDebtRemainingAmount(d) > 0);
        cobranzasOpenDebtsByStudent.set(String(studentId), debts);
        return { debts, missingTable: false };
    } catch (error) {
        console.warn('No se pudieron consultar student_debts:', error);
        return { debts: cobranzasOpenDebtsByStudent.get(String(studentId)) || [], missingTable: cobranzasDebtsTableMissing };
    }
}
window.fetchStudentOpenDebts = fetchStudentOpenDebts;

async function sendSmartStudentWhatsApp(student, openDebts = null, options = {}) {
    const phone = normalizePeruPhone(student?.parent_phone);
    if (!student || !phone) {
        showToast('Registra un teléfono válido para el apoderado', 'error');
        return null;
    }

    let debts = openDebts;
    if (!Array.isArray(debts)) {
        const res = await fetchStudentOpenDebts(student.id);
        debts = res.debts;
    }

    const plan = getSmartWhatsAppPlan(student, debts, options);
    const whatsappUrl = `https://api.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(plan.message)}`;
    window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
    showToast('Abriendo WhatsApp…');

    if (plan.logHistory && window.supabaseClient) {
        const { error } = await window.supabaseClient
            .from('historial_notificaciones')
            .insert({
                alumno_id: student.id,
                tipo_aviso: 'WhatsApp',
                mensaje: plan.message
            });
        if (error) {
            console.warn('No se pudo guardar historial_notificaciones:', error);
        } else if (student) {
            student._last_notified_at = new Date().toISOString();
        }
    }

    return plan;
}
window.sendSmartStudentWhatsApp = sendSmartStudentWhatsApp;

function injectCobranzasExtraStyles() {
    // Estilos unificados en css/admin.css (.jr-table)
}

// ── Tabs de Pagos y Cobranzas ─────────────────────────────────────────────
function updateCobranzasTabUi() {
    const tabsWrap = document.getElementById('cobranzas-tabs');
    if (tabsWrap) {
        tabsWrap.querySelectorAll('[data-cobranzas-tab]').forEach(btn => {
            const isActive = btn.dataset.cobranzasTab === cobranzasActiveTab;
            btn.classList.toggle('is-active', isActive);
            btn.setAttribute('aria-selected', String(isActive));
            btn.setAttribute('aria-pressed', String(isActive));
        });
    }

    const isPending = cobranzasActiveTab === 'pendientes';
    const isPaid = cobranzasActiveTab === 'pagados';
    const isDebts = cobranzasActiveTab === 'deudas';

    const cycleBanner = document.getElementById('cobranzas-cycle-banner');
    if (cycleBanner) cycleBanner.hidden = !isPending;

    const metricsGrid = document.querySelector('#page-cobranzas .cobranzas-metrics');
    if (metricsGrid) metricsGrid.hidden = !isPending;

    const noticeBar = document.getElementById('cobranzas-notice-bar');
    if (noticeBar) noticeBar.hidden = !isPending;

    const selectBar = document.getElementById('cobranzas-select-bar');
    if (selectBar) selectBar.hidden = !isPending;

    const bulkOpen = document.getElementById('cobranzas-bulk-open');
    if (bulkOpen) bulkOpen.hidden = !isPending;

    const pagadosBar = document.getElementById('cobranzas-pagados-bar');
    if (pagadosBar) pagadosBar.hidden = !isPaid;

    const deudasBar = document.getElementById('cobranzas-deudas-bar');
    if (deudasBar) deudasBar.hidden = !isDebts;

    // En filtros avanzados ocultamos los chips exclusivos de pendientes cuando estamos en otra pestaña, conservando Sede
    document.querySelectorAll('#cobranzas-filters [data-cobranzas-filter="due"]').forEach(btn => {
        const group = btn.closest('.cobranzas-filter-group') || btn.parentElement;
        if (group) group.hidden = !isPending;
    });
}

function setCobranzasTab(tabName) {
    const allowed = ['pendientes', 'pagados', 'deudas'];
    cobranzasActiveTab = allowed.includes(tabName) ? tabName : 'pendientes';
    updateCobranzasTabUi();
    renderCobranzasActiveTab();
}
window.setCobranzasTab = setCobranzasTab;

function openCobranzasTab(tabName = 'pendientes', opts = {}) {
    const allowed = ['pendientes', 'pagados', 'deudas'];
    cobranzasActiveTab = allowed.includes(tabName) ? tabName : 'pendientes';
    if (typeof opts.sede === 'string') {
        const sedeSelect = document.getElementById('cobranzas-sede');
        if (sedeSelect) {
            if (opts.sede && ![...sedeSelect.options].some(o => o.value === opts.sede)) {
                sedeSelect.add(new Option(opts.sede, opts.sede));
            }
            sedeSelect.value = opts.sede;
        }
    }
    if (typeof opts.search === 'string') {
        const searchInput = document.getElementById('cobranzas-search');
        if (searchInput) searchInput.value = opts.search;
    }
    if (typeof window.goTo === 'function' && !document.getElementById('page-cobranzas')?.classList.contains('active')) {
        window.goTo('cobranzas');
    } else {
        updateCobranzasTabUi();
        loadCobranzas();
    }
}
window.openCobranzasTab = openCobranzasTab;

window.openCobranzasForSede = (sedeName) => {
    openCobranzasTab('pendientes', { sede: sedeName || '' });
};

// ── Carga principal unificada ─────────────────────────────────────────────
async function loadCobranzas() {
    const list = document.getElementById('cobranzas-list');
    const refresh = document.getElementById('cobranzas-refresh');
    if (!list) return;

    updateCobranzasTabUi();
    list.innerHTML = '<div class="cobranzas-state cobranzas-state--loading"><span></span>Cargando pagos y cobranzas...</div>';
    const emptyEl = document.getElementById('cobranzas-empty');
    if (emptyEl) emptyEl.hidden = true;
    refresh?.classList.add('is-loading');
    refresh?.setAttribute('disabled', '');

    try {
        cobranzasReferenceNow = new Date();
        const monthStartIso = getCurrentMonthStartLimaIso(cobranzasReferenceNow);

        const [studentsRes, monthPaymentsRes, debtsRes] = await Promise.all([
            window.supabaseClient
                .from('students')
                .select('id, full_name, first_names, last_names, dni, codigo_legacy, valid_until, is_active, parent_name, parent_phone, parent_phone_secondary, tarifa_mensual, batido_credits, categoria, sede, horario, turno, grupo, notes, historial_notificaciones(fecha_envio)')
                .order('full_name', { ascending: true }),
            window.supabaseClient
                .from('mensualidades')
                .select('id, student_id, monto, metodo_pago, fecha_inicio, fecha_vencimiento, created_at')
                .gte('created_at', monthStartIso)
                .order('created_at', { ascending: false }),
            window.supabaseClient
                .from('student_debts')
                .select('*')
                .order('created_at', { ascending: false })
                .then(r => r, err => ({ data: null, error: err })),
            typeof window.loadAlumnosFotos === 'function' ? window.loadAlumnosFotos() : Promise.resolve(),
        ]);

        if (studentsRes.error) throw studentsRes.error;

        const allStudents = studentsRes.data || [];
        cobranzasAllStudentsById.clear();
        allStudents.forEach(s => cobranzasAllStudentsById.set(String(s.id), s));

        // Procesar deudas
        cobranzasDebtsById.clear();
        cobranzasOpenDebtsByStudent.clear();
        if (debtsRes?.error) {
            cobranzasDebtsTableMissing = isMissingRelationError(debtsRes.error, 'student_debts');
            if (!cobranzasDebtsTableMissing) {
                console.warn('Error consultando student_debts:', debtsRes.error);
            }
            cobranzasDebtsRows = [];
        } else {
            cobranzasDebtsTableMissing = false;
            cobranzasDebtsRows = (debtsRes?.data || []).map(debt => {
                const student = cobranzasAllStudentsById.get(String(debt.student_id)) || null;
                const remaining = getDebtRemainingAmount(debt);
                const enriched = { ...debt, _student: student, _remaining: remaining };
                cobranzasDebtsById.set(String(debt.id), enriched);
                if ((debt.status === 'pendiente' || debt.status === 'parcial') && remaining > 0) {
                    const key = String(debt.student_id);
                    if (!cobranzasOpenDebtsByStudent.has(key)) cobranzasOpenDebtsByStudent.set(key, []);
                    cobranzasOpenDebtsByStudent.get(key).push(enriched);
                }
                return enriched;
            });
        }

        // Mapear pagos del mes en curso por alumno
        const monthPaymentsByStudent = new Map();
        if (!monthPaymentsRes?.error && Array.isArray(monthPaymentsRes.data)) {
            monthPaymentsRes.data.forEach(p => {
                const sid = String(p.student_id);
                if (!monthPaymentsByStudent.has(sid)) {
                    monthPaymentsByStudent.set(sid, { latest: p, totalMonth: 0, count: 0 });
                }
                const entry = monthPaymentsByStudent.get(sid);
                entry.totalMonth += Number(p.monto || 0);
                entry.count += 1;
            });
        }

        // Separar activos entre Faltan pagar y Ya pagaron
        const activeStudents = allStudents.filter(s => s.is_active === true);
        const pendingList = [];
        const paidStudentsMap = new Map();

        activeStudents.forEach(student => {
            const sid = String(student.id);
            const hasPaidByValidity = jrsPagadoEsteMes(student.valid_until, cobranzasReferenceNow);
            const hasPaidThisMonthRow = monthPaymentsByStudent.has(sid);

            if (hasPaidByValidity) {
                paidStudentsMap.set(sid, student);
            } else {
                pendingList.push(prepareCobranzaStudent(student));
                if (hasPaidThisMonthRow && student.tarifa_mensual !== 0) {
                    // Si registró un abono/pago este mes pero valid_until aún no cubre fin de mes, no lo duplicamos en Ya pagaron salvo que tenga valid_until >= fin de mes
                }
            }
        });

        // También incluir alumnos con pago registrado en mensualidades este mes que estén vigentes o recientes
        monthPaymentsByStudent.forEach((entry, sid) => {
            if (!paidStudentsMap.has(sid)) {
                const st = cobranzasAllStudentsById.get(sid);
                if (st && st.is_active === true && jrsPagadoEsteMes(st.valid_until, cobranzasReferenceNow)) {
                    paidStudentsMap.set(sid, st);
                }
            }
        });

        // Buscar último pago histórico para quienes pagaron por adelantado en meses anteriores (ej. verano)
        const paidMissingMonthRowIds = [...paidStudentsMap.keys()].filter(sid => !monthPaymentsByStudent.has(sid));
        const fallbackLatestPaymentByStudent = new Map();
        if (paidMissingMonthRowIds.length > 0) {
            try {
                const { data: prevPays } = await window.supabaseClient
                    .from('mensualidades')
                    .select('id, student_id, monto, metodo_pago, fecha_inicio, fecha_vencimiento, created_at')
                    .in('student_id', paidMissingMonthRowIds)
                    .order('created_at', { ascending: false });
                (prevPays || []).forEach(p => {
                    const sid = String(p.student_id);
                    if (!fallbackLatestPaymentByStudent.has(sid)) {
                        fallbackLatestPaymentByStudent.set(sid, p);
                    }
                });
            } catch {}
        }

        cobranzasRows = pendingList;
        cobranzasPaidRows = [...paidStudentsMap.values()].map(student => {
            const sid = String(student.id);
            const monthInfo = monthPaymentsByStudent.get(sid);
            const latestPayment = monthInfo?.latest || fallbackLatestPaymentByStudent.get(sid) || null;
            return {
                student,
                payment: latestPayment,
                paidThisMonthAmount: monthInfo ? monthInfo.totalMonth : null,
                isFromCurrentMonth: Boolean(monthInfo),
            };
        });

        // Limpia seleccionados que ya pagaron
        const activeIds = new Set(cobranzasRows.map(s => String(s.id)));
        [...cobranzasSelectedIds].forEach(id => {
            if (!activeIds.has(id)) cobranzasSelectedIds.delete(id);
        });

        setCobranzasMetrics(cobranzasRows);
        updateCobranzasCycleBanner(cobranzasRows, cobranzasReferenceNow);
        updateCobranzasTabCounts();
        setCobranzasNavState(cobranzasRows.length);
        maybeNotifyCobranzas(cobranzasRows).catch(console.warn);

        cobranzasById.clear();
        allStudents.forEach(student => cobranzasById.set(String(student.id), student));

        renderCobranzasActiveTab();
    } catch (error) {
        console.error(error);
        cobranzasRows = [];
        cobranzasPaidRows = [];
        cobranzasDebtsRows = [];
        setCobranzasMetrics([]);
        updateCobranzasCycleBanner([], new Date());
        updateCobranzasTabCounts();
        setCobranzasNavState(null);
        list.innerHTML = `
            <div class="cobranzas-state cobranzas-state--error">
                <strong>No pudimos cargar las cobranzas</strong>
                <p>Revisa tu conexión e inténtalo nuevamente.</p>
            </div>`;
    } finally {
        refresh?.classList.remove('is-loading');
        refresh?.removeAttribute('disabled');
    }
}

function getBaseFilteredCobranzas() {
    const query = normalizeCobranzasSearch(document.getElementById('cobranzas-search')?.value);
    const sedeFilter = normalizeCobranzasSearch(document.getElementById('cobranzas-sede')?.value);
    const dueFilter = getActiveCobranzaFilter('due');

    return cobranzasRows.filter(student => {
        const haystack = normalizeCobranzasSearch(`${student.full_name || ''} ${student.first_names || ''} ${student.last_names || ''} ${student.dni || ''} ${student.codigo_legacy || ''} ${student.parent_name || ''} ${student.parent_phone || ''} ${student.parent_phone_secondary || ''}`);
        const matchesQuery = !query || haystack.includes(query);
        const matchesSede = !sedeFilter || normalizeCobranzasSearch(student.sede) === sedeFilter;
        const matchesDue = dueFilter === 'all'
            || (dueFilter === 'expired' && student._due.days < 0)
            || (dueFilter === 'today' && student._due.days === 0)
            || (dueFilter === 'tomorrow' && student._due.days === 1)
            || (dueFilter === 'upcoming' && student._due.days >= 0);
        return matchesQuery && matchesSede && matchesDue;
    });
}

function getFilteredCobranzas() {
    const notificationFilter = getActiveCobranzaFilter('notified');
    return getBaseFilteredCobranzas().filter(student => {
        const wasNotified = Boolean(student._last_notified_at);
        return notificationFilter === 'all'
            || (notificationFilter === 'notified' && wasNotified)
            || (notificationFilter === 'pending' && !wasNotified);
    });
}

function getFilteredPaidRows() {
    const query = normalizeCobranzasSearch(document.getElementById('cobranzas-search')?.value);
    const sedeFilter = normalizeCobranzasSearch(document.getElementById('cobranzas-sede')?.value);
    return cobranzasPaidRows.filter(({ student }) => {
        const haystack = normalizeCobranzasSearch(`${student.full_name || ''} ${student.first_names || ''} ${student.last_names || ''} ${student.dni || ''} ${student.codigo_legacy || ''} ${student.parent_name || ''} ${student.parent_phone || ''}`);
        const matchesQuery = !query || haystack.includes(query);
        const matchesSede = !sedeFilter || normalizeCobranzasSearch(student.sede) === sedeFilter;
        return matchesQuery && matchesSede;
    });
}

function getFilteredDebtsRows() {
    const query = normalizeCobranzasSearch(document.getElementById('cobranzas-search')?.value);
    const sedeFilter = normalizeCobranzasSearch(document.getElementById('cobranzas-sede')?.value);
    return cobranzasDebtsRows.filter(debt => {
        if (debt.status === 'anulado') return false;
        const st = debt._student || {};
        const haystack = normalizeCobranzasSearch(`${st.full_name || ''} ${st.first_names || ''} ${st.last_names || ''} ${st.dni || ''} ${st.parent_name || ''} ${debt.concept || ''} ${debt.notes || ''}`);
        const matchesQuery = !query || haystack.includes(query);
        const matchesSede = !sedeFilter || normalizeCobranzasSearch(st.sede) === sedeFilter;
        return matchesQuery && matchesSede;
    });
}

function getActiveCobranzaFilter(group) {
    return document.querySelector(`[data-cobranzas-filter="${group}"].is-active`)?.dataset.value || 'all';
}

function updateCobranzasSelectionBar() {
    const count = cobranzasSelectedIds.size;
    const sendBtn = document.getElementById('cobranzas-sel-send');
    const clearBtn = document.getElementById('cobranzas-sel-clear');
    if (sendBtn) {
        sendBtn.disabled = count === 0;
        sendBtn.textContent = `Avisar seleccionados (${count})`;
    }
    if (clearBtn) {
        clearBtn.hidden = count === 0;
    }
}

function updateCobranzasFilterSummary(visibleCount, totalCount = cobranzasRows.length, noun = 'pendientes') {
    const query = document.getElementById('cobranzas-search')?.value.trim() || '';
    const sede = document.getElementById('cobranzas-sede')?.value || '';
    const due = cobranzasActiveTab === 'pendientes' ? getActiveCobranzaFilter('due') : 'all';
    const notified = cobranzasActiveTab === 'pendientes' ? getActiveCobranzaFilter('notified') : 'all';
    const activeCount = Number(Boolean(query)) + Number(Boolean(sede)) + Number(due !== 'all') + Number(notified !== 'all');
    const count = document.getElementById('cobranzas-filter-count');
    const results = document.getElementById('cobranzas-filter-results');
    const reset = document.getElementById('cobranzas-filter-reset');
    if (count) {
        count.textContent = activeCount;
        count.hidden = activeCount === 0;
    }
    if (results) results.textContent = `${visibleCount} de ${totalCount} ${noun}`;
    if (reset) reset.hidden = activeCount === 0;
}

function renderCobranzasActiveTab() {
    updateCobranzasTabUi();
    if (cobranzasActiveTab === 'pagados') {
        renderPaidCobranzas();
    } else if (cobranzasActiveTab === 'deudas') {
        renderDebtsCobranzas();
    } else {
        renderFilteredCobranzas();
    }
}

function updateCobranzasNoticeCounts(baseRows = [], visibleCount = 0) {
    const allCount = baseRows.length;
    const notifiedCount = baseRows.filter(s => Boolean(s._last_notified_at)).length;
    const pendingCount = allCount - notifiedCount;

    const setTxt = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = String(val);
    };
    setTxt('cobranzas-pill-all', allCount);
    setTxt('cobranzas-pill-pending', pendingCount);
    setTxt('cobranzas-pill-notified', notifiedCount);

    const statusEl = document.getElementById('cobranzas-table-status');
    if (statusEl) {
        statusEl.textContent = `Mostrando ${visibleCount} de ${allCount} pendientes`;
    }
}

function syncCobranzasMetricActiveState() {
    const due = getActiveCobranzaFilter('due');
    const notified = getActiveCobranzaFilter('notified');
    let activeMetric = '';
    if (due === 'expired' && notified === 'all') activeMetric = 'expired';
    else if (due === 'all' && notified === 'pending') activeMetric = 'pending';
    else if (due === 'all' && notified === 'notified') activeMetric = 'notified';
    else if (due === 'all' && notified === 'all') activeMetric = 'all';

    document.querySelectorAll('#page-cobranzas .cobranza-metric[data-metric-filter]').forEach(card => {
        card.classList.toggle('is-active', card.dataset.metricFilter === activeMetric);
    });
}

function renderFilteredCobranzas() {
    const list = document.getElementById('cobranzas-list');
    if (!list) return;
    const emptyEl = document.getElementById('cobranzas-empty');

    const baseRows = getBaseFilteredCobranzas();
    const notificationFilter = getActiveCobranzaFilter('notified');
    const rows = baseRows.filter(student => {
        const wasNotified = Boolean(student._last_notified_at);
        return notificationFilter === 'all'
            || (notificationFilter === 'notified' && wasNotified)
            || (notificationFilter === 'pending' && !wasNotified);
    });

    updateCobranzasNoticeCounts(baseRows, rows.length);
    syncCobranzasMetricActiveState();
    updateCobranzasFilterSummary(rows.length, cobranzasRows.length, 'pendientes');
    updateCobranzasSelectionBar();

    if (!cobranzasRows.length) {
        if (emptyEl) emptyEl.hidden = true;
        list.innerHTML = `
            <div class="cobranzas-state cobranzas-state--empty">
                <span class="cobranzas-state-icon">✓</span>
                <strong>Todo al día</strong>
                <p>Todos los alumnos activos ya pagaron este mes.</p>
            </div>`;
        return;
    }
    if (emptyEl) emptyEl.hidden = true;
    if (!rows.length) {
        const emptyMsg = notificationFilter === 'notified'
            ? 'Todavía no hay avisos enviados con este filtro.'
            : (notificationFilter === 'pending'
                ? 'Todos los alumnos visibles ya recibieron su aviso este mes.'
                : 'Prueba con otros filtros o limpia la búsqueda.');
        list.innerHTML = `
            <div class="cobranzas-state">
                <strong>No hay coincidencias</strong>
                <p>${emptyMsg}</p>
            </div>`;
        return;
    }

    if (notificationFilter === 'notified') {
        rows.sort((a, b) => {
            const ta = a._last_notified_at ? new Date(a._last_notified_at).getTime() : 0;
            const tb = b._last_notified_at ? new Date(b._last_notified_at).getTime() : 0;
            if (ta !== tb) return tb - ta;
            return String(a.full_name || '').localeCompare(String(b.full_name || ''), 'es');
        });
    } else {
        rows.sort((a, b) => String(a.full_name || '').localeCompare(String(b.full_name || ''), 'es'));
    }

    const selectableRows = rows.filter(s => Boolean(normalizePeruPhone(s.parent_phone)));
    const allSelectableChecked = selectableRows.length > 0 && selectableRows.every(s => cobranzasSelectedIds.has(String(s.id)));

    list.innerHTML = `
      <div class="jr-table-wrap">
        <table class="jr-table jr-table--wide" aria-label="Cobros pendientes">
          <thead>
            <tr>
              <th class="jr-th-check">
                <label class="jr-table-check" title="Seleccionar todos los visibles con teléfono">
                  <input type="checkbox" data-cobranza-select-all ${allSelectableChecked ? 'checked' : ''} ${selectableRows.length ? '' : 'disabled'} aria-label="Seleccionar todos los cobros visibles">
                </label>
              </th>
              <th>Alumno / Sede</th>
              <th>Apoderado</th>
              <th>Estado / Corte</th>
              <th class="is-right">Monto</th>
              <th>Aviso</th>
              <th class="is-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(student => renderCobranzaRow(student, cobranzasReferenceNow)).join('')}
          </tbody>
        </table>
      </div>`;
}

function renderPaidCobranzas() {
    const list = document.getElementById('cobranzas-list');
    if (!list) return;
    const emptyEl = document.getElementById('cobranzas-empty');
    if (emptyEl) emptyEl.hidden = true;

    const rows = getFilteredPaidRows();
    updateCobranzasFilterSummary(rows.length, cobranzasPaidRows.length, 'al día');

    const totalRecaudado = rows.reduce((sum, item) => {
        if (item.isFromCurrentMonth && Number.isFinite(item.paidThisMonthAmount)) {
            return sum + item.paidThisMonthAmount;
        }
        return sum;
    }, 0);

    const totalEl = document.getElementById('cobranzas-pagados-total');
    const countEl = document.getElementById('cobranzas-pagados-count');
    if (totalEl) totalEl.textContent = `S/ ${totalRecaudado.toFixed(2)}`;
    if (countEl) countEl.textContent = `${rows.length} ${rows.length === 1 ? 'alumno al día' : 'alumnos al día'}`;

    if (!cobranzasPaidRows.length) {
        list.innerHTML = `
            <div class="cobranzas-state">
                <strong>Aún no hay alumnos al día este mes</strong>
                <p>Cuando registres mensualidades en Caja o Cobranzas aparecerán aquí con su fecha, monto y método.</p>
            </div>`;
        return;
    }
    if (!rows.length) {
        list.innerHTML = `
            <div class="cobranzas-state">
                <strong>Sin coincidencias en Ya pagaron</strong>
                <p>Prueba limpiando la búsqueda o cambiando la sede.</p>
            </div>`;
        return;
    }

    rows.sort((a, b) => {
        const ta = a.payment?.created_at ? new Date(a.payment.created_at).getTime() : 0;
        const tb = b.payment?.created_at ? new Date(b.payment.created_at).getTime() : 0;
        if (ta !== tb) return tb - ta;
        return String(a.student.full_name || '').localeCompare(String(b.student.full_name || ''), 'es');
    });

    list.innerHTML = `
      <div class="jr-table-wrap">
        <table class="jr-table jr-table--wide" aria-label="Alumnos al día">
          <thead>
            <tr>
              <th>Alumno / Sede</th>
              <th>Apoderado</th>
              <th>Estado / Vigencia</th>
              <th>Monto / Método</th>
              <th>Fecha de pago</th>
              <th class="is-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(item => renderPaidCobranzaRow(item)).join('')}
          </tbody>
        </table>
      </div>`;
}

function renderPaidCobranzaRow({ student, payment, paidThisMonthAmount, isFromCurrentMonth }) {
    const id = escapeCobranzasHtml(student.id);
    const fullName = escapeCobranzasHtml(student.full_name || 'Alumno sin nombre');
    const parentName = escapeCobranzasHtml(student.parent_name || 'Apoderado no registrado');
    const phone = normalizePeruPhone(student.parent_phone);
    const phoneDisplay = phone ? `+${phone}` : 'Sin teléfono registrado';
    const displaySede = window.adminSedes?.getAlias ? window.adminSedes.getAlias(student.sede) : student.sede;
    const identificador = student.dni ? `DNI ${student.dni}` : (student.codigo_legacy ? `Cód. ${student.codigo_legacy}` : 'Sin DNI');
    const datosAlumno = [
        identificador,
        displaySede || null,
        student.grupo ? `Grupo ${student.grupo}` : null,
        student.horario || null,
    ].filter(Boolean).join(' · ');

    const openDebts = cobranzasOpenDebtsByStudent.get(String(student.id)) || [];
    const smartPlan = getSmartWhatsAppPlan(student, openDebts, {
        hasCurrentMonthPayment: isFromCurrentMonth,
        now: cobranzasReferenceNow
    });
    const hasDebt = smartPlan.totalDebt > 0;

    const rawAmount = payment ? Number(payment.monto ?? 0) : Number(student.tarifa_mensual ?? 80);
    const amountLabel = rawAmount === 0
        ? 'Becado · S/ 0.00'
        : `S/ ${(isFromCurrentMonth && Number.isFinite(paidThisMonthAmount) ? paidThisMonthAmount : rawAmount).toFixed(2)}`;
    const methodLabel = payment?.metodo_pago || (rawAmount === 0 ? 'Becado' : 'Registrado');
    const paidDateLabel = payment?.created_at
        ? formatCobranzasDateTime(payment.created_at)
        : 'Pago adelantado / Plan vigente';
    const validUntilLabel = student.valid_until
        ? formatCobranzasDate(student.valid_until, { day: '2-digit', month: 'short', year: 'numeric' })
        : 'Sin fecha';
    const creditos = Number(student.batido_credits ?? 0);

    return `
        <tr class="jr-row--ok">
            <td>
                <div class="jr-cell-person">
                    ${renderCobranzaAvatar(student)}
                    <div class="jr-cell-person-copy">
                        <button type="button" class="jr-person-link" data-cobranza-action="view" data-student-id="${id}">${fullName}</button>
                        <small class="jr-cell-sub">${escapeCobranzasHtml(datosAlumno)}</small>
                    </div>
                </div>
            </td>
            <td>
                <div class="jr-cell-contact">
                    <strong>${parentName}</strong>
                    <small>${escapeCobranzasHtml(phoneDisplay)}</small>
                </div>
            </td>
            <td>
                <div class="jr-cell-stack">
                    <span class="jr-pill jr-pill--ok">Al día</span>
                    <small class="jr-cell-sub">Hasta ${escapeCobranzasHtml(validUntilLabel)}</small>
                    <div style="display:flex;gap:.3rem;flex-wrap:wrap;">
                        <span class="jr-pill jr-pill--info">${creditos} cr.</span>
                        ${hasDebt ? `<span class="jr-pill jr-pill--danger">Saldo S/ ${smartPlan.totalDebt.toFixed(2)}</span>` : ''}
                    </div>
                </div>
            </td>
            <td>
                <div class="jr-cell-stack">
                    <strong class="jr-cell-money is-paid">${escapeCobranzasHtml(amountLabel)}</strong>
                    <span class="jr-pill jr-pill--neutral">${escapeCobranzasHtml(methodLabel)}</span>
                </div>
            </td>
            <td>
                <small class="jr-cell-sub">${escapeCobranzasHtml(paidDateLabel)}</small>
            </td>
            <td class="is-right">
                <div class="jr-table-actions">
                    <button class="jr-tbtn ${phone ? (hasDebt ? 'jr-tbtn--wa' : 'jr-tbtn--wa-sent') : 'jr-tbtn--outline'}" type="button" data-cobranza-action="smart-wa" data-student-id="${id}" ${phone ? '' : 'disabled'}>
                        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.5 14.4c-.3-.2-1.8-.9-2-.9-.3-.1-.5-.2-.7.1-.2.3-.8 1-.9 1.2-.2.2-.4.2-.7.1-1.7-.8-2.9-1.7-3.8-3.5-.3-.5.3-.5.8-1.5.1-.2 0-.4 0-.5L9.3 6.7c-.2-.6-.5-.5-.7-.5H8c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.8 1.2 3c.2.2 2.1 3.2 5 4.5 1.9.8 2.6.9 3.6.8.6-.1 1.8-.7 2-1.4.3-.7.3-1.3.2-1.4-.1 0-.4-.1-.7-.2ZM12 22a10 10 0 0 1-5-1.3L2 22l1.3-4.9A10 10 0 1 1 12 22Z"/></svg>
                        <span>${phone ? escapeCobranzasHtml(smartPlan.buttonLabel) : 'Sin teléfono'}</span>
                    </button>
                    <button class="jr-tbtn jr-tbtn--gold" type="button" data-cobranza-action="pay" data-student-id="${id}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><use href="../img/admin-icons.svg#cash"></use></svg>
                        <span>Caja</span>
                    </button>
                    <button class="jr-tbtn jr-tbtn--outline" type="button" data-cobranza-action="view" data-student-id="${id}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><use href="../img/admin-icons.svg#user"></use></svg>
                        <span>Perfil</span>
                    </button>
                </div>
            </td>
        </tr>`;
}

function renderDebtsCobranzas() {
    const list = document.getElementById('cobranzas-list');
    if (!list) return;
    const emptyEl = document.getElementById('cobranzas-empty');
    if (emptyEl) emptyEl.hidden = true;

    if (cobranzasDebtsTableMissing) {
        const totalEl = document.getElementById('cobranzas-deudas-total');
        const countEl = document.getElementById('cobranzas-deudas-count');
        if (totalEl) totalEl.textContent = 'S/ 0.00';
        if (countEl) countEl.textContent = '0 deudas abiertas';
        updateCobranzasFilterSummary(0, 0, 'deudas');
        list.innerHTML = `
            <div class="cobranzas-state">
                <strong>Falta activar la tabla de deudas en Supabase</strong>
                <p>Aplica la migración <code>20261210_mejoras_admin_completo.sql</code> para registrar y cobrar saldos pendientes (<code>public.student_debts</code>).</p>
            </div>`;
        return;
    }

    const rows = getFilteredDebtsRows();
    const openRows = rows.filter(d => (d.status === 'pendiente' || d.status === 'parcial') && d._remaining > 0);
    const totalRemaining = openRows.reduce((sum, d) => sum + d._remaining, 0);

    const totalEl = document.getElementById('cobranzas-deudas-total');
    const countEl = document.getElementById('cobranzas-deudas-count');
    if (totalEl) totalEl.textContent = `S/ ${totalRemaining.toFixed(2)}`;
    if (countEl) countEl.textContent = `${openRows.length} ${openRows.length === 1 ? 'deuda abierta' : 'deudas abiertas'}`;

    updateCobranzasFilterSummary(rows.length, cobranzasDebtsRows.filter(d => d.status !== 'anulado').length, 'deudas');

    if (!rows.length) {
        list.innerHTML = `
            <div class="cobranzas-state cobranzas-state--empty">
                <span class="cobranzas-state-icon">✓</span>
                <strong>No hay deudas registradas</strong>
                <p>Usa el botón «+ Nueva deuda» si necesitas anotar un saldo de matrícula, uniforme o mensualidad.</p>
            </div>`;
        return;
    }

    // Ordenar: pendientes/parciales primero (mayor saldo o más reciente), luego saldadas
    rows.sort((a, b) => {
        const aOpen = (a.status === 'pendiente' || a.status === 'parcial') && a._remaining > 0;
        const bOpen = (b.status === 'pendiente' || b.status === 'parcial') && b._remaining > 0;
        if (aOpen !== bOpen) return aOpen ? -1 : 1;
        return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
    });

    list.innerHTML = `
      <div class="jr-table-wrap">
        <table class="jr-table jr-table--wide" aria-label="Deudas y saldos">
          <thead>
            <tr>
              <th>Alumno / Sede</th>
              <th>Concepto</th>
              <th>Apoderado</th>
              <th>Total / Pagado</th>
              <th>Saldo / Estado</th>
              <th class="is-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(debt => renderDebtRow(debt)).join('')}
          </tbody>
        </table>
      </div>`;
}

function renderDebtRow(debt) {
    const debtId = escapeCobranzasHtml(debt.id);
    const student = debt._student || { id: debt.student_id, full_name: 'Alumno' };
    const studentId = escapeCobranzasHtml(debt.student_id);
    const fullName = escapeCobranzasHtml(student.full_name || 'Alumno sin nombre');
    const parentName = escapeCobranzasHtml(student.parent_name || 'Apoderado no registrado');
    const phone = normalizePeruPhone(student.parent_phone);
    const phoneDisplay = phone ? `+${phone}` : 'Sin teléfono registrado';
    const displaySede = window.adminSedes?.getAlias ? window.adminSedes.getAlias(student.sede) : student.sede;
    const datosAlumno = [
        displaySede || null,
        student.grupo ? `Grupo ${student.grupo}` : null,
        student.dni ? `DNI ${student.dni}` : null,
    ].filter(Boolean).join(' · ');

    const total = Number(debt.total_amount ?? 0);
    const paid = Number(debt.paid_amount ?? 0);
    const remaining = debt._remaining ?? getDebtRemainingAmount(debt);
    const isPaid = debt.status === 'pagado' || remaining <= 0;
    const isPartial = !isPaid && paid > 0;

    const sourceLabels = { inscripcion: 'Inscripción', uniforme: 'Uniforme', manual: 'Manual' };
    const sourceText = sourceLabels[debt.source] || 'Saldo';
    const statusText = isPaid ? 'Saldada' : (isPartial ? 'Abono parcial' : 'Pendiente');
    const pillClass = isPaid ? 'jr-pill--ok' : (isPartial ? 'jr-pill--warn' : 'jr-pill--danger');
    const rowClass = isPaid ? 'jr-row--ok jr-row--inactive' : 'jr-row--mora';
    const dateLine = debt.due_date
        ? `Vence: ${formatCobranzasDate(debt.due_date, { day: '2-digit', month: 'short', year: 'numeric' })}`
        : `Creada: ${formatCobranzasDateTime(debt.created_at)}`;

    return `
        <tr class="${rowClass}">
            <td>
                <div class="jr-cell-person">
                    ${renderCobranzaAvatar(student)}
                    <div class="jr-cell-person-copy">
                        <button type="button" class="jr-person-link" data-cobranza-action="view" data-student-id="${studentId}">${fullName}</button>
                        <small class="jr-cell-sub">${escapeCobranzasHtml(datosAlumno || 'Alumno registrado')}</small>
                    </div>
                </div>
            </td>
            <td>
                <div class="jr-cell-stack">
                    <span class="jr-pill jr-pill--neutral">${escapeCobranzasHtml(sourceText)}</span>
                    <strong>${escapeCobranzasHtml(debt.concept || 'Saldo pendiente')}</strong>
                    ${debt.notes ? `<small class="jr-cell-sub">${escapeCobranzasHtml(debt.notes)}</small>` : ''}
                    <small class="jr-cell-sub">${escapeCobranzasHtml(dateLine)}</small>
                </div>
            </td>
            <td>
                <div class="jr-cell-contact">
                    <strong>${parentName}</strong>
                    <small>${escapeCobranzasHtml(phoneDisplay)}</small>
                </div>
            </td>
            <td>
                <div class="jr-cell-stack">
                    <strong class="jr-cell-money">Total S/ ${total.toFixed(2)}</strong>
                    <small class="jr-cell-sub">Pagó: S/ ${paid.toFixed(2)}</small>
                </div>
            </td>
            <td>
                <div class="jr-cell-stack">
                    <strong class="jr-cell-money ${isPaid ? 'is-paid' : 'is-debt'}">${isPaid ? 'Saldado' : `Debe S/ ${remaining.toFixed(2)}`}</strong>
                    <span class="jr-pill ${pillClass}">${statusText}</span>
                </div>
            </td>
            <td class="is-right">
                <div class="jr-table-actions">
                    ${!isPaid ? `
                    <button class="jr-tbtn jr-tbtn--gold" type="button" data-cobranza-action="pay-debt" data-debt-id="${debtId}" data-student-id="${studentId}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><use href="../img/admin-icons.svg#cash"></use></svg>
                        <span>Abonar</span>
                    </button>
                    <button class="jr-tbtn ${phone ? 'jr-tbtn--wa' : 'jr-tbtn--outline'}" type="button" data-cobranza-action="notify-debt" data-debt-id="${debtId}" data-student-id="${studentId}" ${phone ? '' : 'disabled'}>
                        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.5 14.4c-.3-.2-1.8-.9-2-.9-.3-.1-.5-.2-.7.1-.2.3-.8 1-.9 1.2-.2.2-.4.2-.7.1-1.7-.8-2.9-1.7-3.8-3.5-.3-.5.3-.5.8-1.5.1-.2 0-.4 0-.5L9.3 6.7c-.2-.6-.5-.5-.7-.5H8c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.8 1.2 3c.2.2 2.1 3.2 5 4.5 1.9.8 2.6.9 3.6.8.6-.1 1.8-.7 2-1.4.3-.7.3-1.3.2-1.4-.1 0-.4-.1-.7-.2ZM12 22a10 10 0 0 1-5-1.3L2 22l1.3-4.9A10 10 0 1 1 12 22Z"/></svg>
                        <span>${phone ? 'Avisar saldo' : 'Sin teléfono'}</span>
                    </button>` : ''}
                    <button class="jr-tbtn jr-tbtn--outline" type="button" data-cobranza-action="view" data-student-id="${studentId}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><use href="../img/admin-icons.svg#user"></use></svg>
                        <span>Perfil</span>
                    </button>
                </div>
            </td>
        </tr>`;
}

function renderCobranzaAvatar(student) {
    if (typeof window.renderAlumnoAvatarHtml === 'function') {
        return window.renderAlumnoAvatarHtml(student);
    }
    const initial = escapeCobranzasHtml((student.full_name || 'A').trim().charAt(0).toUpperCase());
    return `<span class="cobranza-avatar" aria-hidden="true">${initial}</span>`;
}

function renderCobranzaRow(student, now) {
    const id = escapeCobranzasHtml(student.id);
    const rawName = student.full_name || 'Alumno sin nombre';
    const fullName = escapeCobranzasHtml(rawName);
    const parentName = escapeCobranzasHtml(student.parent_name || 'Apoderado no registrado');
    const phone = normalizePeruPhone(student.parent_phone);
    const phoneDisplay = phone ? `+${phone}` : 'Sin teléfono registrado';
    const parsedAmount = Number(student.tarifa_mensual ?? 80);
    const amountText = parsedAmount === 0
        ? 'Becado'
        : `S/ ${(Number.isFinite(parsedAmount) ? parsedAmount : 80).toFixed(2)}`;
    const due = student._due || getCobranzaDueMeta(student.valid_until, now);
    const notificationAge = formatNotificationAge(student._last_notified_at, now);
    const notificationShortTime = formatCobranzasShortTime(student._last_notified_at);
    const wasNotified = Boolean(student._last_notified_at);

    const displaySede = window.adminSedes?.getAlias ? window.adminSedes.getAlias(student.sede) : student.sede;
    const identificador = student.dni ? `DNI ${student.dni}` : (student.codigo_legacy ? `Cód. ${student.codigo_legacy}` : 'Sin DNI');
    const datosAlumno = [
        identificador,
        displaySede || null,
        student.grupo ? `Grupo ${student.grupo}` : null,
        student.horario || null,
    ].filter(Boolean).join(' · ');
    const creditos = Number(student.batido_credits ?? 0);
    const enMora = due.days < 0;
    const isSelected = cobranzasSelectedIds.has(String(student.id));
    const observacion = (student.notes || '').trim();
    const openDebts = cobranzasOpenDebtsByStudent.get(String(student.id)) || [];
    const openDebtSum = openDebts.reduce((sum, d) => sum + getDebtRemainingAmount(d), 0);

    const rowClasses = [
        enMora ? 'jr-row--mora' : 'jr-row--pending',
        wasNotified ? 'jr-row--notified' : '',
        isSelected ? 'jr-row--selected' : ''
    ].filter(Boolean).join(' ');

    const obsHtml = observacion
        ? `<div class="jr-cell-note-row">
             <p class="jr-cell-note" title="${escapeCobranzasHtml(observacion)}">${escapeCobranzasHtml(observacion)}</p>
             <button type="button" class="jr-icon-btn" data-cobranza-action="edit-obs" data-student-id="${id}" aria-label="Editar observación" title="Editar observación">
               <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><use href="../img/admin-icons.svg#edit"></use></svg>
             </button>
           </div>`
        : `<div class="jr-cell-note-row">
             <button type="button" class="jr-note-add-btn" data-cobranza-action="edit-obs" data-student-id="${id}">+ Nota</button>
           </div>`;

    const avisoHtml = wasNotified
        ? `<div class="jr-cell-stack">
             <span class="jr-pill jr-pill--ok">✓ Avisado</span>
             <small class="jr-cell-sub">${escapeCobranzasHtml(notificationAge)}${notificationShortTime ? ` · ${escapeCobranzasHtml(notificationShortTime)}` : ''}</small>
           </div>`
        : `<span class="jr-pill jr-pill--neutral">Sin avisar</span>`;

    const notifyBtnClass = !phone
        ? 'jr-tbtn--outline'
        : (wasNotified ? 'jr-tbtn--wa-sent' : 'jr-tbtn--wa');
    const notifyBtnLabel = !phone ? 'Sin tel.' : (wasNotified ? 'Reenviar' : 'Avisar');

    return `
        <tr class="${rowClasses}" data-cobranza-row="${id}">
            <td class="jr-td-check">
                <label class="jr-table-check" title="Seleccionar para envío masivo">
                    <input type="checkbox" data-cobranza-select="${id}" ${isSelected ? 'checked' : ''} ${phone ? '' : 'disabled'} aria-label="Seleccionar a ${fullName}">
                </label>
            </td>
            <td>
                <div class="jr-cell-person">
                    ${renderCobranzaAvatar(student)}
                    <div class="jr-cell-person-copy">
                        <button type="button" class="jr-person-link" data-cobranza-action="view" data-student-id="${id}">${fullName}</button>
                        <small class="jr-cell-sub">${escapeCobranzasHtml(datosAlumno)}</small>
                        ${obsHtml}
                    </div>
                </div>
            </td>
            <td>
                <div class="jr-cell-contact">
                    <strong>${parentName}</strong>
                    <small>${escapeCobranzasHtml(phoneDisplay)}</small>
                </div>
            </td>
            <td>
                <div class="jr-cell-stack">
                    <span class="jr-pill ${enMora ? 'jr-pill--danger' : 'jr-pill--warn'}">${enMora ? 'En mora' : 'Pendiente'}</span>
                    <small class="jr-cell-sub">${escapeCobranzasHtml(due.headline)}</small>
                    <div style="display:flex;gap:.3rem;flex-wrap:wrap;">
                        <span class="jr-pill jr-pill--info">${creditos} cr.</span>
                        ${openDebtSum > 0 ? `<span class="jr-pill jr-pill--danger">+Saldo S/ ${openDebtSum.toFixed(2)}</span>` : ''}
                    </div>
                </div>
            </td>
            <td class="is-right">
                <strong class="jr-cell-money">${escapeCobranzasHtml(amountText)}</strong>
            </td>
            <td>
                ${avisoHtml}
            </td>
            <td class="is-right">
                <div class="jr-table-actions">
                    <button class="jr-tbtn jr-tbtn--gold" type="button" data-cobranza-action="pay" data-student-id="${id}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><use href="../img/admin-icons.svg#cash"></use></svg>
                        <span>Cobrar</span>
                    </button>
                    <button class="jr-tbtn ${notifyBtnClass}" type="button" data-cobranza-action="${wasNotified ? 'review-notify' : 'notify'}" data-student-id="${id}" ${phone ? '' : 'disabled'}>
                        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.5 14.4c-.3-.2-1.8-.9-2-.9-.3-.1-.5-.2-.7.1-.2.3-.8 1-.9 1.2-.2.2-.4.2-.7.1-1.7-.8-2.9-1.7-3.8-3.5-.3-.5.3-.5.8-1.5.1-.2 0-.4 0-.5L9.3 6.7c-.2-.6-.5-.5-.7-.5H8c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.8 1.2 3c.2.2 2.1 3.2 5 4.5 1.9.8 2.6.9 3.6.8.6-.1 1.8-.7 2-1.4.3-.7.3-1.3.2-1.4-.1 0-.4-.1-.7-.2ZM12 22a10 10 0 0 1-5-1.3L2 22l1.3-4.9A10 10 0 1 1 12 22Z"/></svg>
                        <span>${notifyBtnLabel}</span>
                    </button>
                    <button class="jr-tbtn jr-tbtn--outline" type="button" data-cobranza-action="view" data-student-id="${id}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><use href="../img/admin-icons.svg#user"></use></svg>
                        <span>Perfil</span>
                    </button>
                    ${enMora ? `<button class="jr-tbtn jr-tbtn--danger" type="button" data-cobranza-action="disable" data-student-id="${id}">
                        <span>Inhabilitar</span>
                    </button>` : ''}
                </div>
            </td>
        </tr>
        ${wasNotified ? `
        <tr class="jr-table-subrow" data-renotify-for="${id}" hidden>
            <td colspan="7">
                <div class="jr-renotify-inline">
                    <div>
                        <strong>Ya fue avisado ${escapeCobranzasHtml(notificationAge)}${notificationShortTime ? ` (${escapeCobranzasHtml(notificationShortTime)})` : ''}</strong>
                        <p>Si el primer mensaje no llegó o necesitas insistir, puedes reenviar el recordatorio.</p>
                    </div>
                    <div style="display:flex;gap:.45rem;flex-wrap:wrap;">
                        <button type="button" class="jr-tbtn jr-tbtn--outline" data-cobranza-action="cancel-renotify" data-student-id="${id}">Cancelar</button>
                        <button type="button" class="jr-tbtn jr-tbtn--wa" data-cobranza-action="confirm-renotify" data-student-id="${id}">Volver a avisar</button>
                    </div>
                </div>
            </td>
        </tr>` : ''}`;
}

function toggleCobranzaRenotify(studentId, forceClose = false) {
    const panels = [...document.querySelectorAll('[data-renotify-for]')];
    const selected = panels.find(panel => panel.dataset.renotifyFor === String(studentId));
    panels.forEach(panel => {
        if (panel !== selected) panel.hidden = true;
    });
    if (selected) selected.hidden = forceClose ? true : !selected.hidden;
}

function buildCobranzaWhatsAppMessage(student, due) {
    const phrase = due?.phrase || 'corresponde a este mes (del 1 al 15)';
    return typeof buildCobranzaMessage === 'function'
        ? buildCobranzaMessage(student, phrase)
        : `Hola ${student.parent_name || 'apoderado'}. Te recordamos que la mensualidad de ${student.full_name} ${phrase}.`;
}
window.buildCobranzaWhatsAppMessage = buildCobranzaWhatsAppMessage;
window.getCobranzaDueMeta = getCobranzaDueMeta;

function registrarCobranzaNotificacion(student, message) {
    window.supabaseClient
        .from('historial_notificaciones')
        .insert({ alumno_id: student.id, tipo_aviso: 'WhatsApp', mensaje: message })
        .then(({ error }) => {
            if (error) console.error('No se pudo guardar el historial de la notificacion', error);
        })
        .catch(error => console.error('No se pudo guardar el historial de la notificacion', error));
}

async function sendCobranzaWhatsApp(studentId, resend = false) {
    const student = cobranzasById.get(String(studentId));
    const phone = normalizePeruPhone(student?.parent_phone);
    if (!student || !phone) return showToast('Registra un teléfono válido para el apoderado', 'error');

    const due = student._due || getCobranzaDueMeta(student.valid_until);
    const message = buildCobranzaWhatsAppMessage(student, due);
    const whatsappUrl = `https://api.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(message)}`;

    window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
    showToast('Abriendo WhatsApp…');

    const { error } = await window.supabaseClient
        .from('historial_notificaciones')
        .insert({
            alumno_id: student.id,
            tipo_aviso: 'WhatsApp',
            mensaje: message
        });

    if (error) {
        showToast('WhatsApp se abrió, pero no pudimos guardar el historial.', 'error');
        return;
    }

    const currentNoticeFilter = getActiveCobranzaFilter('notified');
    student._last_notified_at = new Date().toISOString();
    setCobranzasMetrics(cobranzasRows);
    renderFilteredCobranzas();
    refreshCobranzasNavState();
    if (currentNoticeFilter === 'pending') {
        showToast('Aviso registrado · Ver en «Ya avisados»');
    } else {
        showToast(resend ? 'Nuevo recordatorio registrado.' : 'Recordatorio registrado.');
    }
}

async function cobrarDesdeCobranzas(studentId) {
    const student = cobranzasById.get(String(studentId)) || cobranzasAllStudentsById.get(String(studentId));
    if (!student) return;
    if (typeof window.abrirPagoAlumno === 'function') {
        await window.abrirPagoAlumno(student.id, student.full_name || 'Alumno', { studentRecord: student });
    } else {
        showToast('Módulo de pagos no disponible.', 'error');
    }
}

async function inhabilitarMoroso(studentId) {
    const student = cobranzasById.get(String(studentId));
    if (!student || !confirm(`¿Inhabilitar a ${student.full_name}? No podrá registrar asistencia hasta regularizar el pago.`)) return;

    const { error } = await window.supabaseClient
        .from('students')
        .update({ is_active: false })
        .eq('id', student.id);
    if (error) return showToast('No se pudo inhabilitar al alumno', 'error');

    showToast(`${student.full_name} fue inhabilitado.`);
    loadCobranzas();
}

async function verFichaCobranza(studentId) {
    const id = String(studentId);
    if (window.adminAlumnoUI && typeof window.adminAlumnoUI.abrir === 'function') {
        window.adminAlumnoUI.abrir(id);
    } else {
        showToast('La ficha del alumno no está disponible.', 'error');
    }
}

// ── Modales de Deudas y Saldos ────────────────────────────────────────────
async function ensureStudentsCatalogForDebts() {
    if (cobranzasAllStudentsById.size > 0) {
        return [...cobranzasAllStudentsById.values()];
    }
    if (!window.supabaseClient) return [];
    const { data } = await window.supabaseClient
        .from('students')
        .select('id, full_name, dni, sede, grupo, parent_name, parent_phone, valid_until, is_active')
        .order('full_name', { ascending: true });
    (data || []).forEach(s => cobranzasAllStudentsById.set(String(s.id), s));
    return data || [];
}

async function abrirNuevaDeudaModal(prefillStudentId = null, opts = {}) {
    if (cobranzasDebtsTableMissing) {
        showToast('Aplica primero la migración SQL de deudas (student_debts).', 'error');
        return;
    }
    const students = await ensureStudentsCatalogForDebts();
    const modalId = 'modal-nueva-deuda';
    document.getElementById(modalId)?.remove();
    document.getElementById(`${modalId}-backdrop`)?.remove();

    let selectedStudent = prefillStudentId
        ? (students.find(s => String(s.id) === String(prefillStudentId)) || null)
        : null;

    const html = `
      <dialog id="${modalId}" class="alumno-dialog" style="max-width:560px;width:min(94vw,560px);">
        <header class="alumno-dialog-header">
          <div>
            <p class="ficha-eyebrow">Pagos y Cobranzas</p>
            <h2>Registrar nueva deuda / saldo</h2>
          </div>
          <button type="button" class="alumno-dialog-close" id="nd-close" aria-label="Cerrar">
            <svg class="admin-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="../img/admin-icons.svg#close"></use></svg>
          </button>
        </header>
        <div class="alumno-dialog-content" style="display:grid;gap:1rem;">
          <div class="form-group" style="margin:0;">
            <label class="form-label" for="nd-student-search">Buscar alumno *</label>
            <input class="input-jr" id="nd-student-search" type="search" placeholder="Escribe nombre, apellido o DNI..." autocomplete="off" value="${escapeCobranzasHtml(selectedStudent?.full_name || '')}">
            <div id="nd-student-results" style="margin-top:.45rem;max-height:170px;overflow:auto;border:1px solid #e2e8f0;border-radius:10px;background:#fff;display:none;"></div>
            <p id="nd-student-picked" style="margin:.45rem 0 0;font-size:.86rem;font-weight:700;color:#0f172a;">
              ${selectedStudent ? `Seleccionado: ${escapeCobranzasHtml(selectedStudent.full_name)}` : 'Ningún alumno seleccionado todavía.'}
            </p>
          </div>

          <div class="form-group" style="margin:0;">
            <label class="form-label" for="nd-concept">Concepto *</label>
            <input class="input-jr" id="nd-concept" type="text" placeholder="Ej. Saldo de uniforme o matrícula">
            <div style="display:flex;flex-wrap:wrap;gap:.4rem;margin-top:.45rem;">
              <button type="button" class="cobranzas-sel-chip" data-nd-preset="Saldo de inscripción / matrícula">Saldo matrícula</button>
              <button type="button" class="cobranzas-sel-chip" data-nd-preset="Saldo de uniforme">Saldo uniforme</button>
              <button type="button" class="cobranzas-sel-chip" data-nd-preset="Mensualidad pendiente">Mensualidad atrasada</button>
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:.85rem;">
            <div class="form-group" style="margin:0;">
              <label class="form-label" for="nd-total">Monto total (S/) *</label>
              <input class="input-jr" id="nd-total" type="number" min="1" step="0.5" placeholder="80.00">
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label" for="nd-paid">Ya abonó (S/)</label>
              <input class="input-jr" id="nd-paid" type="number" min="0" step="0.5" value="0">
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:.85rem;">
            <div class="form-group" style="margin:0;">
              <label class="form-label" for="nd-due-date">Fecha límite (opcional)</label>
              <input class="input-jr" id="nd-due-date" type="date">
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label" for="nd-notes">Nota / detalle</label>
              <input class="input-jr" id="nd-notes" type="text" placeholder="Ej. Quedó en completar el viernes">
            </div>
          </div>
          <p id="nd-error" style="display:none;color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;padding:.65rem .8rem;border-radius:10px;font-size:.88rem;font-weight:700;margin:0;"></p>
        </div>
        <footer class="alumno-dialog-footer">
          <button type="button" class="btn btn-outline" id="nd-cancel">Cancelar</button>
          <button type="button" class="btn btn-gold" id="nd-save" style="flex:1;">Guardar deuda</button>
        </footer>
      </dialog>`;

    document.body.insertAdjacentHTML('beforeend', html);

    const dialog = document.getElementById(modalId);
    if (typeof dialog?.showModal === 'function') dialog.showModal();
    else if (dialog) dialog.style.display = 'block';
    const searchInput = document.getElementById('nd-student-search');
    const resultsBox = document.getElementById('nd-student-results');
    const pickedLabel = document.getElementById('nd-student-picked');
    const errEl = document.getElementById('nd-error');
    const saveBtn = document.getElementById('nd-save');

    const closeModal = () => {
        if (dialog?.open && typeof dialog.close === 'function') dialog.close();
        dialog?.remove();
    };

    const renderMatches = (query) => {
        const q = normalizeCobranzasSearch(query);
        const matches = students
            .filter(s => {
                if (!q) return s.is_active !== false;
                const txt = normalizeCobranzasSearch(`${s.full_name || ''} ${s.dni || ''} ${s.parent_name || ''}`);
                return txt.includes(q);
            })
            .slice(0, 12);

        if (!matches.length) {
            resultsBox.innerHTML = '<div style="padding:.65rem .8rem;color:#64748b;font-size:.88rem;">Sin coincidencias.</div>';
            resultsBox.style.display = 'block';
            return;
        }
        resultsBox.innerHTML = matches.map(s => {
            const sede = window.adminSedes?.getAlias?.(s.sede) || s.sede || 'Sin sede';
            return `<button type="button" data-pick-student="${escapeCobranzasHtml(s.id)}" style="width:100%;text-align:left;padding:.6rem .8rem;border:0;border-bottom:1px solid #f1f5f9;background:#fff;cursor:pointer;display:flex;justify-content:space-between;gap:.5rem;font-size:.9rem;color:#0f172a;">
                <strong>${escapeCobranzasHtml(s.full_name || 'Alumno')}</strong>
                <span style="color:#64748b;font-size:.8rem;">${escapeCobranzasHtml(sede)}${s.dni ? ` · ${escapeCobranzasHtml(s.dni)}` : ''}</span>
            </button>`;
        }).join('');
        resultsBox.style.display = 'block';
    };

    searchInput?.addEventListener('focus', () => renderMatches(searchInput.value));
    searchInput?.addEventListener('input', () => {
        selectedStudent = null;
        pickedLabel.textContent = 'Selecciona un alumno de la lista.';
        renderMatches(searchInput.value);
    });
    resultsBox?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-pick-student]');
        if (!btn) return;
        const found = students.find(s => String(s.id) === String(btn.dataset.pickStudent));
        if (!found) return;
        selectedStudent = found;
        searchInput.value = found.full_name || '';
        pickedLabel.textContent = `Seleccionado: ${found.full_name}${found.sede ? ` (${found.sede})` : ''}`;
        resultsBox.style.display = 'none';
    });

    dialog.querySelectorAll('[data-nd-preset]').forEach(btn => {
        btn.addEventListener('click', () => {
            const conceptInput = document.getElementById('nd-concept');
            if (conceptInput) conceptInput.value = btn.dataset.ndPreset || '';
        });
    });

    document.getElementById('nd-close')?.addEventListener('click', closeModal);
    document.getElementById('nd-cancel')?.addEventListener('click', closeModal);
    dialog?.addEventListener('click', (e) => { if (e.target === dialog) closeModal(); });
    dialog?.addEventListener('cancel', (e) => { e.preventDefault(); closeModal(); });

    saveBtn?.addEventListener('click', async () => {
        errEl.style.display = 'none';
        const concept = document.getElementById('nd-concept')?.value.trim() || '';
        const total = parseFloat(document.getElementById('nd-total')?.value);
        const paid = parseFloat(document.getElementById('nd-paid')?.value || '0') || 0;
        const dueDate = document.getElementById('nd-due-date')?.value || null;
        const notes = document.getElementById('nd-notes')?.value.trim() || null;

        if (!selectedStudent) {
            errEl.textContent = 'Selecciona primero un alumno de la lista.';
            errEl.style.display = 'block';
            return;
        }
        if (!concept) {
            errEl.textContent = 'Escribe el concepto de la deuda.';
            errEl.style.display = 'block';
            return;
        }
        if (!Number.isFinite(total) || total <= 0) {
            errEl.textContent = 'El monto total debe ser mayor a 0.';
            errEl.style.display = 'block';
            return;
        }
        if (paid < 0 || paid >= total) {
            errEl.textContent = 'El monto ya abonado debe ser menor que el total.';
            errEl.style.display = 'block';
            return;
        }

        saveBtn.disabled = true;
        saveBtn.textContent = 'Guardando…';
        try {
            const { error } = await window.supabaseClient.from('student_debts').insert({
                student_id: selectedStudent.id,
                concept,
                source: 'manual',
                total_amount: total,
                paid_amount: paid,
                status: paid > 0 ? 'parcial' : 'pendiente',
                due_date: dueDate || null,
                notes
            });
            if (error) {
                if (isMissingRelationError(error, 'student_debts')) {
                    throw new Error('La tabla student_debts aún no existe en Supabase. Ejecuta la migración primero.');
                }
                throw error;
            }
            closeModal();
            showToast('Deuda registrada correctamente.');
            await loadCobranzas();
            if (typeof window.loadStats === 'function' && document.getElementById('page-stats')?.classList.contains('active')) {
                window.loadStats();
            }
            opts.onSaved?.();
        } catch (err) {
            errEl.textContent = err?.message || 'No se pudo guardar la deuda.';
            errEl.style.display = 'block';
            saveBtn.disabled = false;
            saveBtn.textContent = 'Guardar deuda';
        }
    });
}
window.abrirNuevaDeudaModal = abrirNuevaDeudaModal;

async function abrirAbonoDeudaModal(debtOrId, opts = {}) {
    let debt = (debtOrId && typeof debtOrId === 'object')
        ? debtOrId
        : cobranzasDebtsById.get(String(debtOrId));

    if (!debt && debtOrId && window.supabaseClient) {
        const { data } = await window.supabaseClient.from('student_debts').select('*').eq('id', debtOrId).maybeSingle();
        if (data) debt = data;
    }
    if (!debt) {
        showToast('No se encontró el detalle de la deuda.', 'error');
        return;
    }

    const student = debt._student
        || cobranzasAllStudentsById.get(String(debt.student_id))
        || opts.studentRecord
        || (await window.supabaseClient.from('students').select('id, full_name, valid_until, parent_phone').eq('id', debt.student_id).maybeSingle())?.data
        || { id: debt.student_id, full_name: 'Alumno' };

    const total = Number(debt.total_amount ?? 0);
    const paidBefore = Number(debt.paid_amount ?? 0);
    const remaining = Math.max(0, getDebtRemainingAmount(debt));
    if (remaining <= 0) {
        showToast('Esta deuda ya está saldada.');
        return;
    }

    const modalId = 'modal-abono-deuda';
    document.getElementById(modalId)?.remove();
    document.getElementById(`${modalId}-backdrop`)?.remove();

    const halfAmount = Math.max(1, Math.round((remaining / 2) * 100) / 100);
    const html = `
      <dialog id="${modalId}" class="alumno-dialog" style="max-width:500px;width:min(94vw,500px);">
        <header class="alumno-dialog-header">
          <div>
            <p class="ficha-eyebrow">${escapeCobranzasHtml(student.full_name || 'Alumno')}</p>
            <h2>Registrar abono / Saldar deuda</h2>
          </div>
          <button type="button" class="alumno-dialog-close" id="ab-close" aria-label="Cerrar">
            <svg class="admin-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="../img/admin-icons.svg#close"></use></svg>
          </button>
        </header>
        <div class="alumno-dialog-content" style="display:grid;gap:1rem;">
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:.9rem;">
            <strong style="display:block;color:#0f172a;font-size:.98rem;">${escapeCobranzasHtml(debt.concept || 'Saldo pendiente')}</strong>
            <div style="display:flex;justify-content:space-between;gap:.5rem;margin-top:.55rem;font-size:.88rem;color:#475569;">
              <span>Total: <strong>S/ ${total.toFixed(2)}</strong></span>
              <span>Pagado: <strong>S/ ${paidBefore.toFixed(2)}</strong></span>
              <span style="color:#b91c1c;">Debe: <strong>S/ ${remaining.toFixed(2)}</strong></span>
            </div>
          </div>

          <div class="form-group" style="margin:0;">
            <label class="form-label" for="ab-monto">Monto a abonar ahora (S/) *</label>
            <input class="input-jr" id="ab-monto" type="number" min="0.5" max="${remaining.toFixed(2)}" step="0.5" value="${remaining.toFixed(2)}" style="font-size:1.2rem;font-weight:800;">
            <div style="display:flex;gap:.5rem;margin-top:.45rem;">
              <button type="button" class="cobranzas-sel-chip" id="ab-full">Saldar todo (S/ ${remaining.toFixed(2)})</button>
              ${remaining > 2 ? `<button type="button" class="cobranzas-sel-chip" id="ab-half">Mitad (S/ ${halfAmount.toFixed(2)})</button>` : ''}
            </div>
          </div>

          <div class="form-group" style="margin:0;">
            <label class="form-label" for="ab-metodo">Método de pago</label>
            <select class="select-jr" id="ab-metodo">
              <option value="Efectivo">Efectivo</option>
              <option value="Yape">Yape</option>
              <option value="Plin">Plin</option>
              <option value="Transferencia">Transferencia</option>
            </select>
          </div>

          <label style="display:flex;align-items:center;gap:.55rem;font-size:.9rem;font-weight:600;color:#1e293b;cursor:pointer;">
            <input type="checkbox" id="ab-record-mensualidad" checked style="width:18px;height:18px;">
            <span>Registrar también este ingreso en Mensualidades / Caja</span>
          </label>

          <div class="form-group" style="margin:0;">
            <label class="form-label" for="ab-note">Nota del abono (opcional)</label>
            <input class="input-jr" id="ab-note" type="text" placeholder="Ej. Abonó por Yape">
          </div>
          <p id="ab-error" style="display:none;color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;padding:.65rem .8rem;border-radius:10px;font-size:.88rem;font-weight:700;margin:0;"></p>
        </div>
        <footer class="alumno-dialog-footer">
          <button type="button" class="btn btn-outline" id="ab-cancel">Cancelar</button>
          <button type="button" class="btn btn-gold" id="ab-save" style="flex:1;">Confirmar abono</button>
        </footer>
      </dialog>`;

    document.body.insertAdjacentHTML('beforeend', html);

    const dialog = document.getElementById(modalId);
    if (typeof dialog?.showModal === 'function') dialog.showModal();
    else if (dialog) dialog.style.display = 'block';
    const montoInput = document.getElementById('ab-monto');
    const errEl = document.getElementById('ab-error');
    const saveBtn = document.getElementById('ab-save');

    const closeModal = () => {
        if (dialog?.open && typeof dialog.close === 'function') dialog.close();
        dialog?.remove();
    };

    document.getElementById('ab-full')?.addEventListener('click', () => {
        if (montoInput) montoInput.value = remaining.toFixed(2);
    });
    document.getElementById('ab-half')?.addEventListener('click', () => {
        if (montoInput) montoInput.value = halfAmount.toFixed(2);
    });
    document.getElementById('ab-close')?.addEventListener('click', closeModal);
    document.getElementById('ab-cancel')?.addEventListener('click', closeModal);
    dialog?.addEventListener('click', (e) => { if (e.target === dialog) closeModal(); });
    dialog?.addEventListener('cancel', (e) => { e.preventDefault(); closeModal(); });

    saveBtn?.addEventListener('click', async () => {
        errEl.style.display = 'none';
        const abono = parseFloat(montoInput?.value);
        const metodo = document.getElementById('ab-metodo')?.value || 'Efectivo';
        const recordMensualidad = Boolean(document.getElementById('ab-record-mensualidad')?.checked);
        const noteText = document.getElementById('ab-note')?.value.trim() || '';

        if (!Number.isFinite(abono) || abono <= 0 || abono > remaining + 0.01) {
            errEl.textContent = `Ingresa un abono válido entre S/ 0.50 y S/ ${remaining.toFixed(2)}.`;
            errEl.style.display = 'block';
            return;
        }

        saveBtn.disabled = true;
        saveBtn.textContent = 'Guardando…';
        try {
            const appliedAbono = Math.min(abono, remaining);
            const newPaid = Math.min(total, Math.round((paidBefore + appliedAbono) * 100) / 100);
            const settled = newPaid >= total - 0.009;
            const todayKey = getLocalDateKey(new Date());
            const updatedNotes = noteText
                ? [debt.notes, `[${todayKey} · S/ ${appliedAbono.toFixed(2)} ${metodo}] ${noteText}`].filter(Boolean).join(' | ')
                : debt.notes;

            const { error: debtErr } = await window.supabaseClient
                .from('student_debts')
                .update({
                    paid_amount: newPaid,
                    status: settled ? 'pagado' : 'parcial',
                    paid_at: settled ? new Date().toISOString() : null,
                    notes: updatedNotes || null
                })
                .eq('id', debt.id);

            if (debtErr) throw debtErr;

            if (recordMensualidad && appliedAbono > 0) {
                const { error: payErr } = await window.supabaseClient
                    .from('mensualidades')
                    .insert({
                        student_id: debt.student_id,
                        monto: appliedAbono,
                        metodo_pago: metodo,
                        fecha_inicio: todayKey,
                        fecha_vencimiento: student.valid_until || todayKey
                    });
                if (payErr) {
                    console.warn('Abono guardado en deuda, pero falló registro en mensualidades:', payErr);
                }
            }

            closeModal();
            showToast(settled ? 'Deuda saldada por completo.' : `Abono de S/ ${appliedAbono.toFixed(2)} registrado.`);
            if (document.getElementById('page-cobranzas')?.classList.contains('active') || cobranzasAllStudentsById.size > 0) {
                await loadCobranzas();
            }
            if (typeof window.loadStats === 'function' && document.getElementById('page-stats')?.classList.contains('active')) {
                window.loadStats();
            }
            opts.onSaved?.();
        } catch (err) {
            errEl.textContent = err?.message || 'No se pudo registrar el abono.';
            errEl.style.display = 'block';
            saveBtn.disabled = false;
            saveBtn.textContent = 'Confirmar abono';
        }
    });
}
window.abrirAbonoDeudaModal = abrirAbonoDeudaModal;

// ── Filtros y eventos UI ──────────────────────────────────────────────────
function toggleCobranzasFilters() {
    const panel = document.getElementById('cobranzas-filters');
    const button = document.getElementById('cobranzas-filter-button');
    if (!panel || !button) return;
    panel.hidden = !panel.hidden;
    button.setAttribute('aria-expanded', String(!panel.hidden));
}

function resetCobranzasFilters() {
    const search = document.getElementById('cobranzas-search');
    const sede = document.getElementById('cobranzas-sede');
    if (search) search.value = '';
    if (sede) sede.value = '';
    document.querySelectorAll('[data-cobranzas-filter]').forEach(button => {
        const isActive = button.dataset.value === 'all';
        button.classList.toggle('is-active', isActive);
        button.setAttribute('aria-pressed', String(isActive));
    });
    renderCobranzasActiveTab();
}

function setCobranzasFilterGroupValue(group, value) {
    document.querySelectorAll(`[data-cobranzas-filter="${group}"]`).forEach(option => {
        const isActive = option.dataset.value === value;
        option.classList.toggle('is-active', isActive);
        option.setAttribute('aria-pressed', String(isActive));
    });
}

function selectCobranzaFilter(button) {
    const group = button.dataset.cobranzasFilter;
    setCobranzasFilterGroupValue(group, button.dataset.value || 'all');
    renderCobranzasActiveTab();
}

function applyCobranzasMetricFilter(metric) {
    if (metric === 'expired') {
        setCobranzasFilterGroupValue('due', 'expired');
        setCobranzasFilterGroupValue('notified', 'all');
    } else if (metric === 'pending') {
        setCobranzasFilterGroupValue('due', 'all');
        setCobranzasFilterGroupValue('notified', 'pending');
    } else if (metric === 'notified') {
        setCobranzasFilterGroupValue('due', 'all');
        setCobranzasFilterGroupValue('notified', 'notified');
    } else {
        setCobranzasFilterGroupValue('due', 'all');
        setCobranzasFilterGroupValue('notified', 'all');
    }
    renderCobranzasActiveTab();
}

document.getElementById('cobranzas-tabs')?.addEventListener('click', event => {
    const btn = event.target.closest('[data-cobranzas-tab]');
    if (!btn) return;
    setCobranzasTab(btn.dataset.cobranzasTab);
});
document.getElementById('cobranzas-nueva-deuda-btn')?.addEventListener('click', () => abrirNuevaDeudaModal());
document.getElementById('cobranzas-refresh')?.addEventListener('click', loadCobranzas);
document.getElementById('cobranzas-alerts-button')?.addEventListener('click', toggleCobranzasAlerts);
document.getElementById('cobranzas-filter-button')?.addEventListener('click', toggleCobranzasFilters);
document.getElementById('cobranzas-filter-reset')?.addEventListener('click', resetCobranzasFilters);
document.getElementById('cobranzas-search')?.addEventListener('input', renderCobranzasActiveTab);
document.getElementById('cobranzas-sede')?.addEventListener('change', renderCobranzasActiveTab);
document.getElementById('cobranzas-filters')?.addEventListener('click', event => {
    const button = event.target.closest('[data-cobranzas-filter]');
    if (button) selectCobranzaFilter(button);
});
document.getElementById('cobranzas-notice-bar')?.addEventListener('click', event => {
    const button = event.target.closest('[data-cobranzas-filter="notified"]');
    if (button) selectCobranzaFilter(button);
});
document.querySelector('#page-cobranzas .cobranzas-metrics')?.addEventListener('click', event => {
    const card = event.target.closest('[data-metric-filter]');
    if (card) applyCobranzasMetricFilter(card.dataset.metricFilter);
});
document.querySelector('#page-cobranzas .cobranzas-metrics')?.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const card = event.target.closest('[data-metric-filter]');
    if (!card) return;
    event.preventDefault();
    applyCobranzasMetricFilter(card.dataset.metricFilter);
});
document.getElementById('cobranzas-list')?.addEventListener('change', event => {
    const master = event.target.closest('[data-cobranza-select-all]');
    if (master) {
        const visible = getFilteredCobranzas().filter(s => Boolean(normalizePeruPhone(s.parent_phone)));
        if (master.checked) {
            visible.forEach(s => cobranzasSelectedIds.add(String(s.id)));
        } else {
            visible.forEach(s => cobranzasSelectedIds.delete(String(s.id)));
        }
        renderFilteredCobranzas();
        return;
    }

    const checkbox = event.target.closest('[data-cobranza-select]');
    if (!checkbox) return;
    const id = String(checkbox.dataset.cobranzaSelect);
    if (checkbox.checked) cobranzasSelectedIds.add(id);
    else cobranzasSelectedIds.delete(id);
    checkbox.closest('tr')?.classList.toggle('jr-row--selected', checkbox.checked);

    const masterBox = document.querySelector('#cobranzas-list [data-cobranza-select-all]');
    if (masterBox) {
        const visible = getFilteredCobranzas().filter(s => Boolean(normalizePeruPhone(s.parent_phone)));
        masterBox.checked = visible.length > 0 && visible.every(s => cobranzasSelectedIds.has(String(s.id)));
    }
    updateCobranzasSelectionBar();
});
document.getElementById('cobranzas-list')?.addEventListener('click', event => {
    const button = event.target.closest('[data-cobranza-action]');
    if (!button || button.disabled) return;
    const studentId = button.dataset.studentId;
    const debtId = button.dataset.debtId;
    const action = button.dataset.cobranzaAction;

    if (action === 'pay') cobrarDesdeCobranzas(studentId);
    if (action === 'notify') sendCobranzaWhatsApp(studentId);
    if (action === 'review-notify') toggleCobranzaRenotify(studentId);
    if (action === 'cancel-renotify') toggleCobranzaRenotify(studentId, true);
    if (action === 'confirm-renotify') sendCobranzaWhatsApp(studentId, true);
    if (action === 'disable') inhabilitarMoroso(studentId);
    if (action === 'edit-obs') editarObservacion(studentId);
    if (action === 'view') verFichaCobranza(studentId);
    if (action === 'smart-wa') {
        const st = cobranzasById.get(String(studentId)) || cobranzasAllStudentsById.get(String(studentId));
        if (st) sendSmartStudentWhatsApp(st, cobranzasOpenDebtsByStudent.get(String(studentId)) || [], { hasCurrentMonthPayment: true });
    }
    if (action === 'pay-debt') abrirAbonoDeudaModal(debtId);
    if (action === 'notify-debt') {
        const debt = cobranzasDebtsById.get(String(debtId));
        const st = debt?._student || cobranzasAllStudentsById.get(String(studentId));
        if (st) {
            const list = debt ? [debt] : (cobranzasOpenDebtsByStudent.get(String(studentId)) || []);
            sendSmartStudentWhatsApp(st, list, { forceDebtOnly: true });
        }
    }
});

document.getElementById('cobranzas-sel-pending')?.addEventListener('click', () => {
    getFilteredCobranzas().forEach(s => {
        if (!s._last_notified_at && normalizePeruPhone(s.parent_phone)) {
            cobranzasSelectedIds.add(String(s.id));
        }
    });
    renderFilteredCobranzas();
});
document.getElementById('cobranzas-sel-all')?.addEventListener('click', () => {
    getFilteredCobranzas().forEach(s => {
        if (normalizePeruPhone(s.parent_phone)) {
            cobranzasSelectedIds.add(String(s.id));
        }
    });
    renderFilteredCobranzas();
});
document.getElementById('cobranzas-sel-clear')?.addEventListener('click', () => {
    cobranzasSelectedIds.clear();
    renderFilteredCobranzas();
});
document.getElementById('cobranzas-sel-send')?.addEventListener('click', () => {
    abrirCobranzasBulk('selected');
});

async function editarObservacion(studentId) {
    const student = cobranzasById.get(String(studentId));
    if (!student) return;
    const newObs = prompt('Ingresa la observación para este alumno:', student.notes || '');
    if (newObs === null || newObs.trim() === (student.notes || '')) return;

    const obs = newObs.trim();
    const { error } = await window.supabaseClient.from('students').update({ notes: obs }).eq('id', student.id);
    if (error) return showToast('Error al actualizar observación', 'error');

    student.notes = obs;
    showToast('Observación actualizada');
    renderFilteredCobranzas();
}

// ── Avisar a muchos / seleccionados ───────────────────────────────────────
let cobranzasBulkQueue = [];
let cobranzasBulkIndex = 0;
let cobranzasBulkSent = 0;
let cobranzasBulkSkipped = [];
let cobranzasBulkScope = 'pending';

function cobranzasBulkCandidates(scope) {
    let base;
    if (scope === 'selected') {
        base = cobranzasRows.filter(student => cobranzasSelectedIds.has(String(student.id)));
    } else if (scope === 'filtered') {
        base = getFilteredCobranzas();
    } else {
        base = cobranzasRows.filter(student => !student._last_notified_at);
    }
    return base.filter(student => Boolean(normalizePeruPhone(student.parent_phone)));
}

function escapeVCardValue(value) {
    return String(value ?? '')
        .replace(/\\/g, '\\\\')
        .replace(/\r?\n/g, '\\n')
        .replace(/,/g, '\\,')
        .replace(/;/g, '\\;')
        .trim();
}

function foldVCardLine(line) {
    if (line.length <= 75) return line;
    const parts = [line.slice(0, 75)];
    for (let i = 75; i < line.length; i += 74) parts.push(` ${line.slice(i, i + 74)}`);
    return parts.join('\r\n');
}

function cobranzasVcfContacts(students) {
    const groups = new Map();
    students.forEach(student => {
        const phone = normalizePeruPhone(student.parent_phone);
        if (!phone) return;
        if (!groups.has(phone)) groups.set(phone, { phone, parents: [], students: [] });
        const group = groups.get(phone);
        const parent = String(student.parent_name || '').trim();
        if (parent && !group.parents.includes(parent)) group.parents.push(parent);
        const alumno = String(student.full_name || [student.first_names, student.last_names].filter(Boolean).join(' ')).trim();
        if (alumno && !group.students.includes(alumno)) group.students.push(alumno);
    });
    return [...groups.values()];
}

function buildCobranzasVcf(students) {
    const contacts = cobranzasVcfContacts(students);
    const lines = [];
    contacts.forEach(contact => {
        const parentLabel = contact.parents.join(' / ') || 'Apoderado';
        const alumnoLabel = contact.students.join(' / ');
        const display = alumnoLabel
            ? `JR Stars - ${parentLabel} (${alumnoLabel})`
            : `JR Stars - ${parentLabel}`;
        lines.push(
            'BEGIN:VCARD',
            'VERSION:3.0',
            foldVCardLine(`FN:${escapeVCardValue(display)}`),
            `N:${escapeVCardValue(parentLabel)};;;;`,
            `TEL;TYPE=CELL:+${contact.phone}`,
            'END:VCARD'
        );
    });
    return { text: `${lines.join('\r\n')}\r\n`, count: contacts.length };
}

function descargarCobranzasVcf() {
    const candidates = cobranzasBulkCandidates(cobranzasBulkScope);
    const { text, count } = buildCobranzasVcf(candidates);
    if (!count) {
        showToast('No hay apoderados con teléfono en ese grupo.', 'error');
        return;
    }

    const now = new Date();
    const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const blob = new Blob([text], { type: 'text/vcard;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `jr-stars-contactos-${stamp}.vcf`;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);

    showToast(count === 1 ? 'Contacto descargado' : `${count} contactos descargados`);
}

async function copiarAvisoGeneralDifusion() {
    const now = cobranzasReferenceNow || new Date();
    const monthName = new Intl.DateTimeFormat('es-PE', { month: 'long' }).format(now);
    const text = `Hola, familia JR Stars. Les recordamos con cariño que el pago de la mensualidad de ${monthName} se realiza del 1 al 15 de cada mes (Yape / Plin / efectivo en cancha). ¡Gracias por seguir apoyando a nuestros campeones!`;
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            showToast('Aviso general copiado para tu lista de difusión.');
            return;
        }
    } catch {}
    showToast('No se pudo copiar automáticamente.', 'error');
}

function setCobranzasBulkView(view) {
    const setup = document.getElementById('cobranzas-bulk-setup');
    const run = document.getElementById('cobranzas-bulk-run');
    const done = document.getElementById('cobranzas-bulk-done');
    if (setup) setup.hidden = view !== 'setup';
    if (run) run.hidden = view !== 'run';
    if (done) done.hidden = view !== 'done';
}

function refreshCobranzasBulkSetup() {
    const pending = cobranzasBulkCandidates('pending').length;
    const filtered = cobranzasBulkCandidates('filtered').length;
    const selected = cobranzasBulkCandidates('selected').length;

    const pendingLabel = document.getElementById('cobranzas-bulk-pending-count');
    const filteredLabel = document.getElementById('cobranzas-bulk-filtered-count');
    const selectedLabel = document.getElementById('cobranzas-bulk-selected-count');
    const selectedOption = document.getElementById('cobranzas-bulk-selected-option');

    if (pendingLabel) pendingLabel.textContent = pending === 1 ? '1 apoderado' : `${pending} apoderados`;
    if (filteredLabel) filteredLabel.textContent = filtered === 1 ? '1 apoderado' : `${filtered} apoderados`;
    if (selectedLabel) selectedLabel.textContent = selected === 1 ? '1 apoderado' : `${selected} apoderados`;
    if (selectedOption) selectedOption.hidden = selected === 0;

    document.querySelectorAll('.cobranzas-bulk-option').forEach(option => {
        const value = option.querySelector('input')?.value;
        const count = value === 'filtered' ? filtered : (value === 'selected' ? selected : pending);
        option.classList.toggle('is-empty', count === 0);
    });
    const start = document.getElementById('cobranzas-bulk-start');
    if (start) start.disabled = cobranzasBulkCandidates(cobranzasBulkScope).length === 0;
    const vcf = document.getElementById('cobranzas-bulk-vcf');
    if (vcf) vcf.disabled = cobranzasBulkCandidates(cobranzasBulkScope).length === 0;
}

function seleccionarCobranzasBulkScope(value) {
    cobranzasBulkScope = (value === 'filtered' || value === 'selected') ? value : 'pending';
    const input = document.querySelector(`input[name="cobranzas-bulk-scope"][value="${cobranzasBulkScope}"]`);
    if (input) input.checked = true;
    refreshCobranzasBulkSetup();
}

function abrirCobranzasBulk(preferredScope = null) {
    const dialog = document.getElementById('cobranzas-bulk');
    if (!dialog) return;
    cobranzasBulkQueue = [];
    cobranzasBulkIndex = 0;
    cobranzasBulkSent = 0;
    cobranzasBulkSkipped = [];
    setCobranzasBulkView('setup');

    const selected = cobranzasBulkCandidates('selected').length;
    const pending = cobranzasBulkCandidates('pending').length;
    const filtered = cobranzasBulkCandidates('filtered').length;
    const initialScope = preferredScope === 'selected' && selected > 0
        ? 'selected'
        : (pending === 0 && filtered > 0 ? 'filtered' : 'pending');
    seleccionarCobranzasBulkScope(initialScope);

    if (!dialog.open) dialog.showModal();
    if (!cobranzasRows.length) {
        loadCobranzas().then(() => { if (dialog.open) refreshCobranzasBulkSetup(); });
    }
}

function mostrarCobranzasBulkActual() {
    const student = cobranzasBulkQueue[cobranzasBulkIndex];
    if (!student) return finalizarCobranzasBulk();

    const total = cobranzasBulkQueue.length;
    const phone = normalizePeruPhone(student.parent_phone);
    const due = student._due || getCobranzaDueMeta(student.valid_until);
    const step = document.getElementById('cobranzas-bulk-step');
    const bar = document.getElementById('cobranzas-bulk-bar');
    const name = document.getElementById('cobranzas-bulk-name');
    const meta = document.getElementById('cobranzas-bulk-meta');
    const preview = document.getElementById('cobranzas-bulk-preview');

    if (step) step.textContent = `${cobranzasBulkIndex + 1} de ${total}`;
    if (bar) {
        const percent = Math.round((cobranzasBulkIndex / total) * 100);
        bar.setAttribute('aria-valuenow', String(percent));
        const fill = bar.firstElementChild;
        if (fill) fill.style.width = `${percent}%`;
    }
    if (name) name.textContent = student.full_name || 'Alumno sin nombre';
    if (meta) meta.textContent = `${student.parent_name || 'Apoderado no registrado'} · +${phone}`;
    if (preview) {
        const msg = buildCobranzaWhatsAppMessage(student, due);
        if ('value' in preview) preview.value = msg;
        else preview.textContent = msg;
    }
}

function iniciarCobranzasBulk() {
    cobranzasBulkQueue = cobranzasBulkCandidates(cobranzasBulkScope);
    cobranzasBulkIndex = 0;
    cobranzasBulkSent = 0;
    cobranzasBulkSkipped = [];
    if (!cobranzasBulkQueue.length) {
        showToast('No hay apoderados con teléfono en ese grupo.', 'error');
        return;
    }
    setCobranzasBulkView('run');
    mostrarCobranzasBulkActual();
}

function enviarCobranzasBulkActual() {
    const student = cobranzasBulkQueue[cobranzasBulkIndex];
    if (!student) return;
    const phone = normalizePeruPhone(student.parent_phone);
    if (!phone) return omitirCobranzasBulkActual();

    const due = student._due || getCobranzaDueMeta(student.valid_until);
    const preview = document.getElementById('cobranzas-bulk-preview');
    const editedMsg = preview && 'value' in preview ? preview.value.trim() : '';
    const message = editedMsg || buildCobranzaWhatsAppMessage(student, due);

    window.open(`https://api.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
    registrarCobranzaNotificacion(student, message);

    student._last_notified_at = new Date().toISOString();
    cobranzasBulkSent += 1;
    cobranzasBulkIndex += 1;
    mostrarCobranzasBulkActual();
}

function omitirCobranzasBulkActual() {
    const student = cobranzasBulkQueue[cobranzasBulkIndex];
    if (student) cobranzasBulkSkipped.push(student);
    cobranzasBulkIndex += 1;
    mostrarCobranzasBulkActual();
}

function finalizarCobranzasBulk() {
    setCobranzasBulkView('done');
    const total = cobranzasBulkQueue.length;
    const text = document.getElementById('cobranzas-bulk-done-text');
    const detail = document.getElementById('cobranzas-bulk-done-detail');
    const retry = document.getElementById('cobranzas-bulk-retry');
    if (text) {
        text.textContent = cobranzasBulkSent
            ? `Avisaste a ${cobranzasBulkSent} de ${total} apoderados.`
            : 'No se envió ningún recordatorio.';
    }
    if (detail) {
        detail.textContent = cobranzasBulkSkipped.length
            ? `Omitiste ${cobranzasBulkSkipped.length}. Puedes enviarles el recordatorio ahora.`
            : 'Los apoderados notificados ya quedan marcados en su tarjeta.';
    }
    if (retry) retry.hidden = cobranzasBulkSkipped.length === 0;
    setCobranzasMetrics(cobranzasRows);
    renderCobranzasActiveTab();
    refreshCobranzasNavState();
}

function reintentarCobranzasBulkOmitidos() {
    const pendientes = cobranzasBulkSkipped.filter(student => normalizePeruPhone(student.parent_phone));
    if (!pendientes.length) return;
    cobranzasBulkQueue = pendientes;
    cobranzasBulkIndex = 0;
    cobranzasBulkSent = 0;
    cobranzasBulkSkipped = [];
    setCobranzasBulkView('run');
    mostrarCobranzasBulkActual();
}

function cerrarCobranzasBulk() {
    const dialog = document.getElementById('cobranzas-bulk');
    if (dialog?.open) dialog.close();
}

document.getElementById('cobranzas-bulk-open')?.addEventListener('click', () => abrirCobranzasBulk());
document.getElementById('cobranzas-bulk-vcf')?.addEventListener('click', descargarCobranzasVcf);
document.getElementById('cobranzas-bulk-copy-msg')?.addEventListener('click', copiarAvisoGeneralDifusion);
document.getElementById('cobranzas-bulk-close')?.addEventListener('click', cerrarCobranzasBulk);
document.getElementById('cobranzas-bulk-start')?.addEventListener('click', iniciarCobranzasBulk);
document.getElementById('cobranzas-bulk-send')?.addEventListener('click', enviarCobranzasBulkActual);
document.getElementById('cobranzas-bulk-skip')?.addEventListener('click', omitirCobranzasBulkActual);
document.getElementById('cobranzas-bulk-finish')?.addEventListener('click', finalizarCobranzasBulk);
document.getElementById('cobranzas-bulk-retry')?.addEventListener('click', reintentarCobranzasBulkOmitidos);
document.getElementById('cobranzas-bulk-done-close')?.addEventListener('click', cerrarCobranzasBulk);
document.querySelectorAll('input[name="cobranzas-bulk-scope"]').forEach(input => {
    input.addEventListener('change', () => {
        if (input.checked) seleccionarCobranzasBulkScope(input.value);
    });
});
document.getElementById('cobranzas-bulk')?.addEventListener('close', () => {
    if (cobranzasBulkSent > 0) {
        setCobranzasMetrics(cobranzasRows);
        renderCobranzasActiveTab();
        refreshCobranzasNavState();
    }
});

registerAdminPwa().then(() => refreshCobranzasNavState());
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshCobranzasNavState();
});
setInterval(refreshCobranzasNavState, 30 * 60 * 1000);
