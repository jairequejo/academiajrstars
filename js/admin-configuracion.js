// Preferencias locales del panel administrativo.
const ADMIN_BOTTOM_NAV_KEY = 'jr_admin_bottom_nav_v1';
const ADMIN_MESSAGE_TEMPLATE_KEY = 'jr_admin_cobranza_message_v1';
const ADMIN_FONT_SCALE_KEY = 'jr_admin_font_scale_v1';
const ADMIN_BOTTOM_NAV_DEFAULT = ['stats', 'alumnos', 'cobranzas', 'batidos'];

const ADMIN_FONT_SCALES = [
    { id: 'normal', label: 'Normal' },
    { id: 'large', label: 'Grande' },
    { id: 'xlarge', label: 'Muy grande' }
];

const ADMIN_NAV_CATALOG = {
    stats: { label: 'Inicio', shortLabel: 'Inicio', icon: 'chart' },
    alumnos: { label: 'Alumnos', shortLabel: 'Alumnos', icon: 'users' },
    preinscripciones: { label: 'Solicitudes', shortLabel: 'Solicitudes', icon: 'clipboard' },
    cobranzas: { label: 'Cobros', shortLabel: 'Cobros', icon: 'cash' },
    batidos: { label: 'Caja y batidos', shortLabel: 'Caja', icon: 'wallet' },
    calendario: { label: 'Asistencia del mes', shortLabel: 'Del mes', icon: 'calendar' },
    scanner: { label: 'Tomar asistencia', shortLabel: 'Asistencia', icon: 'lista' },
    rendimiento: { label: 'Talla y peso', shortLabel: 'Medidas', icon: 'ruler' },
    ranking: { label: 'Ranking', shortLabel: 'Ranking', icon: 'medal' },
    horarios: { label: 'Horarios', shortLabel: 'Horarios', icon: 'school' },
    planes: { label: 'Planes', shortLabel: 'Planes', icon: 'cash' },
    entrenadores: { label: 'Entrenadores', shortLabel: 'Equipo', icon: 'activity' },
    uniformes: { label: 'Uniformes', shortLabel: 'Uniformes', icon: 'shirt' },
    historial: { label: 'Historial', shortLabel: 'Historial', icon: 'clock' },
    configuracion: { label: 'Configuración', shortLabel: 'Ajustes', icon: 'settings' }
};

const ADMIN_DEFAULT_MESSAGE_TEMPLATE = `Hola {apoderado}, te saluda la Academia JR Stars.

Te recordamos que la mensualidad de {alumno}, por S/ {monto}, {vencimiento}. Puedes pagar por Yape al 955 515 693 o en efectivo en la cancha.

Cuando realices el pago, envíanos la captura por aquí para registrarlo. ¡Gracias!

Atte. Edwin Iván Requejo Paredes`;

let deferredAdminInstallPrompt = null;

function readAdminPreference(key, fallback) {
    try {
        const value = localStorage.getItem(key);
        return value === null ? fallback : value;
    } catch {
        return fallback;
    }
}

function writeAdminPreference(key, value) {
    try {
        localStorage.setItem(key, value);
        return true;
    } catch {
        return false;
    }
}

function getAdminBottomNavSelection() {
    try {
        const saved = JSON.parse(readAdminPreference(ADMIN_BOTTOM_NAV_KEY, 'null'));
        // Los menús guardados con cinco posiciones conservan las cuatro primeras; la quinta ahora es «Más».
        const selection = Array.isArray(saved) ? saved.slice(0, 4) : null;
        const valid = Array.isArray(selection)
            && selection.length === 4
            && new Set(selection).size === 4
            && selection.every(page => ADMIN_NAV_CATALOG[page]);
        return valid ? selection : [...ADMIN_BOTTOM_NAV_DEFAULT];
    } catch {
        return [...ADMIN_BOTTOM_NAV_DEFAULT];
    }
}

function bottomNavIcon(icon) {
    return `<svg class="admin-icon" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="${icon === 'lista' ? '../img/icono-lista.svg' : '../img/admin-icons.svg?v=20261206b'}#${icon}"></use></svg>`;
}

function renderAdminBottomNav() {
    const nav = document.getElementById('bottom-nav');
    if (!nav) return;

    nav.innerHTML = getAdminBottomNavSelection().map(page => {
        const item = ADMIN_NAV_CATALOG[page];
        return `<button class="bottom-nav-item" id="bnav-${page}" type="button" onclick="goTo('${page}', event)" aria-label="${item.label}">
            <span class="bnav-icon" aria-hidden="true">${bottomNavIcon(item.icon)}<b class="bnav-badge" hidden></b></span>
            <span class="bnav-label">${item.shortLabel}</span>
        </button>`;
    }).join('') + `<button class="bottom-nav-item" id="bnav-mas" type="button" onclick="toggleSidebar()" aria-label="Más secciones" aria-controls="sidebar">
            <span class="bnav-icon" aria-hidden="true"><svg class="admin-icon" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg><b class="bnav-badge" hidden></b></span>
            <span class="bnav-label">Más</span>
        </button>`;

    if (typeof paginaActual !== 'undefined') setBottomNav(paginaActual);
    if (typeof setCobranzasNavState === 'function') setCobranzasNavState();
    window.syncAdminNavBadges?.();
}

function renderAdminNavFields(selection = getAdminBottomNavSelection()) {
    const fields = document.getElementById('config-nav-fields');
    if (!fields) return;

    const options = Object.entries(ADMIN_NAV_CATALOG).map(([value, item]) => (
        `<option value="${value}">${item.label}</option>`
    )).join('');

    fields.innerHTML = selection.map((page, index) => `
        <label class="config-nav-field">
            <span>Posición ${index + 1}</span>
            <select data-config-nav-position="${index}">${options}</select>
        </label>`).join('');

    fields.querySelectorAll('[data-config-nav-position]').forEach((select, index) => {
        select.value = selection[index];
    });
}

function saveAdminBottomNav() {
    const selects = [...document.querySelectorAll('[data-config-nav-position]')];
    const selection = selects.map(select => select.value);
    if (selection.length !== 4 || new Set(selection).size !== selection.length) {
        showToast('Cada posición debe tener una sección diferente.', 'error');
        return;
    }
    if (!writeAdminPreference(ADMIN_BOTTOM_NAV_KEY, JSON.stringify(selection))) {
        showToast('No se pudo guardar el menú en este dispositivo.', 'error');
        return;
    }
    renderAdminBottomNav();
    showToast('Menú inferior actualizado.');
}

function resetAdminBottomNav() {
    writeAdminPreference(ADMIN_BOTTOM_NAV_KEY, JSON.stringify(ADMIN_BOTTOM_NAV_DEFAULT));
    renderAdminNavFields(ADMIN_BOTTOM_NAV_DEFAULT);
    renderAdminBottomNav();
    showToast('Menú inferior restaurado.');
}

function getCobranzaMessageTemplate() {
    return readAdminPreference(ADMIN_MESSAGE_TEMPLATE_KEY, ADMIN_DEFAULT_MESSAGE_TEMPLATE)
        || ADMIN_DEFAULT_MESSAGE_TEMPLATE;
}

function fillCobranzaMessage(template, values) {
    return Object.entries(values).reduce(
        (message, [key, value]) => message.split(`{${key}}`).join(String(value ?? '')),
        template
    );
}

function buildCobranzaMessage(student, duePhrase) {
    const parsedAmount = Number(student?.tarifa_mensual ?? 80);
    const amount = Number.isFinite(parsedAmount) ? parsedAmount.toFixed(2) : '80.00';
    return fillCobranzaMessage(getCobranzaMessageTemplate(), {
        apoderado: student?.parent_name || 'apoderado',
        alumno: student?.full_name || 'el alumno',
        monto: amount,
        vencimiento: duePhrase || 'está pendiente'
    });
}

function updateCobranzaMessagePreview() {
    const input = document.getElementById('config-message-template');
    const preview = document.getElementById('config-message-preview');
    if (!input || !preview) return;
    preview.textContent = fillCobranzaMessage(input.value, {
        apoderado: 'María',
        alumno: 'Diego Ramírez',
        monto: '80.00',
        vencimiento: 'vence mañana'
    });
}

function saveCobranzaMessageTemplate() {
    const input = document.getElementById('config-message-template');
    if (!input) return;
    const value = input.value.trim();
    if (!value) {
        showToast('Escribe un mensaje antes de guardarlo.', 'error');
        return;
    }
    if (!writeAdminPreference(ADMIN_MESSAGE_TEMPLATE_KEY, value)) {
        showToast('No se pudo guardar el mensaje.', 'error');
        return;
    }
    showToast('Mensaje de cobranza guardado.');
}

function resetCobranzaMessageTemplate() {
    const input = document.getElementById('config-message-template');
    if (!input) return;
    input.value = ADMIN_DEFAULT_MESSAGE_TEMPLATE;
    writeAdminPreference(ADMIN_MESSAGE_TEMPLATE_KEY, ADMIN_DEFAULT_MESSAGE_TEMPLATE);
    updateCobranzaMessagePreview();
    showToast('Mensaje original restaurado.');
}

function adminPwaIsInstalled() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function updateAdminPwaInstallUi() {
    const button = document.getElementById('config-pwa-install');
    const updateButton = document.getElementById('config-pwa-update');
    const status = document.getElementById('config-pwa-status');
    const help = document.getElementById('config-pwa-help');
    if (!button || !updateButton || !status || !help) return;

    help.hidden = true;
    updateButton.disabled = !('serviceWorker' in navigator);
    if (adminPwaIsInstalled()) {
        status.textContent = 'JR Admin está instalado. Puedes comprobar aquí si hay una versión nueva.';
        button.textContent = 'Aplicación instalada';
        button.disabled = true;
        updateButton.textContent = 'Buscar actualización';
        return;
    }

    button.disabled = false;
    button.textContent = deferredAdminInstallPrompt ? 'Instalar aplicación' : 'Ver cómo instalar';
    updateButton.textContent = 'Actualizar aplicación';
    status.textContent = 'Instala el panel para abrirlo como una aplicación y acceder más rápido.';
}

async function installAdminPwa() {
    const help = document.getElementById('config-pwa-help');
    if (adminPwaIsInstalled()) return;

    if (deferredAdminInstallPrompt) {
        deferredAdminInstallPrompt.prompt();
        const choice = await deferredAdminInstallPrompt.userChoice;
        deferredAdminInstallPrompt = null;
        updateAdminPwaInstallUi();
        if (choice.outcome === 'accepted') showToast('Instalación iniciada.');
        return;
    }

    if (!help) return;
    const isiOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    help.textContent = isiOS
        ? 'En Safari toca Compartir y luego “Agregar a inicio”.'
        : 'Abre el menú del navegador y elige “Instalar aplicación” o “Agregar a pantalla de inicio”.';
    help.hidden = false;
}

function waitForAdminWorker(worker) {
    if (!worker || ['installed', 'activated', 'redundant'].includes(worker.state)) {
        return Promise.resolve(worker?.state || 'missing');
    }
    return new Promise(resolve => {
        worker.addEventListener('statechange', () => {
            if (['installed', 'activated', 'redundant'].includes(worker.state)) resolve(worker.state);
        });
    });
}

async function updateAdminPwa() {
    const button = document.getElementById('config-pwa-update');
    const status = document.getElementById('config-pwa-status');
    if (!button || !status || !('serviceWorker' in navigator)) {
        showToast('Este navegador no permite actualizar la aplicación.', 'error');
        return;
    }

    const originalLabel = button.textContent;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.textContent = 'Buscando actualización…';
    status.textContent = 'Comprobando la versión instalada de JR Admin…';

    try {
        const registration = await navigator.serviceWorker.getRegistration('./')
            || await navigator.serviceWorker.register('./sw.js', { scope: './' });
        let foundUpdate = false;
        let installation = Promise.resolve();
        const onUpdateFound = () => {
            foundUpdate = true;
            installation = waitForAdminWorker(registration.installing);
        };

        registration.addEventListener('updatefound', onUpdateFound, { once: true });
        await registration.update();
        if (registration.installing && !foundUpdate) onUpdateFound();
        await installation;

        if (registration.waiting) {
            foundUpdate = true;
            registration.waiting.postMessage({ type: 'SKIP_WAITING' });
        }

        if (foundUpdate) {
            status.textContent = 'Actualización lista. Reiniciando JR Admin…';
            showToast('Aplicación actualizada.');
            setTimeout(() => window.location.reload(), 500);
            return;
        }

        status.textContent = 'JR Admin ya tiene la versión más reciente.';
        showToast('La aplicación ya está actualizada.');
    } catch (error) {
        console.error('No se pudo actualizar JR Admin:', error);
        status.textContent = 'No pudimos comprobar la actualización. Revisa tu conexión e inténtalo nuevamente.';
        showToast('No se pudo actualizar la aplicación.', 'error');
    } finally {
        button.disabled = false;
        button.removeAttribute('aria-busy');
        button.textContent = originalLabel;
    }
}

function getAdminFontScale() {
    const saved = readAdminPreference(ADMIN_FONT_SCALE_KEY, 'normal');
    return ADMIN_FONT_SCALES.some(item => item.id === saved) ? saved : 'normal';
}

function applyAdminFontScale(scale = getAdminFontScale(), announce = false) {
    const valid = ADMIN_FONT_SCALES.find(item => item.id === scale) || ADMIN_FONT_SCALES[0];
    document.documentElement.dataset.fontScale = valid.id;
    writeAdminPreference(ADMIN_FONT_SCALE_KEY, valid.id);

    const topbarBtn = document.getElementById('topbar-font-scale');
    const topbarState = document.getElementById('topbar-font-scale-state');
    if (topbarState) topbarState.textContent = valid.label;
    if (topbarBtn) {
        topbarBtn.setAttribute('aria-label', `Tamaño de texto actual: ${valid.label}. Toca para cambiar`);
        topbarBtn.dataset.fontScale = valid.id;
    }

    document.querySelectorAll('[data-font-scale-option]').forEach(btn => {
        const isActive = btn.dataset.fontScaleOption === valid.id;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-pressed', String(isActive));
    });

    if (announce && typeof showToast === 'function') {
        showToast(`Tamaño de texto: ${valid.label}`);
    }
}

function cycleAdminFontScale() {
    const current = getAdminFontScale();
    const index = ADMIN_FONT_SCALES.findIndex(item => item.id === current);
    const next = ADMIN_FONT_SCALES[(index + 1) % ADMIN_FONT_SCALES.length];
    applyAdminFontScale(next.id, true);
}

function initAdminConfiguration() {
    applyAdminFontScale(getAdminFontScale(), false);
    renderAdminBottomNav();
    renderAdminNavFields();

    const messageInput = document.getElementById('config-message-template');
    if (messageInput) {
        messageInput.value = getCobranzaMessageTemplate();
        messageInput.addEventListener('input', updateCobranzaMessagePreview);
        updateCobranzaMessagePreview();
    }

    document.getElementById('topbar-font-scale')?.addEventListener('click', cycleAdminFontScale);
    document.querySelectorAll('[data-font-scale-option]').forEach(btn => {
        btn.addEventListener('click', () => applyAdminFontScale(btn.dataset.fontScaleOption, true));
    });

    document.getElementById('config-nav-save')?.addEventListener('click', saveAdminBottomNav);
    document.getElementById('config-nav-reset')?.addEventListener('click', resetAdminBottomNav);
    document.getElementById('config-message-save')?.addEventListener('click', saveCobranzaMessageTemplate);
    document.getElementById('config-message-reset')?.addEventListener('click', resetCobranzaMessageTemplate);
    document.getElementById('config-pwa-install')?.addEventListener('click', installAdminPwa);
    document.getElementById('config-pwa-update')?.addEventListener('click', updateAdminPwa);
    updateAdminPwaInstallUi();
}

window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredAdminInstallPrompt = event;
    updateAdminPwaInstallUi();
});

window.addEventListener('appinstalled', () => {
    deferredAdminInstallPrompt = null;
    updateAdminPwaInstallUi();
    showToast('JR Admin quedó instalado.');
});

initAdminConfiguration();
