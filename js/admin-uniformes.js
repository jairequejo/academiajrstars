// Gestión intuitiva de pedidos de uniformes: pestañas por etapa, modal de pedido y lote mínimo 6 para proveedor.
const UNIFORM_TYPE_META = {
    completo: { label: 'Uniforme completo', detail: 'Polo + short + medias', price: 60, usesName: true, usesNumber: true, requiresSize: true },
    polo: { label: 'Polo', detail: 'Solo camiseta', price: 40, usesName: true, usesNumber: true, requiresSize: true },
    short: { label: 'Short', detail: 'Solo pantalón corto', price: 20, usesName: false, usesNumber: true, requiresSize: true },
    medias: { label: 'Medias', detail: 'Solo calcetines', price: 10, usesName: false, usesNumber: false, requiresSize: false }
};

const UNIFORM_COLOR_META = {
    salmon_granate: { label: 'Salmón y granate', supplierHeading: 'SALMÓN Y GRANATE', swatch: 'is-salmon' },
    rojo_azul: { label: 'Rojo y azul', supplierHeading: 'ROJO Y AZUL', swatch: 'is-red-blue' },
    ambos: { label: 'Ambos (Salmón + Rojo)', supplierHeading: 'AMBOS MODELOS', swatch: 'is-both' }
};

const UNIFORM_SUPPLIER_COLOR_ORDER = ['rojo_azul', 'salmon_granate'];
const UNIFORM_SIZE_ORDER = ['6', '8', '10', '12', '14', '16', 'S', 'M', 'L', 'XL'];
const UNIFORM_BATCH_MIN = 6;

const UNIFORM_STATUS_META = {
    pendiente: { label: 'Por pedir', short: 'Por pedir', nextStatus: 'en_confeccion', nextLabel: 'Pasar a taller' },
    en_confeccion: { label: 'En taller', short: 'En taller', nextStatus: 'entregado', nextLabel: 'Marcar entregado' },
    entregado: { label: 'Entregado', short: 'Entregado', nextStatus: '', nextLabel: '' }
};

const UNIFORM_PANEL_META = {
    pendiente: {
        eyebrow: 'Paso 1 · Por pedir',
        title: 'Pedidos por pedir al proveedor',
        emptyTitle: 'No hay pedidos por pedir',
        emptyDesc: 'Cuando registres un uniforme nuevo aparecerá aquí para sumarlo al lote de 6.'
    },
    en_confeccion: {
        eyebrow: 'Paso 2 · En confección',
        title: 'Pedidos en taller',
        emptyTitle: 'No hay pedidos en taller',
        emptyDesc: 'Cuando envíes un lote o pases un pedido a taller, lo verás en esta pestaña.'
    },
    entregado: {
        eyebrow: 'Paso 3 · Listos',
        title: 'Uniformes entregados',
        emptyTitle: 'Aún no hay pedidos entregados',
        emptyDesc: 'Aquí queda el historial de uniformes ya entregados al alumno.'
    },
    unpaid: {
        eyebrow: 'Cobranza de uniformes',
        title: 'Uniformes pendientes de pago',
        emptyTitle: 'Todos los uniformes están pagados',
        emptyDesc: 'No hay pedidos sin pagar en este momento.'
    },
    all: {
        eyebrow: 'Vista general',
        title: 'Todos los pedidos registrados',
        emptyTitle: 'Aún no hay pedidos',
        emptyDesc: 'Toca «Nuevo pedido» arriba para registrar el primer uniforme.'
    }
};

let uniformStudents = [];
let uniformOrders = [];
let uniformSelectedStudent = null;
let uniformEditingOrder = null;
let uniformUiInitialized = false;
let uniformIsLoading = false;
let uniformAmountManuallyEdited = false;
let uniformPreviewOpen = false;
let uniformMigrationNotice = '';
let uniformActivePanel = 'pendiente';
let uniformPanelManuallyChosen = false;
const uniformBatchSelectedIds = new Set();
const uniformFilters = { sede: '', color: 'all', query: '' };

function uniformMoney(value) {
    const amount = Number(value || 0);
    return `S/ ${amount.toFixed(2)}`;
}

function uniformDate(value) {
    if (!value) return 'Sin fecha';
    return new Date(value).toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: 'numeric' });
}

function uniformLimaDate() {
    return new Intl.DateTimeFormat('es-PE', {
        timeZone: 'America/Lima',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
    }).format(new Date());
}

function getUniformStudent(studentId) {
    return uniformStudents.find(student => String(student.id) === String(studentId)) || null;
}

function getUniformSedeLabel(sedeValue) {
    const raw = String(sedeValue || '').trim();
    if (!raw) return 'Sin sede';
    return window.adminSedes?.getAlias ? window.adminSedes.getAlias(raw) : raw;
}

function extractUniformSize(order) {
    const direct = String(order?.size || '').trim().toUpperCase();
    if (UNIFORM_SIZE_ORDER.includes(direct)) return direct;
    if (direct) return direct;
    const notes = String(order?.notes || '');
    const match = notes.match(/(?:^|[\s|·,;(-])talla\s*[:\-]?\s*(6|8|10|12|14|16|XL|L|M|S)\b/i);
    return match ? match[1].toUpperCase() : '';
}

function stripUniformSizeFromNotes(notes) {
    return String(notes || '')
        .replace(/(?:^|\n|\s*[|·]\s*)talla\s*[:\-]?\s*(?:6|8|10|12|14|16|XL|L|M|S)\b(?:\s*[|·\-]\s*)?/ig, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function mergeUniformSizeIntoNotes(notes, size) {
    const cleanNotes = stripUniformSizeFromNotes(notes);
    if (!size) return cleanNotes || null;
    return cleanNotes ? `Talla: ${size} · ${cleanNotes}` : `Talla: ${size}`;
}

function isMissingUniformColumnError(error, columnName = '') {
    const message = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`;
    if (error?.code === '42703' || error?.code === 'PGRST204') {
        return !columnName || new RegExp(`\\b${columnName}\\b`, 'i').test(message);
    }
    const target = columnName || 'size|supplier_batch_at';
    return new RegExp(`column .*\\b(${target})\\b.* does not exist|Could not find the ['"]?(${target})['"]? column`, 'i').test(message);
}

function setUniformMigrationNotice(message = '') {
    uniformMigrationNotice = message;
    const panel = document.querySelector('.uniform-orders-panel');
    if (!panel) return;
    let notice = document.getElementById('uniform-migration-notice');
    if (!message) {
        if (notice) notice.hidden = true;
        return;
    }
    if (!notice) {
        notice = document.createElement('div');
        notice.id = 'uniform-migration-notice';
        notice.className = 'uniform-migration-notice';
        notice.setAttribute('role', 'status');
        const list = document.getElementById('uniform-orders-list');
        if (list) panel.insertBefore(notice, list);
        else panel.appendChild(notice);
    }
    notice.innerHTML = `${adminIcon('alert')}<div><strong>Migración SQL pendiente</strong><p>${escapeAdminHtml(message)}</p></div>`;
    notice.hidden = false;
}

function setUniformFormError(message = '') {
    const element = document.getElementById('uniform-form-error');
    if (!element) return;
    element.textContent = message;
    element.hidden = !message;
    if (message) {
        element.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}

function uniformErrorMessage(error) {
    const message = String(error?.message || 'No se pudo completar la operación.');
    if (error?.code === '42P01' || /uniform_orders|relation .* does not exist/i.test(message)) {
        return 'La sección todavía no está conectada a Supabase. Ejecuta la consulta SQL de uniformes y vuelve a intentar.';
    }
    if (error?.code === '42501' || /permission|policy|denied/i.test(message)) {
        return 'Tu usuario no tiene permiso para gestionar uniformes. Revisa las políticas de Supabase.';
    }
    return message;
}

function openUniformModal({ focusSearch = true } = {}) {
    const modal = document.getElementById('uniform-modal');
    if (!modal) return;
    document.documentElement.classList.add('uniform-modal-open');
    const editWrap = document.getElementById('uniform-edit-status-wrap');
    if (editWrap) editWrap.hidden = !uniformEditingOrder;

    if (!modal.open && typeof modal.showModal === 'function') {
        modal.showModal();
    } else {
        modal.setAttribute('open', '');
    }

    const body = modal.querySelector('.uniform-modal-body');
    if (body) body.scrollTop = 0;

    if (focusSearch) {
        window.setTimeout(() => document.getElementById('uniform-student-search')?.focus(), 80);
    }
}

function closeUniformModal({ reset = true } = {}) {
    const modal = document.getElementById('uniform-modal');
    if (modal) {
        if (modal.open && typeof modal.close === 'function') modal.close();
        else modal.removeAttribute('open');
    }
    document.documentElement.classList.remove('uniform-modal-open');
    if (reset) resetUniformForm();
}

function renderUniformStudentResults(query = '') {
    const results = document.getElementById('uniform-student-results');
    if (!results || uniformSelectedStudent) return;

    const normalized = normalizeAdminSearch(query);
    const activeStudents = uniformStudents.filter(student => student.is_active !== false);
    const matches = activeStudents.filter(student => {
        if (!normalized) return true;
        return normalizeAdminSearch(`${student.full_name || ''} ${student.first_names || ''} ${student.last_names || ''} ${student.dni || ''} ${student.codigo_legacy || ''}`).includes(normalized);
    }).slice(0, 8);

    if (!activeStudents.length) {
        results.innerHTML = '<p class="uniform-inline-state">No hay alumnos activos disponibles.</p>';
        return;
    }
    if (!matches.length) {
        results.innerHTML = '<p class="uniform-inline-state is-error">No encontramos ese nombre, código o DNI.</p>';
        return;
    }

    results.innerHTML = matches.map(student => `
      <button class="uniform-student-option" type="button" data-uniform-student="${escapeAdminHtml(student.id)}">
        <span class="uniform-student-avatar">${escapeAdminHtml((student.full_name || '?').trim().charAt(0).toUpperCase())}</span>
        <span><strong>${escapeAdminHtml(student.full_name || 'Alumno sin nombre')}</strong><small>${escapeAdminHtml(student.dni ? `DNI ${student.dni}` : student.codigo_legacy ? `Código ${student.codigo_legacy}` : 'Sin DNI ni código')}${student.categoria ? ` · Cat. ${escapeAdminHtml(student.categoria)}` : ''}${student.sede ? ` · ${escapeAdminHtml(getUniformSedeLabel(student.sede))}` : ''}</small></span>
        <b>Elegir</b>
      </button>`).join('');
}

function selectUniformStudent(studentId, keepDorsal = false) {
    const student = getUniformStudent(studentId);
    if (!student) return;

    uniformSelectedStudent = student;
    document.getElementById('uniform-student-id').value = student.id;
    document.getElementById('uniform-student-search').value = student.full_name || '';
    document.getElementById('uniform-student-results').innerHTML = '';
    document.getElementById('uniform-selected-name').textContent = student.full_name || 'Alumno sin nombre';
    document.getElementById('uniform-selected-meta').textContent = [
        student.dni ? `DNI ${student.dni}` : student.codigo_legacy ? `Código ${student.codigo_legacy}` : 'Sin DNI ni código',
        student.categoria ? `Categoría ${student.categoria}` : '',
        student.sede ? getUniformSedeLabel(student.sede) : ''
    ].filter(Boolean).join(' · ');
    document.getElementById('uniform-selected-student').hidden = false;

    const dorsalInput = document.getElementById('uniform-dorsal-name');
    if (!keepDorsal && !dorsalInput.value.trim()) {
        dorsalInput.value = String(student.full_name || '').trim().split(/\s+/)[0]?.toUpperCase() || '';
    }
    setUniformFormError();
}

function clearUniformStudent({ focus = false } = {}) {
    uniformSelectedStudent = null;
    document.getElementById('uniform-student-id').value = '';
    document.getElementById('uniform-student-search').value = '';
    document.getElementById('uniform-selected-student').hidden = true;
    renderUniformStudentResults('');
    if (focus) document.getElementById('uniform-student-search').focus();
}

function applySuggestedUniformPrice() {
    if (uniformEditingOrder || uniformAmountManuallyEdited) return;
    const type = document.getElementById('uniform-type')?.value || 'completo';
    const color = document.getElementById('uniform-color')?.value || 'salmon_granate';
    const meta = UNIFORM_TYPE_META[type];
    const amountInput = document.getElementById('uniform-amount');
    if (!meta || !amountInput) return;
    const multiplier = color === 'ambos' ? 2 : 1;
    amountInput.value = (meta.price * multiplier).toFixed(2);
}

function selectUniformType(type, updatePrice = true) {
    const meta = UNIFORM_TYPE_META[type];
    if (!meta) return;

    document.getElementById('uniform-type').value = type;
    document.querySelectorAll('[data-uniform-type]').forEach(button => {
        const selected = button.dataset.uniformType === type;
        button.classList.toggle('is-selected', selected);
        button.setAttribute('aria-checked', String(selected));
    });
    if (updatePrice) {
        uniformAmountManuallyEdited = false;
        applySuggestedUniformPrice();
    }

    const nameInput = document.getElementById('uniform-dorsal-name');
    const numberInput = document.getElementById('uniform-dorsal-number');
    nameInput.disabled = !meta.usesName;
    nameInput.required = meta.usesName;
    numberInput.disabled = !meta.usesNumber;
    numberInput.required = meta.usesNumber;
    nameInput.closest('.uniform-field').classList.toggle('is-disabled', !meta.usesName);
    numberInput.closest('.uniform-field').classList.toggle('is-disabled', !meta.usesNumber);
    document.getElementById('uniform-dorsal-name-help').textContent = meta.usesName ? 'Se imprimirá en el polo.' : 'No se usa para esta prenda.';
    document.getElementById('uniform-dorsal-number-help').textContent = meta.usesNumber ? 'Número entre 0 y 99.' : 'No se usa para esta prenda.';

    const sizeLabel = document.querySelector('#uniform-modal .uniform-size-label');
    if (sizeLabel) {
        sizeLabel.textContent = meta.requiresSize ? 'Talla del uniforme' : 'Talla del uniforme (opcional en medias)';
    }
}

function selectUniformSize(size = '') {
    const normalized = String(size || '').trim().toUpperCase();
    const select = document.getElementById('uniform-size');
    if (select) select.value = normalized;
    document.querySelectorAll('[data-uniform-size]').forEach(button => {
        const selected = button.dataset.uniformSize.toUpperCase() === normalized && normalized !== '';
        button.classList.toggle('is-selected', selected);
        button.setAttribute('aria-checked', String(selected));
    });
}

function selectUniformColor(color, updatePrice = true) {
    if (!UNIFORM_COLOR_META[color]) return;
    if (uniformEditingOrder && color === 'ambos') return;
    document.getElementById('uniform-color').value = color;
    document.querySelectorAll('[data-uniform-color]').forEach(button => {
        const selected = button.dataset.uniformColor === color;
        button.classList.toggle('is-selected', selected);
        button.setAttribute('aria-checked', String(selected));
    });
    if (updatePrice) applySuggestedUniformPrice();
}

function selectUniformModalStatus(status = 'pendiente') {
    if (!UNIFORM_STATUS_META[status]) return;
    const select = document.getElementById('uniform-edit-status');
    if (select) select.value = status;
    document.querySelectorAll('[data-uniform-modal-status]').forEach(button => {
        const selected = button.dataset.uniformModalStatus === status;
        button.classList.toggle('is-selected', selected);
        button.setAttribute('aria-checked', String(selected));
    });
}

function updateUniformPaidUi() {
    const checkbox = document.getElementById('uniform-is-paid');
    if (!checkbox) return;
    const toggle = checkbox.closest('.uniform-paid-toggle');
    const isPaid = checkbox.checked;
    if (toggle) toggle.classList.toggle('is-paid', isPaid);
    document.getElementById('uniform-paid-label').textContent = isPaid ? 'Pagado' : 'Pendiente de pago';
    document.getElementById('uniform-paid-help').textContent = isPaid ? 'El pago ya fue recibido.' : 'Todavía no se recibió el dinero.';
}

function resetUniformForm() {
    const form = document.getElementById('uniform-form');
    if (!form) return;
    form.reset();
    uniformEditingOrder = null;
    uniformAmountManuallyEdited = false;
    document.getElementById('uniform-order-id').value = '';
    document.getElementById('uniform-form-title').textContent = 'Nuevo pedido de uniforme';
    document.getElementById('uniform-save-button').innerHTML = `${adminIcon('save')} Guardar pedido`;
    document.getElementById('uniform-selected-student').hidden = true;
    document.getElementById('uniform-student-results').innerHTML = '';
    const editWrap = document.getElementById('uniform-edit-status-wrap');
    if (editWrap) editWrap.hidden = true;
    const deleteBtn = document.getElementById('uniform-delete-button');
    if (deleteBtn) deleteBtn.hidden = true;
    uniformSelectedStudent = null;

    const bothColorBtn = document.querySelector('[data-uniform-color="ambos"]');
    if (bothColorBtn) {
        bothColorBtn.hidden = false;
        bothColorBtn.disabled = false;
    }

    selectUniformColor('salmon_granate', false);
    selectUniformType('completo', true);
    selectUniformSize('');
    selectUniformModalStatus('pendiente');
    document.getElementById('uniform-is-paid').checked = false;
    updateUniformPaidUi();
    setUniformFormError();
}

function renderUniformMetrics() {
    const pendingEl = document.getElementById('uniform-metric-pending');
    const makingEl = document.getElementById('uniform-metric-making');
    const deliveredEl = document.getElementById('uniform-metric-delivered');
    const unpaidEl = document.getElementById('uniform-metric-unpaid');
    const allEl = document.getElementById('uniform-metric-all');

    if (pendingEl) pendingEl.textContent = uniformOrders.filter(order => order.status === 'pendiente').length;
    if (makingEl) makingEl.textContent = uniformOrders.filter(order => order.status === 'en_confeccion').length;
    if (deliveredEl) deliveredEl.textContent = uniformOrders.filter(order => order.status === 'entregado').length;
    if (unpaidEl) unpaidEl.textContent = uniformOrders.filter(order => !order.is_paid).length;
    if (allEl) allEl.textContent = uniformOrders.length;
}

function setUniformActivePanel(panel, { render = true, userInitiated = false } = {}) {
    if (!UNIFORM_PANEL_META[panel]) return;
    if (userInitiated) uniformPanelManuallyChosen = true;
    uniformActivePanel = panel;

    document.querySelectorAll('[data-uniform-panel]').forEach(button => {
        const selected = button.dataset.uniformPanel === panel;
        button.classList.toggle('is-active', selected);
        button.setAttribute('aria-selected', String(selected));
    });

    const meta = UNIFORM_PANEL_META[panel];
    const eyebrowEl = document.getElementById('uniform-panel-eyebrow');
    const titleEl = document.getElementById('uniform-orders-title');
    if (eyebrowEl) eyebrowEl.textContent = meta.eyebrow;
    if (titleEl) titleEl.textContent = meta.title;

    if (render) renderUniformOrders();
}

function matchesUniformPanel(order, panel = uniformActivePanel) {
    if (panel === 'pendiente') return order.status === 'pendiente';
    if (panel === 'en_confeccion') return order.status === 'en_confeccion';
    if (panel === 'entregado') return order.status === 'entregado';
    if (panel === 'unpaid') return !order.is_paid;
    return true;
}

function getFilteredUniformOrders() {
    const normalized = normalizeAdminSearch(uniformFilters.query);
    const sedeFilter = normalizeAdminSearch(uniformFilters.sede);
    return uniformOrders.filter(order => {
        if (!matchesUniformPanel(order, uniformActivePanel)) return false;

        const student = getUniformStudent(order.student_id) || {};
        const size = extractUniformSize(order);
        const matchesText = !normalized || normalizeAdminSearch([
            student.full_name,
            student.dni,
            student.codigo_legacy,
            student.sede,
            getUniformSedeLabel(student.sede),
            order.dorsal_name,
            order.dorsal_number,
            size,
            UNIFORM_TYPE_META[order.uniform_type]?.label,
            UNIFORM_COLOR_META[order.color_variant]?.label
        ].filter(value => value !== null && value !== undefined).join(' ')).includes(normalized);

        const matchesSede = !sedeFilter || normalizeAdminSearch(student.sede) === sedeFilter;
        const matchesColor = uniformFilters.color === 'all' || order.color_variant === uniformFilters.color;
        return matchesText && matchesSede && matchesColor;
    });
}

function uniformDorsalText(order) {
    const parts = [];
    if (order.dorsal_name) parts.push(String(order.dorsal_name).toUpperCase());
    if (order.dorsal_number !== null && order.dorsal_number !== undefined) parts.push(`#${order.dorsal_number}`);
    return parts.length ? parts.join(' ') : 'No aplica';
}

function pruneUniformBatchSelection() {
    const validPendingIds = new Set(
        uniformOrders.filter(order => order.status === 'pendiente').map(order => String(order.id))
    );
    for (const id of [...uniformBatchSelectedIds]) {
        if (!validPendingIds.has(id)) uniformBatchSelectedIds.delete(id);
    }
}

function getUniformBatchOrders() {
    pruneUniformBatchSelection();
    if (uniformBatchSelectedIds.size > 0) {
        return uniformOrders.filter(order => order.status === 'pendiente' && uniformBatchSelectedIds.has(String(order.id)));
    }
    const normalized = normalizeAdminSearch(uniformFilters.query);
    const sedeFilter = normalizeAdminSearch(uniformFilters.sede);
    return uniformOrders.filter(order => {
        if (order.status !== 'pendiente') return false;
        const student = getUniformStudent(order.student_id) || {};
        const size = extractUniformSize(order);
        const matchesText = !normalized || normalizeAdminSearch([
            student.full_name, student.dni, student.codigo_legacy, student.sede,
            getUniformSedeLabel(student.sede), order.dorsal_name, order.dorsal_number, size
        ].filter(value => value !== null && value !== undefined).join(' ')).includes(normalized);
        const matchesSede = !sedeFilter || normalizeAdminSearch(student.sede) === sedeFilter;
        const matchesColor = uniformFilters.color === 'all' || order.color_variant === uniformFilters.color;
        return matchesText && matchesSede && matchesColor;
    });
}

function compareUniformSizes(a, b) {
    const idxA = UNIFORM_SIZE_ORDER.indexOf(a);
    const idxB = UNIFORM_SIZE_ORDER.indexOf(b);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    if (a === 'SIN_TALLA') return 1;
    if (b === 'SIN_TALLA') return -1;
    return String(a).localeCompare(String(b), 'es');
}

function buildSupplierWhatsAppMessage(batchOrders) {
    if (!batchOrders.length) return '';

    const byColor = new Map();
    const colorCounts = { rojo_azul: 0, salmon_granate: 0 };
    const sizeCounts = new Map();

    batchOrders.forEach(order => {
        const colorKey = UNIFORM_SUPPLIER_COLOR_ORDER.includes(order.color_variant) ? order.color_variant : 'salmon_granate';
        const sizeKey = extractUniformSize(order) || 'SIN_TALLA';
        colorCounts[colorKey] = (colorCounts[colorKey] || 0) + 1;
        sizeCounts.set(sizeKey, (sizeCounts.get(sizeKey) || 0) + 1);

        if (!byColor.has(colorKey)) byColor.set(colorKey, new Map());
        const sizeMap = byColor.get(colorKey);
        if (!sizeMap.has(sizeKey)) sizeMap.set(sizeKey, []);
        sizeMap.get(sizeKey).push(order);
    });

    const lines = [
        '*PEDIDO DE UNIFORMES — ACADEMIA JR STARS*',
        `Fecha: ${uniformLimaDate()}`,
        `Total de prendas: ${batchOrders.length}`
    ];

    UNIFORM_SUPPLIER_COLOR_ORDER.forEach(colorKey => {
        const sizeMap = byColor.get(colorKey);
        if (!sizeMap || !sizeMap.size) return;
        const colorHeading = UNIFORM_COLOR_META[colorKey]?.supplierHeading || colorKey.toUpperCase();
        lines.push('', '━━━━━━━━━━━━━━━━━━━━', `*${colorHeading} (${colorCounts[colorKey]})*`);

        const sortedSizes = [...sizeMap.keys()].sort(compareUniformSizes);
        sortedSizes.forEach(sizeKey => {
            const items = sizeMap.get(sizeKey);
            const sizeLabel = sizeKey === 'SIN_TALLA' ? 'Sin talla especificada' : `Talla ${sizeKey}`;
            lines.push(`*${sizeLabel} (${items.length}):*`);
            items.forEach((order, index) => {
                const student = getUniformStudent(order.student_id) || {};
                const typeLabel = UNIFORM_TYPE_META[order.uniform_type]?.label || order.uniform_type;
                const dorsal = uniformDorsalText(order);
                const dorsalPart = dorsal === 'No aplica' ? 'Sin dorsal' : `*${dorsal}*`;
                const studentName = student.full_name || 'Alumno';
                const sede = getUniformSedeLabel(student.sede);
                const cleanNote = stripUniformSizeFromNotes(order.notes);
                const noteSuffix = cleanNote ? ` · Obs: ${cleanNote}` : '';
                lines.push(`${index + 1}. ${typeLabel} — ${dorsalPart} — ${studentName} (${sede})${noteSuffix}`);
            });
        });
    });

    const sizeSummary = [...sizeCounts.entries()]
        .sort(([a], [b]) => compareUniformSizes(a, b))
        .map(([sizeKey, count]) => `${sizeKey === 'SIN_TALLA' ? 'Sin talla' : sizeKey} (${count})`)
        .join(', ');

    lines.push(
        '',
        '━━━━━━━━━━━━━━━━━━━━',
        '*RESUMEN DEL LOTE*',
        `• Rojo y azul: ${colorCounts.rojo_azul || 0}`,
        `• Salmón y granate: ${colorCounts.salmon_granate || 0}`,
        `• Por talla: ${sizeSummary}`,
        `*TOTAL GENERAL: ${batchOrders.length} ${batchOrders.length === 1 ? 'prenda' : 'prendas'}*`
    );

    return lines.join('\n');
}

function renderUniformBatchBanner() {
    const banner = document.getElementById('uniform-batch-banner');
    if (!banner) return;

    const showBanner = uniformActivePanel === 'pendiente' || uniformActivePanel === 'all';
    banner.hidden = !showBanner;
    if (!showBanner) return;

    const batchOrders = getUniformBatchOrders();
    const count = batchOrders.length;
    const isManual = uniformBatchSelectedIds.size > 0;
    const isReady = count >= UNIFORM_BATCH_MIN;
    const missing = Math.max(0, UNIFORM_BATCH_MIN - count);
    const pct = Math.min(100, Math.round((count / UNIFORM_BATCH_MIN) * 100));

    banner.classList.toggle('is-empty', count === 0);
    banner.classList.toggle('is-partial', count > 0 && !isReady);
    banner.classList.toggle('is-ready', isReady);

    const countEl = document.getElementById('uniform-batch-count');
    if (countEl) countEl.textContent = `${count} / ${UNIFORM_BATCH_MIN}`;

    const barEl = document.getElementById('uniform-batch-bar');
    if (barEl) barEl.style.width = `${pct}%`;

    const statusEl = document.getElementById('uniform-batch-status');
    if (statusEl) {
        if (count === 0) {
            statusEl.textContent = 'No hay pedidos «Por pedir» disponibles para armar el lote.';
        } else if (!isReady) {
            statusEl.textContent = `${isManual ? 'Selección manual: ' : 'Pendientes: '}faltan ${missing} ${missing === 1 ? 'prenda' : 'prendas'} para completar el lote mínimo de ${UNIFORM_BATCH_MIN}.`;
        } else {
            statusEl.textContent = `${isManual ? 'Selección manual: ' : ''}¡Lote listo para proveedor! (${count} prendas agrupadas por color y talla).`;
        }
    }

    const previewText = buildSupplierWhatsAppMessage(batchOrders);
    const previewEl = document.getElementById('uniform-supplier-preview');
    if (previewEl) {
        previewEl.value = previewText || 'Selecciona o registra al menos 1 pedido en estado «Por pedir» para generar el mensaje del proveedor.';
    }

    const copyBtn = document.getElementById('uniform-copy-supplier-btn');
    const waBtn = document.getElementById('uniform-wa-supplier-btn');
    const makeBtn = document.getElementById('uniform-mark-making-btn');
    if (copyBtn) copyBtn.disabled = count === 0;
    if (waBtn) waBtn.disabled = count === 0;
    if (makeBtn) {
        makeBtn.disabled = count === 0;
        makeBtn.textContent = count > 0 ? `Pasar ${count} a taller` : 'Pasar a taller';
    }
}

function renderUniformOrders() {
    const list = document.getElementById('uniform-orders-list');
    const count = document.getElementById('uniform-results-count');
    if (!list || !count) return;

    const orders = getFilteredUniformOrders();
    const isManual = uniformBatchSelectedIds.size > 0;
    const clearSelectionHtml = isManual
        ? ` <button type="button" class="uniform-clear-batch-btn" data-uniform-clear-batch>Limpiar selección (${uniformBatchSelectedIds.size})</button>`
        : '';
    count.innerHTML = `${orders.length} ${orders.length === 1 ? 'pedido' : 'pedidos'}${clearSelectionHtml}`;

    renderUniformBatchBanner();

    const panelMeta = UNIFORM_PANEL_META[uniformActivePanel] || UNIFORM_PANEL_META.all;
    const hasCustomSearch = Boolean(uniformFilters.query.trim() || uniformFilters.sede || uniformFilters.color !== 'all');

    if (!orders.length) {
        if (hasCustomSearch) {
            list.innerHTML = '<div class="uniform-state"><strong>No hay resultados con esos filtros</strong><p>Prueba borrando la búsqueda o cambiando de sede/color.</p></div>';
        } else {
            list.innerHTML = `<div class="uniform-state"><span>${adminIcon('shirt')}</span><strong>${escapeAdminHtml(panelMeta.emptyTitle)}</strong><p>${escapeAdminHtml(panelMeta.emptyDesc)}</p></div>`;
        }
        return;
    }

    const pendingOrders = orders.filter(order => order.status === 'pendiente');
    const hasPendingRows = pendingOrders.length > 0;
    const allPendingSelected = hasPendingRows && pendingOrders.every(order => uniformBatchSelectedIds.has(String(order.id)));

    const rowsHtml = orders.map(order => {
        const student = getUniformStudent(order.student_id) || {};
        const type = UNIFORM_TYPE_META[order.uniform_type] || UNIFORM_TYPE_META.completo;
        const color = UNIFORM_COLOR_META[order.color_variant] || UNIFORM_COLOR_META.salmon_granate;
        const status = UNIFORM_STATUS_META[order.status] || UNIFORM_STATUS_META.pendiente;
        const size = extractUniformSize(order);
        const cleanNote = stripUniformSizeFromNotes(order.notes);
        const notes = cleanNote ? `<p class="uniform-table-note">${escapeAdminHtml(cleanNote)}</p>` : '';
        const sedeLabel = getUniformSedeLabel(student.sede);
        const isPending = order.status === 'pendiente';
        const isChecked = isPending && uniformBatchSelectedIds.has(String(order.id));
        const batchMeta = order.supplier_batch_at ? ` · Lote ${uniformDate(order.supplier_batch_at)}` : '';

        const stageActionHtml = status.nextStatus
            ? `<button class="uniform-table-stage-btn is-next-${escapeAdminHtml(status.nextStatus)}" type="button" data-uniform-set-status="${escapeAdminHtml(status.nextStatus)}" data-order-id="${escapeAdminHtml(order.id)}">${adminIcon('check')} ${escapeAdminHtml(status.nextLabel)}</button>`
            : '';

        return `<tr class="uniform-table-row is-status-${escapeAdminHtml(order.status)} ${isChecked ? 'is-batch-selected' : ''}" data-uniform-order-card="${escapeAdminHtml(order.id)}">
          ${hasPendingRows ? `<td class="uniform-td-lote">
            ${isPending ? `<label class="uniform-table-check" title="Incluir en el lote del proveedor">
              <input type="checkbox" data-uniform-batch-check="${escapeAdminHtml(order.id)}" ${isChecked ? 'checked' : ''} aria-label="Incluir pedido de ${escapeAdminHtml(student.full_name || 'alumno')} en lote">
            </label>` : '<span class="uniform-td-dash">—</span>'}
          </td>` : ''}
          <td class="uniform-td-student">
            <div class="uniform-table-person">
              <span class="uniform-order-avatar">${escapeAdminHtml((student.full_name || '?').trim().charAt(0).toUpperCase())}</span>
              <div class="uniform-table-person-copy">
                <button type="button" class="uniform-table-student-link" data-uniform-profile="${escapeAdminHtml(order.student_id)}">${escapeAdminHtml(student.full_name || 'Alumno no disponible')}</button>
                <small>${escapeAdminHtml(sedeLabel)} · ${escapeAdminHtml(uniformDate(order.created_at))}${escapeAdminHtml(batchMeta)}</small>
                ${notes}
              </div>
            </div>
          </td>
          <td class="uniform-td-uniform">
            <div class="uniform-table-color">
              <i class="uniform-color-swatch ${color.swatch}"></i>
              <div>
                <strong>${escapeAdminHtml(color.label)}</strong>
                <small>${escapeAdminHtml(type.label)}</small>
              </div>
            </div>
          </td>
          <td class="uniform-td-size">
            <span class="uniform-chip ${size ? 'uniform-chip--size' : 'uniform-chip--muted'}">${size ? `Talla ${escapeAdminHtml(size)}` : 'Sin talla'}</span>
          </td>
          <td class="uniform-td-dorsal">
            <strong class="uniform-table-dorsal">${escapeAdminHtml(uniformDorsalText(order))}</strong>
          </td>
          <td class="uniform-td-pay">
            <div class="uniform-table-pay">
              <strong class="uniform-table-amount">${escapeAdminHtml(uniformMoney(order.amount))}</strong>
              <button class="uniform-table-pay-btn ${order.is_paid ? 'is-paid' : 'is-unpaid'}" type="button" data-uniform-toggle-paid="${escapeAdminHtml(order.id)}">${adminIcon(order.is_paid ? 'check' : 'cash')} ${order.is_paid ? 'Pagado' : 'Falta pagar'}</button>
            </div>
          </td>
          <td class="uniform-td-stage">
            <div class="uniform-table-stage">
              <span class="uniform-order-status is-${escapeAdminHtml(order.status)}">${escapeAdminHtml(status.label)}</span>
              ${stageActionHtml}
            </div>
          </td>
          <td class="uniform-td-actions">
            <div class="uniform-table-actions">
              <button class="uniform-edit-action" type="button" data-uniform-edit="${escapeAdminHtml(order.id)}" title="Editar pedido">${adminIcon('edit')}<span>Editar</span></button>
              <button class="uniform-delete-action" type="button" data-uniform-delete="${escapeAdminHtml(order.id)}" title="Eliminar pedido">${adminIcon('trash')}<span>Eliminar</span></button>
            </div>
          </td>
        </tr>`;
    }).join('');

    list.innerHTML = `<div class="jr-table-wrap uniform-table-wrap">
      <table class="jr-table jr-table--wide uniform-table" aria-label="Pedidos de uniformes">
        <thead>
          <tr>
            ${hasPendingRows ? `<th class="uniform-th-lote">
              <label class="uniform-table-check" title="Seleccionar todos los pendientes para lote">
                <input type="checkbox" data-uniform-batch-all ${allPendingSelected ? 'checked' : ''} aria-label="Seleccionar todos los pedidos pendientes visibles">
              </label>
            </th>` : ''}
            <th>Alumno / Sede</th>
            <th>Uniforme</th>
            <th>Talla</th>
            <th>Dorsal</th>
            <th>Pago</th>
            <th>Etapa</th>
            <th>Acciones</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>`;
}

function renderUniformSetupError(error) {
    const list = document.getElementById('uniform-orders-list');
    const message = uniformErrorMessage(error);
    if (list) list.innerHTML = `<div class="uniform-state is-error"><span>${adminIcon('alert')}</span><strong>No pudimos cargar Uniformes</strong><p>${escapeAdminHtml(message)}</p><button type="button" id="uniform-error-retry">Volver a intentar</button></div>`;
    const count = document.getElementById('uniform-results-count');
    if (count) count.textContent = '';
    renderUniformBatchBanner();
}

async function loadUniformes() {
    if (uniformIsLoading || !document.getElementById('page-uniformes')) return;
    initUniformesUi();
    uniformIsLoading = true;
    const list = document.getElementById('uniform-orders-list');
    if (list) list.innerHTML = '<div class="uniform-state is-loading"><i></i><strong>Cargando pedidos…</strong></div>';

    try {
        window.adminSedes?.load?.().catch(() => null);
        const [studentsResult, ordersResult] = await Promise.all([
            window.supabaseClient.from('students').select('id, full_name, first_names, last_names, dni, codigo_legacy, categoria, sede, is_active').order('full_name'),
            window.supabaseClient.from('uniform_orders').select('*').order('created_at', { ascending: false })
        ]);
        if (studentsResult.error) throw studentsResult.error;
        if (ordersResult.error) throw ordersResult.error;
        uniformStudents = studentsResult.data || [];
        uniformOrders = ordersResult.data || [];

        if (uniformOrders.length > 0 && !Object.prototype.hasOwnProperty.call(uniformOrders[0], 'size')) {
            setUniformMigrationNotice('Falta ejecutar la migración SQL (20261210_mejoras_admin_completo.sql). Las tallas se guardan en notas mientras tanto.');
        } else {
            setUniformMigrationNotice('');
        }

        if (!uniformPanelManuallyChosen && uniformOrders.length > 0) {
            const hasPending = uniformOrders.some(order => order.status === 'pendiente');
            const hasMaking = uniformOrders.some(order => order.status === 'en_confeccion');
            if (!hasPending) {
                setUniformActivePanel(hasMaking ? 'en_confeccion' : 'all', { render: false });
            } else {
                setUniformActivePanel('pendiente', { render: false });
            }
        } else {
            setUniformActivePanel(uniformActivePanel, { render: false });
        }

        renderUniformMetrics();
        renderUniformOrders();
    } catch (error) {
        console.error('Error cargando uniformes:', error);
        renderUniformSetupError(error);
    } finally {
        uniformIsLoading = false;
    }
}

function startUniformEdit(orderId) {
    const order = uniformOrders.find(item => String(item.id) === String(orderId));
    if (!order) return;
    uniformEditingOrder = order;
    uniformAmountManuallyEdited = true;
    document.getElementById('uniform-order-id').value = order.id;
    document.getElementById('uniform-form-title').textContent = 'Editar pedido de uniforme';
    document.getElementById('uniform-save-button').innerHTML = `${adminIcon('save')} Guardar cambios`;
    const deleteBtn = document.getElementById('uniform-delete-button');
    if (deleteBtn) deleteBtn.hidden = false;

    const bothColorBtn = document.querySelector('[data-uniform-color="ambos"]');
    if (bothColorBtn) {
        bothColorBtn.hidden = true;
        bothColorBtn.disabled = true;
    }

    selectUniformType(order.uniform_type, false);
    selectUniformColor(order.color_variant, false);
    selectUniformSize(extractUniformSize(order));
    selectUniformModalStatus(order.status || 'pendiente');
    document.getElementById('uniform-dorsal-name').value = order.dorsal_name || '';
    document.getElementById('uniform-dorsal-number').value = order.dorsal_number ?? '';
    document.getElementById('uniform-amount').value = Number(order.amount || 0).toFixed(2);
    document.getElementById('uniform-is-paid').checked = Boolean(order.is_paid);
    document.getElementById('uniform-notes').value = order.size ? (order.notes || '') : stripUniformSizeFromNotes(order.notes || '');
    updateUniformPaidUi();
    selectUniformStudent(order.student_id, true);
    setUniformFormError();
    openUniformModal({ focusSearch: false });
}

async function saveUniformWithSizeFallback(editingId, rowsOrPayload, size, rawNotes) {
    const executeWrite = async (data) => {
        if (editingId) {
            return window.supabaseClient.from('uniform_orders').update(data).eq('id', editingId);
        }
        return window.supabaseClient.from('uniform_orders').insert(data);
    };

    let result = await executeWrite(rowsOrPayload);
    if (!result.error || !isMissingUniformColumnError(result.error, 'size')) {
        return { error: result.error, usedFallback: false };
    }

    const fallbackNotes = mergeUniformSizeIntoNotes(rawNotes, size);
    const stripSize = (item) => {
        const clone = { ...item };
        delete clone.size;
        clone.notes = fallbackNotes;
        return clone;
    };
    const fallbackPayload = Array.isArray(rowsOrPayload)
        ? rowsOrPayload.map(stripSize)
        : stripSize(rowsOrPayload);

    result = await executeWrite(fallbackPayload);
    return { error: result.error, usedFallback: !result.error };
}

async function saveUniformOrder(event) {
    event.preventDefault();
    setUniformFormError();

    const type = document.getElementById('uniform-type').value;
    const typeMeta = UNIFORM_TYPE_META[type];
    const color = document.getElementById('uniform-color').value;
    const size = String(document.getElementById('uniform-size')?.value || '').trim().toUpperCase();
    const amount = Number(document.getElementById('uniform-amount').value);
    const dorsalName = document.getElementById('uniform-dorsal-name').value.trim();
    const dorsalNumberRaw = document.getElementById('uniform-dorsal-number').value;
    const dorsalNumber = dorsalNumberRaw === '' ? null : Number(dorsalNumberRaw);
    const rawNotes = document.getElementById('uniform-notes').value.trim() || null;
    const editStatus = document.getElementById('uniform-edit-status')?.value || 'pendiente';

    if (!uniformSelectedStudent) {
        setUniformFormError('Busca al alumno y presiona “Elegir” antes de guardar.');
        document.getElementById('uniform-student-search').focus();
        return;
    }
    if (!typeMeta) {
        setUniformFormError('Selecciona las prendas del pedido.');
        return;
    }
    if (typeMeta.requiresSize && !size) {
        setUniformFormError('Selecciona la talla del uniforme antes de guardar.');
        document.querySelector('[data-uniform-size]')?.focus();
        return;
    }
    if (typeMeta.usesName && !dorsalName) {
        setUniformFormError('Escribe el nombre que irá en el dorsal.');
        document.getElementById('uniform-dorsal-name').focus();
        return;
    }
    if (typeMeta.usesNumber && (!Number.isInteger(dorsalNumber) || dorsalNumber < 0 || dorsalNumber > 99)) {
        setUniformFormError('Escribe un número de dorsal entre 0 y 99.');
        document.getElementById('uniform-dorsal-number').focus();
        return;
    }
    if (!Number.isFinite(amount) || amount < 0) {
        setUniformFormError('Revisa el precio del pedido.');
        document.getElementById('uniform-amount').focus();
        return;
    }

    const editingId = uniformEditingOrder?.id;
    const isBothCreate = !editingId && color === 'ambos';
    const basePayload = {
        student_id: uniformSelectedStudent.id,
        dorsal_name: typeMeta.usesName ? dorsalName : null,
        dorsal_number: typeMeta.usesNumber ? dorsalNumber : null,
        uniform_type: type,
        size: size || null,
        is_paid: document.getElementById('uniform-is-paid').checked,
        notes: rawNotes
    };

    let writePayload;
    if (isBothCreate) {
        const firstHalf = Math.round((amount / 2) * 100) / 100;
        const secondHalf = Math.round((amount - firstHalf) * 100) / 100;
        writePayload = [
            { ...basePayload, color_variant: 'salmon_granate', amount: firstHalf, status: 'pendiente' },
            { ...basePayload, color_variant: 'rojo_azul', amount: secondHalf, status: 'pendiente' }
        ];
    } else {
        const singleColor = color === 'rojo_azul' ? 'rojo_azul' : 'salmon_granate';
        writePayload = editingId
            ? { ...basePayload, color_variant: singleColor, amount, status: editStatus }
            : { ...basePayload, color_variant: singleColor, amount, status: 'pendiente' };
    }

    const button = document.getElementById('uniform-save-button');
    button.disabled = true;
    button.innerHTML = `${adminIcon('clock')} Guardando…`;

    try {
        const { error, usedFallback } = await saveUniformWithSizeFallback(editingId, writePayload, size, rawNotes);
        if (error) throw error;

        if (usedFallback) {
            setUniformMigrationNotice('Falta ejecutar la migración SQL (20261210_mejoras_admin_completo.sql): se guardó la talla dentro de notas.');
            showToast('Guardado con talla en notas. Ejecuta la migración SQL de tallas.', 'error');
        } else if (editingId) {
            showToast('Pedido de uniforme actualizado.');
        } else if (isBothCreate) {
            showToast('2 pedidos registrados (Salmón y granate + Rojo y azul) para el lote.');
        } else {
            showToast('Pedido de uniforme registrado.');
        }

        const targetPanel = editingId
            ? (uniformActivePanel === 'all' || uniformActivePanel === 'unpaid' ? uniformActivePanel : editStatus)
            : 'pendiente';
        closeUniformModal({ reset: true });
        setUniformActivePanel(targetPanel, { render: false, userInitiated: true });
        await loadUniformes();
    } catch (error) {
        console.error('Error guardando uniforme:', error);
        setUniformFormError(uniformErrorMessage(error));
    } finally {
        button.disabled = false;
        if (uniformEditingOrder) button.innerHTML = `${adminIcon('save')} Guardar cambios`;
        else button.innerHTML = `${adminIcon('save')} Guardar pedido`;
    }
}

async function updateUniformOrder(orderId, changes, successMessage) {
    const card = document.querySelector(`[data-uniform-order-card="${CSS.escape(String(orderId))}"]`);
    if (card) card.classList.add('is-updating');
    try {
        const { data, error } = await window.supabaseClient
            .from('uniform_orders')
            .update(changes)
            .eq('id', orderId)
            .select()
            .single();
        if (error) throw error;
        const index = uniformOrders.findIndex(order => String(order.id) === String(orderId));
        if (index >= 0) uniformOrders[index] = data;
        if (data.status !== 'pendiente') uniformBatchSelectedIds.delete(String(orderId));
        renderUniformMetrics();
        renderUniformOrders();
        showToast(successMessage);
    } catch (error) {
        console.error('Error actualizando uniforme:', error);
        showToast(uniformErrorMessage(error), 'error');
        if (card) card.classList.remove('is-updating');
    }
}

async function copySupplierMessage() {
    const batchOrders = getUniformBatchOrders();
    const message = buildSupplierWhatsAppMessage(batchOrders);
    if (!message) {
        showToast('No hay pedidos pendientes en el lote para copiar.', 'error');
        return;
    }
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(message);
        } else {
            const textarea = document.getElementById('uniform-supplier-preview');
            const previewBox = document.getElementById('uniform-supplier-preview-box');
            const wasHidden = previewBox?.hidden;
            if (previewBox && wasHidden) previewBox.hidden = false;
            textarea.value = message;
            textarea.select();
            document.execCommand('copy');
            if (previewBox && wasHidden) previewBox.hidden = true;
        }
        showToast(`Pedido de ${batchOrders.length} ${batchOrders.length === 1 ? 'prenda' : 'prendas'} copiado.`);
    } catch (error) {
        console.error('Error copiando pedido:', error);
        showToast('No se pudo copiar automáticamente. Usa "Ver mensaje" para copiarlo.', 'error');
    }
}

function sendSupplierWhatsApp() {
    const batchOrders = getUniformBatchOrders();
    const message = buildSupplierWhatsAppMessage(batchOrders);
    if (!message) {
        showToast('No hay pedidos pendientes en el lote para enviar.', 'error');
        return;
    }
    const url = `https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    showToast('Abriendo WhatsApp con el pedido del proveedor…');
}

function toggleSupplierPreview() {
    const box = document.getElementById('uniform-supplier-preview-box');
    const btn = document.getElementById('uniform-toggle-preview-btn');
    if (!box || !btn) return;
    uniformPreviewOpen = !uniformPreviewOpen;
    box.hidden = !uniformPreviewOpen;
    btn.setAttribute('aria-expanded', String(uniformPreviewOpen));
    btn.textContent = uniformPreviewOpen ? 'Ocultar mensaje' : 'Ver mensaje';
}

async function markBatchAsMaking() {
    const batchOrders = getUniformBatchOrders();
    if (!batchOrders.length) {
        showToast('No hay pedidos «Por pedir» para pasar a taller.', 'error');
        return;
    }
    const ids = batchOrders.map(order => order.id);
    const noteExtra = ids.length < UNIFORM_BATCH_MIN
        ? `\n(Aviso: llevas ${ids.length}, el mínimo sugerido es ${UNIFORM_BATCH_MIN}).`
        : '';
    if (!confirm(`¿Pasar ${ids.length} ${ids.length === 1 ? 'pedido' : 'pedidos'} a «En taller»?${noteExtra}`)) {
        return;
    }

    const nowIso = new Date().toISOString();
    const btn = document.getElementById('uniform-mark-making-btn');
    if (btn) btn.disabled = true;

    try {
        let usedFallback = false;
        let response = await window.supabaseClient
            .from('uniform_orders')
            .update({ status: 'en_confeccion', supplier_batch_at: nowIso })
            .in('id', ids)
            .select();

        if (response.error && isMissingUniformColumnError(response.error, 'supplier_batch_at')) {
            usedFallback = true;
            response = await window.supabaseClient
                .from('uniform_orders')
                .update({ status: 'en_confeccion' })
                .in('id', ids)
                .select();
        }
        if (response.error) throw response.error;

        const updatedById = new Map((response.data || []).map(row => [String(row.id), row]));
        uniformOrders = uniformOrders.map(order => updatedById.get(String(order.id)) || order);
        ids.forEach(id => uniformBatchSelectedIds.delete(String(id)));

        renderUniformMetrics();
        renderUniformOrders();
        if (usedFallback) {
            setUniformMigrationNotice('Falta ejecutar la migración SQL (20261210_mejoras_admin_completo.sql): se cambió el estado sin guardar fecha de lote proveedor.');
        }
        showToast(`${ids.length} ${ids.length === 1 ? 'pedido pasado' : 'pedidos pasados'} a En taller.`);
    } catch (error) {
        console.error('Error actualizando lote:', error);
        showToast(uniformErrorMessage(error), 'error');
    } finally {
        renderUniformBatchBanner();
    }
}

function openUniformStudentProfile(studentId) {
    if (!studentId) return;
    if (typeof window.openStudent === 'function') {
        window.openStudent(studentId);
        return;
    }
    if (window.adminAlumnoUI && typeof window.adminAlumnoUI.abrir === 'function') {
        window.adminAlumnoUI.abrir(studentId);
        return;
    }
    showToast('La ficha del alumno no está disponible.', 'error');
}

function setUniformColorFilter(value) {
    uniformFilters.color = value;
    document.querySelectorAll('[data-uniform-color-filter]').forEach(button => {
        const selected = button.dataset.uniformColorFilter === value;
        button.classList.toggle('is-active', selected);
        button.setAttribute('aria-pressed', String(selected));
    });
    renderUniformOrders();
}

function initUniformesUi() {
    if (uniformUiInitialized || !document.getElementById('uniform-form')) return;
    uniformUiInitialized = true;

    const modal = document.getElementById('uniform-modal');
    const form = document.getElementById('uniform-form');
    const studentSearch = document.getElementById('uniform-student-search');
    const orderList = document.getElementById('uniform-orders-list');
    const amountInput = document.getElementById('uniform-amount');

    form.addEventListener('submit', saveUniformOrder);
    amountInput?.addEventListener('input', () => {
        uniformAmountManuallyEdited = true;
    });

    document.getElementById('uniform-new-button')?.addEventListener('click', () => {
        resetUniformForm();
        openUniformModal({ focusSearch: true });
    });
    document.getElementById('uniform-modal-close')?.addEventListener('click', () => closeUniformModal());
    document.getElementById('uniform-modal-cancel')?.addEventListener('click', () => closeUniformModal());
    modal?.addEventListener('cancel', (event) => {
        event.preventDefault();
        closeUniformModal();
    });
    modal?.addEventListener('click', (event) => {
        if (event.target === modal) closeUniformModal();
    });

    studentSearch.addEventListener('focus', () => {
        if (!uniformSelectedStudent) renderUniformStudentResults(studentSearch.value);
    });
    studentSearch.addEventListener('input', () => {
        if (uniformSelectedStudent) {
            uniformSelectedStudent = null;
            document.getElementById('uniform-student-id').value = '';
            document.getElementById('uniform-selected-student').hidden = true;
        }
        renderUniformStudentResults(studentSearch.value);
    });
    document.getElementById('uniform-student-results').addEventListener('click', event => {
        const button = event.target.closest('[data-uniform-student]');
        if (button) selectUniformStudent(button.dataset.uniformStudent);
    });
    document.getElementById('uniform-change-student').addEventListener('click', () => clearUniformStudent({ focus: true }));
    document.querySelectorAll('[data-uniform-type]').forEach(button => button.addEventListener('click', () => selectUniformType(button.dataset.uniformType, true)));
    document.querySelectorAll('[data-uniform-size]').forEach(button => button.addEventListener('click', () => selectUniformSize(button.dataset.uniformSize)));
    document.getElementById('uniform-size')?.addEventListener('change', event => selectUniformSize(event.target.value));
    document.querySelectorAll('[data-uniform-color]').forEach(button => button.addEventListener('click', () => selectUniformColor(button.dataset.uniformColor, true)));
    document.querySelectorAll('[data-uniform-modal-status]').forEach(button => button.addEventListener('click', () => selectUniformModalStatus(button.dataset.uniformModalStatus)));
    document.getElementById('uniform-edit-status')?.addEventListener('change', event => selectUniformModalStatus(event.target.value));
    document.getElementById('uniform-is-paid').addEventListener('change', updateUniformPaidUi);

    document.getElementById('uniform-refresh')?.addEventListener('click', loadUniformes);
    document.getElementById('uniform-copy-supplier-btn')?.addEventListener('click', copySupplierMessage);
    document.getElementById('uniform-wa-supplier-btn')?.addEventListener('click', sendSupplierWhatsApp);
    document.getElementById('uniform-toggle-preview-btn')?.addEventListener('click', toggleSupplierPreview);
    document.getElementById('uniform-mark-making-btn')?.addEventListener('click', markBatchAsMaking);

    document.querySelectorAll('[data-uniform-panel]').forEach(button => {
        button.addEventListener('click', () => setUniformActivePanel(button.dataset.uniformPanel, { render: true, userInitiated: true }));
    });

    document.getElementById('uniform-order-search')?.addEventListener('input', event => {
        uniformFilters.query = event.target.value;
        renderUniformOrders();
    });
    document.getElementById('uniform-filter-sede')?.addEventListener('change', event => {
        uniformFilters.sede = event.target.value;
        renderUniformOrders();
    });
    document.querySelectorAll('[data-uniform-color-filter]').forEach(button => {
        button.addEventListener('click', () => setUniformColorFilter(button.dataset.uniformColorFilter));
    });

    document.getElementById('uniform-results-count')?.addEventListener('click', event => {
        if (event.target.closest('[data-uniform-clear-batch]')) {
            uniformBatchSelectedIds.clear();
            renderUniformOrders();
        }
    });

    orderList.addEventListener('change', event => {
        const allBatchCheckbox = event.target.closest('[data-uniform-batch-all]');
        if (allBatchCheckbox) {
            const visiblePending = uniformFilteredOrders().filter(order => order.status === 'pendiente');
            visiblePending.forEach(order => {
                if (allBatchCheckbox.checked) uniformBatchSelectedIds.add(String(order.id));
                else uniformBatchSelectedIds.delete(String(order.id));
            });
            renderUniformOrders();
            return;
        }
        const batchCheckbox = event.target.closest('[data-uniform-batch-check]');
        if (!batchCheckbox) return;
        const orderId = String(batchCheckbox.dataset.uniformBatchCheck);
        if (batchCheckbox.checked) uniformBatchSelectedIds.add(orderId);
        else uniformBatchSelectedIds.delete(orderId);
        renderUniformOrders();
    });

    orderList.addEventListener('click', event => {
        const retry = event.target.closest('#uniform-error-retry');
        if (retry) return loadUniformes();

        const statusButton = event.target.closest('[data-uniform-set-status]');
        if (statusButton) {
            const status = statusButton.dataset.uniformSetStatus;
            const order = uniformOrders.find(item => String(item.id) === String(statusButton.dataset.orderId));
            if (order && order.status !== status) {
                updateUniformOrder(order.id, { status }, `Pedido marcado como ${UNIFORM_STATUS_META[status].label.toLowerCase()}.`);
            }
            return;
        }

        const paymentButton = event.target.closest('[data-uniform-toggle-paid]');
        if (paymentButton) {
            const order = uniformOrders.find(item => String(item.id) === String(paymentButton.dataset.uniformTogglePaid));
            if (order) updateUniformOrder(order.id, { is_paid: !order.is_paid }, order.is_paid ? 'Pago marcado como pendiente.' : 'Pago confirmado.');
            return;
        }

        const editButton = event.target.closest('[data-uniform-edit]');
        if (editButton) {
            startUniformEdit(editButton.dataset.uniformEdit);
            return;
        }

        const deleteButton = event.target.closest('[data-uniform-delete]');
        if (deleteButton) {
            openUniformDeleteConfirm(deleteButton.dataset.uniformDelete);
            return;
        }

        const profileButton = event.target.closest('[data-uniform-profile]');
        if (profileButton) {
            openUniformStudentProfile(profileButton.dataset.uniformProfile);
        }
    });

    document.getElementById('uniform-delete-button')?.addEventListener('click', () => {
        if (uniformEditingOrder?.id) openUniformDeleteConfirm(uniformEditingOrder.id);
    });
    initUniformDeleteConfirmUi();

    resetUniformForm();
    setUniformActivePanel('pendiente', { render: false });
}

let uniformDeleteTarget = null;
let uniformDeleting = false;

function openUniformDeleteConfirm(orderId) {
    const order = uniformOrders.find(item => String(item.id) === String(orderId));
    const dialog = document.getElementById('uniform-delete-confirmacion');
    const summaryEl = document.getElementById('uniform-delete-summary');
    const check = document.getElementById('uniform-delete-check');
    const submit = document.getElementById('uniform-delete-submit');
    const cancel = document.getElementById('uniform-delete-cancel');
    const errEl = document.getElementById('uniform-delete-error');
    if (!order || uniformDeleting || !dialog) return;

    const student = getUniformStudent(order.student_id) || {};
    const type = UNIFORM_TYPE_META[order.uniform_type] || UNIFORM_TYPE_META.completo;
    const color = UNIFORM_COLOR_META[order.color_variant] || UNIFORM_COLOR_META.salmon_granate;
    const size = extractUniformSize(order);
    uniformDeleteTarget = order;

    if (summaryEl) {
        summaryEl.textContent = [
            student.full_name || 'Alumno',
            type.label,
            color.label,
            size ? `Talla ${size}` : '',
            uniformMoney(order.amount)
        ].filter(Boolean).join(' · ');
    }
    if (check) check.checked = false;
    if (submit) {
        submit.disabled = true;
        submit.textContent = 'Sí, eliminar pedido';
    }
    if (cancel) cancel.disabled = false;
    if (errEl) errEl.hidden = true;

    if (!dialog.open && typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
}

function initUniformDeleteConfirmUi() {
    const dialog = document.getElementById('uniform-delete-confirmacion');
    const form = document.getElementById('uniform-delete-form');
    const check = document.getElementById('uniform-delete-check');
    const submit = document.getElementById('uniform-delete-submit');
    const cancel = document.getElementById('uniform-delete-cancel');
    const errEl = document.getElementById('uniform-delete-error');
    if (!dialog || !form || !check || !submit || !cancel) return;

    const closeDialog = () => {
        if (dialog.open && typeof dialog.close === 'function') dialog.close();
        else dialog.removeAttribute('open');
    };

    check.addEventListener('change', () => {
        submit.disabled = uniformDeleting || !check.checked;
    });
    cancel.addEventListener('click', () => {
        if (!uniformDeleting) closeDialog();
    });
    dialog.addEventListener('cancel', (event) => {
        if (uniformDeleting) event.preventDefault();
    });
    dialog.addEventListener('close', () => {
        uniformDeleteTarget = null;
        form.reset();
        submit.disabled = true;
    });

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (uniformDeleting || !uniformDeleteTarget || !check.checked) return;

        const targetId = uniformDeleteTarget.id;
        uniformDeleting = true;
        check.disabled = true;
        cancel.disabled = true;
        submit.disabled = true;
        submit.textContent = 'Eliminando…';
        if (errEl) errEl.hidden = true;

        try {
            const { error } = await window.supabaseClient.rpc('admin_eliminar_pedido_uniforme', { p_order_id: targetId });
            if (error) {
                const msg = `${error.message || ''} ${error.code || ''}`;
                if (error.code === 'PGRST202' || error.code === '42883' || /admin_eliminar_pedido_uniforme|could not find/i.test(msg)) {
                    const { data, error: delErr } = await window.supabaseClient
                        .from('uniform_orders')
                        .delete()
                        .eq('id', targetId)
                        .select('id');
                    if (delErr) throw delErr;
                    if (!Array.isArray(data) || !data.length) {
                        throw new Error('No se confirmó el borrado. Aplica la migración SQL 20261214_admin_eliminar_alumno_y_foto.sql en Supabase.');
                    }
                } else {
                    throw error;
                }
            }

            uniformOrders = uniformOrders.filter(item => String(item.id) !== String(targetId));
            uniformBatchSelectedIds.delete(String(targetId));
            const wasEditingThis = uniformEditingOrder && String(uniformEditingOrder.id) === String(targetId);

            closeDialog();
            if (wasEditingThis) closeUniformModal();
            renderUniformMetrics();
            renderUniformOrders();
            renderUniformBatchBanner();
            window.loadHistorial?.();
            showToast('Pedido de uniforme eliminado.');
        } catch (error) {
            const rawMsg = String(error?.message || '');
            const isPerm = error?.code === '42501' || /permission|policy|denied/i.test(rawMsg);
            if (errEl) {
                errEl.textContent = isPerm
                    ? 'Aplica la migración SQL 20261214_admin_eliminar_alumno_y_foto.sql en Supabase para habilitar el borrado de pedidos de uniforme.'
                    : (rawMsg || 'No se pudo eliminar el pedido.');
                errEl.hidden = false;
            }
        } finally {
            uniformDeleting = false;
            check.disabled = false;
            cancel.disabled = false;
            submit.disabled = !check.checked;
            submit.textContent = 'Sí, eliminar pedido';
        }
    });
}

window.loadUniformes = loadUniformes;

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initUniformesUi, { once: true });
} else {
    initUniformesUi();
}
