// Gestión de pedidos de uniformes y armado de lotes para proveedor (mínimo 6).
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
    pendiente: { label: 'Por pedir', short: 'Por pedir' },
    en_confeccion: { label: 'En taller', short: 'En taller' },
    entregado: { label: 'Entregado', short: 'Entregado' }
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
const uniformBatchSelectedIds = new Set();
const uniformFilters = { sede: '', color: 'all', status: 'all', payment: 'all', query: '' };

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

    const sizeLabel = document.querySelector('.uniform-size-label');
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

function updateUniformPaidUi() {
    const checkbox = document.getElementById('uniform-is-paid');
    const toggle = checkbox.closest('.uniform-paid-toggle');
    const isPaid = checkbox.checked;
    toggle.classList.toggle('is-paid', isPaid);
    document.getElementById('uniform-paid-label').textContent = isPaid ? 'Pagado' : 'Pendiente de pago';
    document.getElementById('uniform-paid-help').textContent = isPaid ? 'El pago ya fue recibido.' : 'Todavía no se recibió el dinero.';
}

function resetUniformForm({ focus = false } = {}) {
    const form = document.getElementById('uniform-form');
    if (!form) return;
    form.reset();
    uniformEditingOrder = null;
    uniformAmountManuallyEdited = false;
    document.getElementById('uniform-order-id').value = '';
    document.getElementById('uniform-form-title').textContent = 'Nuevo pedido';
    document.getElementById('uniform-cancel-edit').hidden = true;
    document.getElementById('uniform-save-button').innerHTML = `${adminIcon('save')} Guardar pedido`;
    document.getElementById('uniform-selected-student').hidden = true;
    document.getElementById('uniform-student-results').innerHTML = '';
    uniformSelectedStudent = null;

    const bothColorBtn = document.querySelector('[data-uniform-color="ambos"]');
    if (bothColorBtn) {
        bothColorBtn.hidden = false;
        bothColorBtn.disabled = false;
    }

    selectUniformColor('salmon_granate', false);
    selectUniformType('completo', true);
    selectUniformSize('');
    document.getElementById('uniform-is-paid').checked = false;
    updateUniformPaidUi();
    setUniformFormError();
    if (focus) {
        form.scrollIntoView({ behavior: 'smooth', block: 'start' });
        window.setTimeout(() => document.getElementById('uniform-student-search').focus(), 250);
    }
}

function renderUniformMetrics() {
    document.getElementById('uniform-metric-pending').textContent = uniformOrders.filter(order => order.status === 'pendiente').length;
    document.getElementById('uniform-metric-making').textContent = uniformOrders.filter(order => order.status === 'en_confeccion').length;
    document.getElementById('uniform-metric-delivered').textContent = uniformOrders.filter(order => order.status === 'entregado').length;
    document.getElementById('uniform-metric-unpaid').textContent = uniformOrders.filter(order => !order.is_paid).length;
}

function setUniformMobileView(view, { scroll = false } = {}) {
    const page = document.getElementById('page-uniformes');
    if (!page || !['form', 'list'].includes(view)) return;
    page.dataset.mobileView = view;
    document.querySelectorAll('[data-uniform-mobile-view]').forEach(button => {
        const selected = button.dataset.uniformMobileView === view;
        button.classList.toggle('is-active', selected);
        button.setAttribute('aria-pressed', String(selected));
    });
    if (scroll && window.matchMedia('(max-width: 700px)').matches) {
        document.querySelector('.uniform-mobile-tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
}

function getFilteredUniformOrders() {
    const normalized = normalizeAdminSearch(uniformFilters.query);
    const sedeFilter = normalizeAdminSearch(uniformFilters.sede);
    return uniformOrders.filter(order => {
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
        const matchesStatus = uniformFilters.status === 'all' || order.status === uniformFilters.status;
        const matchesPayment = uniformFilters.payment === 'all'
            || (uniformFilters.payment === 'paid' ? order.is_paid : !order.is_paid);
        return matchesText && matchesSede && matchesColor && matchesStatus && matchesPayment;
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
    return getFilteredUniformOrders().filter(order => order.status === 'pendiente');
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
            statusEl.textContent = 'No hay pedidos por pedir visibles para armar el lote.';
        } else if (!isReady) {
            statusEl.textContent = `${isManual ? 'Selección manual: ' : 'Pendientes visibles: '}faltan ${missing} ${missing === 1 ? 'prenda' : 'prendas'} para completar el lote mínimo de ${UNIFORM_BATCH_MIN}.`;
        } else {
            statusEl.textContent = `${isManual ? 'Selección manual: ' : ''}¡Lote listo para proveedor! (${count} prendas agrupadas por color y talla).`;
        }
    }

    const previewText = buildSupplierWhatsAppMessage(batchOrders);
    const previewEl = document.getElementById('uniform-supplier-preview');
    if (previewEl) {
        previewEl.value = previewText || 'Selecciona o registra al menos 1 pedido en estado "Por pedir" para generar el mensaje del proveedor.';
    }

    const copyBtn = document.getElementById('uniform-copy-supplier-btn');
    const waBtn = document.getElementById('uniform-wa-supplier-btn');
    const makeBtn = document.getElementById('uniform-mark-making-btn');
    if (copyBtn) copyBtn.disabled = count === 0;
    if (waBtn) waBtn.disabled = count === 0;
    if (makeBtn) {
        makeBtn.disabled = count === 0;
        makeBtn.textContent = count > 0 ? `Pasar ${count} a confección` : 'Pasar a confección';
    }
}

function renderUniformOrders() {
    const list = document.getElementById('uniform-orders-list');
    const count = document.getElementById('uniform-results-count');
    if (!list || !count) return;

    const orders = getFilteredUniformOrders();
    const isManual = uniformBatchSelectedIds.size > 0;
    const clearSelectionHtml = isManual
        ? ` <button type="button" class="uniform-clear-batch-btn" data-uniform-clear-batch>Limpiar selección de lote (${uniformBatchSelectedIds.size})</button>`
        : '';
    count.innerHTML = `${orders.length} ${orders.length === 1 ? 'pedido visible' : 'pedidos visibles'}${clearSelectionHtml}`;

    renderUniformBatchBanner();

    if (!uniformOrders.length) {
        list.innerHTML = `<div class="uniform-state"><span>${adminIcon('shirt')}</span><strong>Aún no hay pedidos</strong><p>Usa el formulario para registrar el primer uniforme.</p></div>`;
        return;
    }
    if (!orders.length) {
        list.innerHTML = '<div class="uniform-state"><strong>No hay resultados</strong><p>Prueba con otro nombre, DNI, sede o filtro.</p></div>';
        return;
    }

    list.innerHTML = orders.map(order => {
        const student = getUniformStudent(order.student_id) || {};
        const type = UNIFORM_TYPE_META[order.uniform_type] || UNIFORM_TYPE_META.completo;
        const color = UNIFORM_COLOR_META[order.color_variant] || UNIFORM_COLOR_META.salmon_granate;
        const status = UNIFORM_STATUS_META[order.status] || UNIFORM_STATUS_META.pendiente;
        const size = extractUniformSize(order);
        const cleanNote = stripUniformSizeFromNotes(order.notes);
        const notes = cleanNote ? `<p class="uniform-order-note">${escapeAdminHtml(cleanNote)}</p>` : '';
        const sedeLabel = getUniformSedeLabel(student.sede);
        const isPending = order.status === 'pendiente';
        const isChecked = isPending && uniformBatchSelectedIds.has(String(order.id));
        const batchMeta = order.supplier_batch_at ? ` · Lote ${uniformDate(order.supplier_batch_at)}` : '';

        return `<article class="uniform-order-card ${isChecked ? 'is-batch-selected' : ''}" data-uniform-order-card="${escapeAdminHtml(order.id)}">
          <header class="uniform-order-head">
            <div class="uniform-order-person">
              ${isPending ? `<label class="uniform-batch-check" title="Incluir en el lote del proveedor">
                <input type="checkbox" data-uniform-batch-check="${escapeAdminHtml(order.id)}" ${isChecked ? 'checked' : ''} aria-label="Incluir pedido de ${escapeAdminHtml(student.full_name || 'alumno')} en lote">
                <span>Lote</span>
              </label>` : ''}
              <span class="uniform-order-avatar">${escapeAdminHtml((student.full_name || '?').trim().charAt(0).toUpperCase())}</span>
              <div>
                <h3>${escapeAdminHtml(student.full_name || 'Alumno no disponible')}</h3>
                <p>DNI ${escapeAdminHtml(student.dni || 'no registrado')} · ${escapeAdminHtml(uniformDate(order.created_at))}${escapeAdminHtml(batchMeta)}</p>
              </div>
            </div>
            <div class="uniform-order-badges">
              <span class="uniform-pay-badge ${order.is_paid ? 'is-paid' : 'is-unpaid'}">${order.is_paid ? 'Pagado' : 'Falta pagar'}</span>
              <span class="uniform-order-status is-${escapeAdminHtml(order.status)}">${escapeAdminHtml(status.label)}</span>
            </div>
          </header>

          <div class="uniform-order-chips">
            <span class="uniform-chip uniform-chip--color"><i class="uniform-color-swatch ${color.swatch}"></i>${escapeAdminHtml(color.label)}</span>
            <span class="uniform-chip ${size ? 'uniform-chip--size' : 'uniform-chip--muted'}">${size ? `Talla ${escapeAdminHtml(size)}` : 'Sin talla'}</span>
            <span class="uniform-chip uniform-chip--sede">${escapeAdminHtml(sedeLabel)}</span>
          </div>

          <div class="uniform-order-details">
            <div><span>Prendas</span><strong>${escapeAdminHtml(type.label)}</strong><small>${escapeAdminHtml(type.detail)}</small></div>
            <div><span>Dorsal</span><strong>${escapeAdminHtml(uniformDorsalText(order))}</strong></div>
            <div><span>Monto</span><strong class="uniform-order-amount">${escapeAdminHtml(uniformMoney(order.amount))}</strong><small>${order.is_paid ? (order.paid_at ? `Pagado ${escapeAdminHtml(uniformDate(order.paid_at))}` : 'Pago confirmado') : 'Pendiente de cobro'}</small></div>
          </div>
          ${notes}
          <div class="uniform-order-workflow">
            <span>Estado del pedido</span>
            <div>
              ${Object.entries(UNIFORM_STATUS_META).map(([value, item]) => `<button type="button" data-uniform-set-status="${value}" data-order-id="${escapeAdminHtml(order.id)}" class="${order.status === value ? 'is-active' : ''}" aria-pressed="${order.status === value}">${escapeAdminHtml(item.short)}</button>`).join('')}
            </div>
          </div>
          <footer class="uniform-order-actions">
            <button class="uniform-payment-action ${order.is_paid ? 'is-paid' : ''}" type="button" data-uniform-toggle-paid="${escapeAdminHtml(order.id)}">${adminIcon(order.is_paid ? 'check' : 'cash')} ${order.is_paid ? 'Pagado' : 'Marcar pagado'}</button>
            <button class="uniform-edit-action" type="button" data-uniform-edit="${escapeAdminHtml(order.id)}">${adminIcon('edit')} Editar</button>
            <button class="uniform-profile-action" type="button" data-uniform-profile="${escapeAdminHtml(order.student_id)}">${adminIcon('user')} Ver perfil</button>
          </footer>
        </article>`;
    }).join('');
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
    document.getElementById('uniform-form-title').textContent = 'Editar pedido';
    document.getElementById('uniform-cancel-edit').hidden = false;
    document.getElementById('uniform-save-button').innerHTML = `${adminIcon('save')} Guardar cambios`;

    const bothColorBtn = document.querySelector('[data-uniform-color="ambos"]');
    if (bothColorBtn) {
        bothColorBtn.hidden = true;
        bothColorBtn.disabled = true;
    }

    selectUniformType(order.uniform_type, false);
    selectUniformColor(order.color_variant, false);
    selectUniformSize(extractUniformSize(order));
    document.getElementById('uniform-dorsal-name').value = order.dorsal_name || '';
    document.getElementById('uniform-dorsal-number').value = order.dorsal_number ?? '';
    document.getElementById('uniform-amount').value = Number(order.amount || 0).toFixed(2);
    document.getElementById('uniform-is-paid').checked = Boolean(order.is_paid);
    document.getElementById('uniform-notes').value = order.size ? (order.notes || '') : stripUniformSizeFromNotes(order.notes || '');
    updateUniformPaidUi();
    selectUniformStudent(order.student_id, true);
    setUniformMobileView('form', { scroll: true });
    setUniformFormError();
    document.getElementById('uniform-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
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
            ? { ...basePayload, color_variant: singleColor, amount }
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

        resetUniformForm();
        await loadUniformes();
        setUniformMobileView('list', { scroll: true });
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
        showToast('No hay pedidos pendientes seleccionados para pasar a confección.', 'error');
        return;
    }

    const confirmText = batchOrders.length < UNIFORM_BATCH_MIN
        ? `Solo hay ${batchOrders.length} ${batchOrders.length === 1 ? 'pedido' : 'prendas'} en el lote (el mínimo recomendado es ${UNIFORM_BATCH_MIN}). ¿Pasar de todos modos a "En taller"?`
        : `¿Confirmas pasar ${batchOrders.length} pedidos del lote a estado "En taller"?`;
    if (!window.confirm(confirmText)) return;

    const ids = batchOrders.map(order => order.id);
    const btn = document.getElementById('uniform-mark-making-btn');
    if (btn) btn.disabled = true;

    try {
        const nowIso = new Date().toISOString();
        let response = await window.supabaseClient
            .from('uniform_orders')
            .update({ status: 'en_confeccion', supplier_batch_at: nowIso })
            .in('id', ids)
            .select();

        let usedFallback = false;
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

function setUniformFilter(kind, value) {
    uniformFilters[kind] = value;
    const config = {
        color: { selector: '[data-uniform-color-filter]', dataKey: 'uniformColorFilter' },
        status: { selector: '[data-uniform-status-filter]', dataKey: 'uniformStatusFilter' },
        payment: { selector: '[data-uniform-payment-filter]', dataKey: 'uniformPaymentFilter' }
    }[kind];
    if (config) {
        document.querySelectorAll(config.selector).forEach(button => {
            const selected = button.dataset[config.dataKey] === value;
            button.classList.toggle('is-active', selected);
            button.setAttribute('aria-pressed', String(selected));
        });
    }
    renderUniformOrders();
}

function initUniformesUi() {
    if (uniformUiInitialized || !document.getElementById('uniform-form')) return;
    uniformUiInitialized = true;

    const form = document.getElementById('uniform-form');
    const studentSearch = document.getElementById('uniform-student-search');
    const orderList = document.getElementById('uniform-orders-list');
    const amountInput = document.getElementById('uniform-amount');

    form.addEventListener('submit', saveUniformOrder);
    amountInput?.addEventListener('input', () => {
        uniformAmountManuallyEdited = true;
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
    document.getElementById('uniform-is-paid').addEventListener('change', updateUniformPaidUi);
    document.getElementById('uniform-cancel-edit').addEventListener('click', () => resetUniformForm());
    document.getElementById('uniform-new-button').addEventListener('click', () => {
        setUniformMobileView('form', { scroll: true });
        resetUniformForm({ focus: true });
    });
    document.getElementById('uniform-refresh').addEventListener('click', loadUniformes);

    document.getElementById('uniform-copy-supplier-btn')?.addEventListener('click', copySupplierMessage);
    document.getElementById('uniform-wa-supplier-btn')?.addEventListener('click', sendSupplierWhatsApp);
    document.getElementById('uniform-toggle-preview-btn')?.addEventListener('click', toggleSupplierPreview);
    document.getElementById('uniform-mark-making-btn')?.addEventListener('click', markBatchAsMaking);

    document.getElementById('uniform-order-search').addEventListener('input', event => {
        uniformFilters.query = event.target.value;
        renderUniformOrders();
    });
    document.getElementById('uniform-filter-sede')?.addEventListener('change', event => {
        uniformFilters.sede = event.target.value;
        renderUniformOrders();
    });
    document.querySelectorAll('[data-uniform-color-filter]').forEach(button => button.addEventListener('click', () => setUniformFilter('color', button.dataset.uniformColorFilter)));
    document.querySelectorAll('[data-uniform-status-filter]').forEach(button => button.addEventListener('click', () => setUniformFilter('status', button.dataset.uniformStatusFilter)));
    document.querySelectorAll('[data-uniform-payment-filter]').forEach(button => button.addEventListener('click', () => setUniformFilter('payment', button.dataset.uniformPaymentFilter)));
    document.querySelectorAll('[data-uniform-mobile-view]').forEach(button => button.addEventListener('click', () => {
        setUniformMobileView(button.dataset.uniformMobileView);
        if (button.dataset.uniformMobileView === 'form' && !uniformEditingOrder) {
            window.setTimeout(() => document.getElementById('uniform-student-search')?.focus(), 80);
        }
    }));

    document.getElementById('uniform-results-count')?.addEventListener('click', event => {
        if (event.target.closest('[data-uniform-clear-batch]')) {
            uniformBatchSelectedIds.clear();
            renderUniformOrders();
        }
    });

    orderList.addEventListener('change', event => {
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

        const profileButton = event.target.closest('[data-uniform-profile]');
        if (profileButton) {
            openUniformStudentProfile(profileButton.dataset.uniformProfile);
        }
    });

    document.addEventListener('click', event => {
        if (!event.target.closest('.uniform-form-card') && !uniformSelectedStudent) {
            document.getElementById('uniform-student-results').innerHTML = '';
        }
    });

    resetUniformForm();
    setUniformMobileView('list');
}

window.loadUniformes = loadUniformes;

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initUniformesUi, { once: true });
} else {
    initUniformesUi();
}
