// Uniformes en tres pasos: registrado → pedido al proveedor → entregado al alumno.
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
    pendiente: { label: 'Registrado', empty: 'Nada por pedir' },
    en_confeccion: { label: 'Pedido', empty: 'Nada por entregar' },
    entregado: { label: 'Entregado', empty: 'Aún no hay entregas' }
};

let uniformStudents = [];
let uniformOrders = [];
let uniformSelectedStudent = null;
let uniformEditingOrder = null;
let uniformUiInitialized = false;
let uniformIsLoading = false;
let uniformAmountManuallyEdited = false;
let uniformMigrationNotice = '';
let uniformActivePanel = 'pendiente';
let uniformPanelManuallyChosen = false;
const uniformBatchSelectedIds = new Set();
const uniformFilters = { sede: '', unpaid: false, query: '' };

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
    document.getElementById('uniform-form-title').textContent = 'Registrar uniforme';
    document.getElementById('uniform-save-button').innerHTML = `${adminIcon('save')} Guardar`;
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
    const visibles = uniformOrders.filter(matchesUniformFilters);
    const poner = (id, status) => { document.getElementById(id).textContent = visibles.filter(order => order.status === status).length; };
    poner('uniform-metric-pending', 'pendiente');
    poner('uniform-metric-making', 'en_confeccion');
    poner('uniform-metric-delivered', 'entregado');

    const sedes = new Map();
    uniformOrders.forEach(order => {
        const sede = getUniformStudent(order.student_id)?.sede;
        if (sede) sedes.set(normalizeAdminSearch(sede), sede);
    });
    const chip = (valor, texto) => `<button type="button" data-uniform-sede="${escapeAdminHtml(valor)}" aria-pressed="${uniformFilters.sede === valor}">${escapeAdminHtml(texto)}</button>`;
    const caja = document.getElementById('uniform-chips');
    const foco = caja.contains(document.activeElement) ? document.activeElement.dataset.uniformSede ?? 'deben' : null;
    caja.innerHTML = chip('', 'Todas') + [...sedes].map(([clave, nombre]) => chip(clave, getUniformSedeLabel(nombre))).join('')
        + `<button type="button" data-uniform-unpaid aria-pressed="${uniformFilters.unpaid}">Falta pagar <b>${uniformOrders.filter(order => !order.is_paid).length}</b></button>`;
    if (foco !== null) [...caja.children].find(b => (b.dataset.uniformSede ?? 'deben') === foco)?.focus({ preventScroll: true });
}

function setUniformActivePanel(panel, { render = true, userInitiated = false } = {}) {
    if (!UNIFORM_STATUS_META[panel]) return;
    if (userInitiated) uniformPanelManuallyChosen = true;
    uniformActivePanel = panel;
    document.querySelectorAll('[data-uniform-panel]').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.uniformPanel === panel));
    });
    if (render) renderUniformOrders();
}


function matchesUniformFilters(order) {
    const student = getUniformStudent(order.student_id) || {};
    if (uniformFilters.unpaid && order.is_paid) return false;
    if (uniformFilters.sede && normalizeAdminSearch(student.sede) !== uniformFilters.sede) return false;
    const query = normalizeAdminSearch(uniformFilters.query);
    return !query || normalizeAdminSearch([
        student.full_name, student.dni, student.codigo_legacy,
        order.dorsal_name, order.dorsal_number, extractUniformSize(order),
        UNIFORM_TYPE_META[order.uniform_type]?.label, UNIFORM_COLOR_META[order.color_variant]?.label
    ].filter(value => value !== null && value !== undefined).join(' ')).includes(query);
}

function getFilteredUniformOrders() {
    return uniformOrders.filter(order => order.status === uniformActivePanel && matchesUniformFilters(order));
}

// Al buscar a un alumno se abre el paso donde está su uniforme.
function applyUniformFilters() {
    if (!getFilteredUniformOrders().length) {
        const otro = uniformOrders.find(matchesUniformFilters);
        if (otro) setUniformActivePanel(otro.status, { render: false, userInitiated: true });
    }
    renderUniformMetrics();
    renderUniformOrders();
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

// Lo marcado; si no hay nada marcado, todo lo registrado que se ve.
function getUniformBatchOrders() {
    pruneUniformBatchSelection();
    return uniformOrders.filter(order => order.status === 'pendiente'
        && (uniformBatchSelectedIds.size ? uniformBatchSelectedIds.has(String(order.id)) : matchesUniformFilters(order)));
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
    const barra = document.getElementById('uniform-pedir');
    const count = getUniformBatchOrders().length;
    const elegidos = uniformBatchSelectedIds.size;
    barra.hidden = uniformActivePanel !== 'pendiente' || !count;
    document.getElementById('uniform-pedir-boton').textContent = elegidos ? `Pedir ${elegidos} ${elegidos === 1 ? 'marcado' : 'marcados'}` : count === 1 ? 'Pedir 1 uniforme' : `Pedir los ${count}`;
    document.getElementById('uniform-pedir-ayuda').textContent = elegidos ? 'Solo irán los que marcaste.' : 'Marca algunos si no quieres pedir todos.';
    document.getElementById('uniform-desmarcar').hidden = !elegidos;
}

function renderUniformOrders() {
    const list = document.getElementById('uniform-orders-list');
    if (!list) return;
    renderUniformBatchBanner();
    const orders = getFilteredUniformOrders();
    if (!orders.length) {
        const filtrado = uniformFilters.query.trim() || uniformFilters.sede || uniformFilters.unpaid;
        list.innerHTML = `<div class="ux-empty"><strong>${filtrado ? 'Ninguno coincide aquí' : UNIFORM_STATUS_META[uniformActivePanel].empty}</strong>${filtrado ? '<button type="button" class="btn btn-outline" data-uniform-clear>Quitar filtros</button>' : ''}</div>`;
        return;
    }

    list.innerHTML = `<ul class="uni-lista">${orders.map(order => {
        const id = escapeAdminHtml(order.id);
        const student = getUniformStudent(order.student_id) || {};
        const name = escapeAdminHtml(student.full_name || 'Alumno no disponible');
        const color = UNIFORM_COLOR_META[order.color_variant] || UNIFORM_COLOR_META.salmon_granate;
        const type = UNIFORM_TYPE_META[order.uniform_type] || UNIFORM_TYPE_META.completo;
        const size = extractUniformSize(order);
        const note = stripUniformSizeFromNotes(order.notes);
        const checked = uniformBatchSelectedIds.has(String(order.id));
        const cuando = order.status === 'en_confeccion' && order.supplier_batch_at ? `Pedido el ${uniformDate(order.supplier_batch_at)}` : '';
        const datos = [type.label, uniformDorsalText(order) === 'No aplica' ? '' : uniformDorsalText(order), getUniformSedeLabel(student.sede), cuando].filter(Boolean).map(escapeAdminHtml).join(' · ');
        return `<li class="uni-fila ${checked ? 'elegida' : ''}" data-uniform-order-card="${id}">
          ${order.status === 'pendiente' ? `<label class="uni-marca"><input type="checkbox" data-uniform-batch-check="${id}" ${checked ? 'checked' : ''} aria-label="Marcar el uniforme de ${name}"></label>` : ''}
          <span class="uni-talla ${size || !type.requiresSize ? '' : 'falta'}"><small>Talla</small>${size ? escapeAdminHtml(size) : type.requiresSize ? '?' : '—'}</span>
          <div class="uni-datos">
            <button type="button" class="uni-nombre" data-uniform-profile="${escapeAdminHtml(order.student_id)}">${name}</button>
            <p><i class="uniform-color-swatch ${color.swatch}"></i>${escapeAdminHtml(color.label)}</p>
            <p>${datos}</p>
            ${note ? `<p class="uni-nota">${escapeAdminHtml(note)}</p>` : ''}
          </div>
          <div class="uni-acciones">
            ${order.is_paid ? `<span class="uni-pagado">${adminIcon('check')} Pagado</span>` : `<button type="button" class="uni-cobrar" data-uniform-pay="${id}">Cobrar ${escapeAdminHtml(uniformMoney(order.amount))}</button>`}
            ${order.status === 'en_confeccion' ? `<button type="button" class="uni-entregar" data-uniform-deliver="${id}">Entregar</button>` : ''}
            <button type="button" class="uni-editar" data-uniform-edit="${id}" aria-label="Editar el uniforme de ${name}">${adminIcon('edit')}</button>
          </div>
        </li>`;
    }).join('')}</ul>`;
}

function renderUniformSetupError(error) {
    document.getElementById('uniform-pedir').hidden = true;
    document.getElementById('uniform-orders-list').innerHTML = `<div class="ux-empty"><strong>No pudimos cargar los uniformes</strong><p>${escapeAdminHtml(uniformErrorMessage(error))}</p><button type="button" class="btn btn-outline" id="uniform-error-retry">Reintentar</button></div>`;
}

async function loadUniformes() {
    if (uniformIsLoading || !document.getElementById('page-uniformes')) return;
    initUniformesUi();
    uniformIsLoading = true;
    const list = document.getElementById('uniform-orders-list');
    if (list) list.innerHTML = '<div class="esq">Cargando…</div>';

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

        if (!uniformPanelManuallyChosen) {
            // Abre en el primer paso que tenga algo por hacer.
            const paso = Object.keys(UNIFORM_STATUS_META).find(status => uniformOrders.some(order => order.status === status));
            setUniformActivePanel(paso || 'pendiente', { render: false });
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
    document.getElementById('uniform-form-title').textContent = 'Editar uniforme';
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
            showToast('Uniforme actualizado.');
        } else if (isBothCreate) {
            showToast('2 uniformes registrados, uno de cada color.');
        } else {
            showToast('Uniforme registrado.');
        }

        const targetPanel = editingId ? editStatus : 'pendiente';
        closeUniformModal({ reset: true });
        setUniformActivePanel(targetPanel, { render: false, userInitiated: true });
        await loadUniformes();
    } catch (error) {
        console.error('Error guardando uniforme:', error);
        setUniformFormError(uniformErrorMessage(error));
    } finally {
        button.disabled = false;
        if (uniformEditingOrder) button.innerHTML = `${adminIcon('save')} Guardar cambios`;
        else button.innerHTML = `${adminIcon('save')} Guardar`;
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

async function copySupplierMessage(message, textarea) {
    try {
        if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(message);
        else {
            textarea.closest('details').open = true;
            textarea.select();
            document.execCommand('copy');
        }
        showToast('Mensaje copiado.');
    } catch (error) {
        console.error('Error copiando pedido:', error);
        textarea.closest('details').open = true;
        textarea.select();
        showToast('No se pudo copiar solo. Copia el mensaje de abajo.', 'error');
    }
}

// Una sola ventana para cada paso: nada avanza sin confirmarlo aquí.
function askUniform(html, onYes) {
    const dialog = document.getElementById('uniform-dialogo');
    dialog.innerHTML = `<form method="dialog">${html}</form>`;
    dialog.onclose = () => { if (dialog.returnValue === 'si') onYes(dialog.querySelector('form')); };
    dialog.returnValue = '';
    dialog.showModal();
    return dialog;
}

function askUniformBatch() {
    const orders = getUniformBatchOrders();
    if (!orders.length) return;
    const message = buildSupplierWhatsAppMessage(orders);
    const n = orders.length;
    const sinTalla = orders.filter(order => UNIFORM_TYPE_META[order.uniform_type]?.requiresSize && !extractUniformSize(order)).length;
    const dialog = askUniform(`<h2>Pedir ${n} ${n === 1 ? 'uniforme' : 'uniformes'}</h2>
      ${n < UNIFORM_BATCH_MIN ? `<p class="asis-alerta">El proveedor pide mínimo ${UNIFORM_BATCH_MIN}. ${n === 1 ? 'Va 1' : `Van ${n}`}.</p>` : ''}
      ${sinTalla ? `<p class="asis-alerta">${sinTalla === 1 ? 'A 1 le falta' : `A ${sinTalla} les falta`} la talla.</p>` : ''}
      <ul>${orders.map(order => `<li>${escapeAdminHtml(getUniformStudent(order.student_id)?.full_name || 'Alumno')}, talla ${escapeAdminHtml(extractUniformSize(order) || '?')}, ${escapeAdminHtml((UNIFORM_COLOR_META[order.color_variant] || UNIFORM_COLOR_META.salmon_granate).label.toLowerCase())}</li>`).join('')}</ul>
      <div class="uni-paso"><strong>1. Mándaselo al proveedor</strong>
        <div class="asis-botones"><button type="button" class="principal" data-wa>WhatsApp</button><button type="button" data-copiar>Copiar</button></div>
        <details><summary>Ver mensaje</summary><textarea rows="8" readonly aria-label="Mensaje para el proveedor">${escapeAdminHtml(message)}</textarea></details></div>
      <div class="uni-paso"><strong>2. ¿Ya lo pediste?</strong>
        <div class="asis-botones"><button value="no">Todavía no</button><button value="si" class="uni-si">Sí, ya está pedido</button></div></div>`,
    () => markBatchAsMaking(orders.map(order => order.id)));
    dialog.querySelector('[data-wa]').addEventListener('click', () => window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer'));
    dialog.querySelector('[data-copiar]').addEventListener('click', () => copySupplierMessage(message, dialog.querySelector('textarea')));
}

function askUniformStep(orderId, entregar) {
    const order = uniformOrders.find(item => String(item.id) === String(orderId));
    if (!order) return;
    const name = escapeAdminHtml(getUniformStudent(order.student_id)?.full_name || 'Alumno');
    const monto = escapeAdminHtml(uniformMoney(order.amount));
    askUniform(`<h2>${entregar ? '¿Ya se lo entregaste?' : `¿Ya pagó ${monto}?`}</h2>
      <p><strong>${name}</strong><br>${escapeAdminHtml((UNIFORM_COLOR_META[order.color_variant] || UNIFORM_COLOR_META.salmon_granate).label)}, talla ${escapeAdminHtml(extractUniformSize(order) || '?')}</p>
      ${entregar && !order.is_paid ? `<label class="asis-quitar"><input type="checkbox" name="pago"> También pagó ${monto}</label>` : ''}
      <div class="asis-botones"><button value="no">Cancelar</button><button value="si" class="principal">${entregar ? 'Sí, entregado' : 'Sí, pagó'}</button></div>`,
    form => updateUniformOrder(order.id, entregar
        ? { status: 'entregado', ...(form.elements.pago?.checked ? { is_paid: true } : {}) }
        : { is_paid: true }, entregar ? 'Uniforme entregado.' : 'Pago registrado.'));
}

async function markBatchAsMaking(ids) {
    const nowIso = new Date().toISOString();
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
        setUniformActivePanel('en_confeccion', { render: false, userInitiated: true });

        renderUniformMetrics();
        renderUniformOrders();
        if (usedFallback) {
            setUniformMigrationNotice('Falta ejecutar la migración SQL (20261210_mejoras_admin_completo.sql): se cambió el estado sin guardar fecha de lote proveedor.');
        }
        showToast(ids.length === 1 ? '1 uniforme pasó a Pedidos.' : `${ids.length} uniformes pasaron a Pedidos.`);
    } catch (error) {
        console.error('Error actualizando lote:', error);
        showToast(uniformErrorMessage(error), 'error');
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

    document.getElementById('uniform-pedir-boton').addEventListener('click', askUniformBatch);
    document.getElementById('uniform-desmarcar').addEventListener('click', () => {
        uniformBatchSelectedIds.clear();
        renderUniformOrders();
    });
    document.querySelectorAll('[data-uniform-panel]').forEach(button => {
        button.addEventListener('click', () => setUniformActivePanel(button.dataset.uniformPanel, { userInitiated: true }));
    });
    const buscar = document.getElementById('uniform-order-search');
    buscar.addEventListener('input', () => {
        uniformFilters.query = buscar.value;
        applyUniformFilters();
    });
    document.getElementById('uniform-chips').addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button) return;
        if ('uniformUnpaid' in button.dataset) uniformFilters.unpaid = !uniformFilters.unpaid;
        else uniformFilters.sede = button.dataset.uniformSede;
        applyUniformFilters();
    });

    orderList.addEventListener('change', event => {
        const check = event.target.closest('[data-uniform-batch-check]');
        if (!check) return;
        const id = check.dataset.uniformBatchCheck;
        if (check.checked) uniformBatchSelectedIds.add(id);
        else uniformBatchSelectedIds.delete(id);
        check.closest('.uni-fila').classList.toggle('elegida', check.checked);
        renderUniformBatchBanner();
    });

    orderList.addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button) return;
        const d = button.dataset;
        if (button.id === 'uniform-error-retry') loadUniformes();
        else if ('uniformClear' in d) {
            Object.assign(uniformFilters, { sede: '', unpaid: false, query: '' });
            buscar.value = '';
            applyUniformFilters();
        } else if (d.uniformDeliver) askUniformStep(d.uniformDeliver, true);
        else if (d.uniformPay) askUniformStep(d.uniformPay, false);
        else if (d.uniformEdit) startUniformEdit(d.uniformEdit);
        else if (d.uniformProfile) openUniformStudentProfile(d.uniformProfile);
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
