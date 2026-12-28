// Historial de movimientos reales y reenvío de boletas de matrícula / recibos por WhatsApp.
(() => {
  const SNAPSHOT_KEY = 'jr_admin_enrollment_snapshots_v1';
  const MAX_SNAPSHOTS = 40;
  const TZ = 'America/Lima';

  // Purga cualquier PII previa persistida en localStorage.
  try { localStorage.removeItem(SNAPSHOT_KEY); } catch {}

  const TYPE_META = {
    matricula: { label: 'Matrícula', badgeClass: 'is-matricula' },
    pago: { label: 'Pago', badgeClass: 'is-pago' },
    uniforme: { label: 'Uniforme', badgeClass: 'is-uniforme' },
    credito: { label: 'Créditos', badgeClass: 'is-credito' }
  };

  let historialItems = [];
  let historialFilter = 'todos';
  let historialQuery = '';
  let historialLoading = false;
  let historialUiInit = false;
  let boletaRequestToken = 0;
  let activeBoleta = null;

  function el(id) {
    return document.getElementById(id);
  }

  function esc(val) {
    return typeof escapeAdminHtml === 'function'
      ? escapeAdminHtml(val)
      : String(val ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
  }

  function norm(val) {
    return typeof normalizeAdminSearch === 'function'
      ? normalizeAdminSearch(val)
      : String(val ?? '').trim().toLowerCase();
  }

  function money(val) {
    return `S/ ${Number(val || 0).toFixed(2)}`;
  }

  function formatDateTimePe(iso) {
    if (!iso) return 'Sin fecha';
    try {
      return new Date(iso).toLocaleString('es-PE', {
        timeZone: TZ,
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return String(iso).slice(0, 16);
    }
  }

  function formatShortDate(iso) {
    if (!iso) return 'Por asignar';
    const raw = String(iso).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    const [y, m, d] = raw.split('-');
    return `${d}/${m}/${y}`;
  }

  function phoneForWa(phone) {
    const firstPhone = String(phone || '').split(/[,/;]/)[0];
    const digits = firstPhone.replace(/\D/g, '');
    if (digits.length < 9) return '';
    return digits.length === 9 ? `51${digits}` : digits;
  }

  function nextMonthDateFromIso(iso) {
    const raw = String(iso || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
    const [y, m] = raw.split('-').map(Number);
    return new Date(y, m, 1);
  }

  function isValidPhotoDataUrl(data) {
    return typeof data === 'string' &&
      data.length <= 250000 &&
      /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(data);
  }

  function readSnapshots() {
    try {
      const parsed = JSON.parse(sessionStorage.getItem(SNAPSHOT_KEY) || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function guardarSnapshotMatriculaHistorial(result) {
    if (!result || !result.studentId) return;
    try {
      const copy = { ...result };
      delete copy.photoDataUrl;
      const map = readSnapshots();
      map[String(result.studentId)] = copy;
      const entries = Object.entries(map)
        .sort((a, b) => String(b[1]?.createdAt || '').localeCompare(String(a[1]?.createdAt || '')))
        .slice(0, MAX_SNAPSHOTS);
      sessionStorage.setItem(SNAPSHOT_KEY, JSON.stringify(Object.fromEntries(entries)));
    } catch {
      /* Si sessionStorage está lleno o restringido, igual se reconstruye desde Supabase */
    }
  }
  window.guardarSnapshotMatriculaHistorial = guardarSnapshotMatriculaHistorial;

  function eliminarSnapshotMatriculaHistorial(studentId) {
    if (!studentId) return;
    try {
      const map = readSnapshots();
      const key = String(studentId);
      if (Object.prototype.hasOwnProperty.call(map, key)) {
        delete map[key];
        sessionStorage.setItem(SNAPSHOT_KEY, JSON.stringify(map));
      }
    } catch {}
  }
  window.eliminarSnapshotMatriculaHistorial = eliminarSnapshotMatriculaHistorial;

  function limpiarSnapshotsHistorial() {
    try { sessionStorage.removeItem(SNAPSHOT_KEY); } catch {}
    try { localStorage.removeItem(SNAPSHOT_KEY); } catch {}
  }
  window.limpiarSnapshotsHistorial = limpiarSnapshotsHistorial;

  async function safeSelect(queryPromise) {
    try {
      const res = await queryPromise;
      if (res?.error) return [];
      return Array.isArray(res?.data) ? res.data : [];
    } catch {
      return [];
    }
  }

  function updateFilterChips() {
    const counts = {
      todos: historialItems.length,
      matricula: historialItems.filter(i => i.type === 'matricula').length,
      pago: historialItems.filter(i => i.type === 'pago').length,
      uniforme: historialItems.filter(i => i.type === 'uniforme').length,
      credito: historialItems.filter(i => i.type === 'credito').length
    };
    document.querySelectorAll('[data-historial-filter]').forEach(btn => {
      const key = btn.dataset.historialFilter;
      const active = key === historialFilter;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
      const countEl = btn.querySelector('small');
      if (countEl && counts[key] != null) countEl.textContent = String(counts[key]);
    });
  }

  function renderHistorialItemCard(item) {
    const meta = TYPE_META[item.type] || TYPE_META.matricula;
    let actionsHtml = '';
    if (item.type === 'matricula') {
      actionsHtml = `
        <button type="button" class="btn btn-gold" data-historial-boleta="${esc(item.studentId)}">${adminIcon('message')} Reenviar boleta</button>
        <button type="button" class="btn btn-outline" data-historial-ficha="${esc(item.studentId)}">${adminIcon('user')} Ver ficha</button>`;
    } else if (item.type === 'pago') {
      actionsHtml = `
        ${item.studentId ? `<button type="button" class="btn btn-gold" data-historial-boleta="${esc(item.studentId)}" data-historial-payment-id="${esc(item.payment?.id || '')}">${adminIcon('message')} Reenviar boleta</button>` : ''}
        ${item.studentId ? `<button type="button" class="btn btn-outline" data-historial-ficha="${esc(item.studentId)}">${adminIcon('user')} Ver ficha</button>` : ''}`;
    } else if (item.type === 'uniforme') {
      actionsHtml = `
        <button type="button" class="btn btn-outline" data-historial-goto="uniformes">${adminIcon('shirt')} Ir a Uniformes</button>
        ${item.studentId ? `<button type="button" class="btn btn-outline" data-historial-ficha="${esc(item.studentId)}">${adminIcon('user')} Ver ficha</button>` : ''}`;
    } else if (item.studentId) {
      actionsHtml = `<button type="button" class="btn btn-outline" data-historial-ficha="${esc(item.studentId)}">${adminIcon('user')} Ver ficha</button>`;
    }

    return `
      <article class="historial-item ${meta.badgeClass}">
        <div class="historial-item-main">
          <header class="historial-item-head">
            <span class="historial-type-badge ${meta.badgeClass}">${esc(meta.label)}</span>
            <span class="historial-date">${esc(formatDateTimePe(item.createdAt))}</span>
          </header>
          <h3 class="historial-item-title">${esc(item.title)}</h3>
          <p class="historial-item-subtitle">${esc(item.subtitle)}</p>
          ${item.extra ? `<p class="historial-item-extra">${esc(item.extra)}</p>` : ''}
        </div>
        <div class="historial-item-actions">${actionsHtml}</div>
      </article>`;
  }

  function renderHistorialTableRow(item) {
    const meta = TYPE_META[item.type] || TYPE_META.matricula;
    const pillMap = {
      matricula: 'jr-pill--info',
      pago: 'jr-pill--ok',
      uniforme: 'jr-pill--danger',
      credito: 'jr-pill--warn'
    };
    const pillClass = pillMap[item.type] || 'jr-pill--neutral';

    let actionsHtml = '';
    if (item.type === 'matricula') {
      actionsHtml = `
        <button type="button" class="jr-tbtn jr-tbtn--gold" data-historial-boleta="${esc(item.studentId)}">${adminIcon('message')}<span>Reenviar boleta</span></button>
        <button type="button" class="jr-tbtn jr-tbtn--outline" data-historial-ficha="${esc(item.studentId)}">${adminIcon('user')}<span>Ver ficha</span></button>`;
    } else if (item.type === 'pago') {
      actionsHtml = `
        ${item.studentId ? `<button type="button" class="jr-tbtn jr-tbtn--gold" data-historial-boleta="${esc(item.studentId)}" data-historial-payment-id="${esc(item.payment?.id || '')}">${adminIcon('message')}<span>Reenviar boleta</span></button>` : ''}
        ${item.studentId ? `<button type="button" class="jr-tbtn jr-tbtn--outline" data-historial-ficha="${esc(item.studentId)}">${adminIcon('user')}<span>Ver ficha</span></button>` : ''}`;
    } else if (item.type === 'uniforme') {
      actionsHtml = `
        <button type="button" class="jr-tbtn jr-tbtn--outline" data-historial-goto="uniformes">${adminIcon('shirt')}<span>Uniformes</span></button>
        ${item.studentId ? `<button type="button" class="jr-tbtn jr-tbtn--outline" data-historial-ficha="${esc(item.studentId)}">${adminIcon('user')}<span>Ver ficha</span></button>` : ''}`;
    } else if (item.studentId) {
      actionsHtml = `<button type="button" class="jr-tbtn jr-tbtn--outline" data-historial-ficha="${esc(item.studentId)}">${adminIcon('user')}<span>Ver ficha</span></button>`;
    }

    return `
      <tr>
        <td><span class="jr-pill ${pillClass}">${esc(meta.label)}</span></td>
        <td><small class="jr-cell-sub" style="white-space:nowrap">${esc(formatDateTimePe(item.createdAt))}</small></td>
        <td><strong>${esc(item.title)}</strong></td>
        <td>
          <div class="jr-cell-stack">
            <span style="font-size:.82rem;color:#334155">${esc(item.subtitle)}</span>
            ${item.extra ? `<small class="jr-cell-sub">${esc(item.extra)}</small>` : ''}
          </div>
        </td>
        <td class="is-right"><div class="jr-table-actions">${actionsHtml}</div></td>
      </tr>`;
  }

  function renderDashHistorial() {
    const dashList = el('dash-historial-list');
    if (!dashList) return;
    const recent = historialItems.slice(0, 5);
    if (!recent.length) {
      dashList.innerHTML = '<div class="dash-empty-note">Sin movimientos registrados todavía.</div>';
      return;
    }
    dashList.innerHTML = recent.map(item => {
      const meta = TYPE_META[item.type] || TYPE_META.matricula;
      const attr = item.studentId ? `data-historial-ficha="${esc(item.studentId)}"` : 'disabled';
      return `<button type="button" class="dash-mov" ${attr}>
        <span class="dash-mov-tipo">${esc(meta.label)}</span>
        <strong>${esc(item.title)}</strong>
        <small>${esc(formatDateTimePe(item.createdAt))}</small>
      </button>`;
    }).join('');
  }

  function renderHistorial() {
    renderDashHistorial();
    const list = el('historial-list');
    const countEl = el('historial-count');
    if (!list) return;

    updateFilterChips();
    const q = norm(historialQuery);
    const filtered = historialItems.filter(item => {
      if (historialFilter !== 'todos' && item.type !== historialFilter) return false;
      if (!q) return true;
      return norm(item.searchBlob).includes(q);
    });

    if (countEl) {
      countEl.textContent = `${filtered.length} ${filtered.length === 1 ? 'movimiento' : 'movimientos'}`;
    }

    if (!filtered.length) {
      list.innerHTML = `<div class="historial-empty"><strong>${q ? 'No hay movimientos con esa búsqueda' : 'Sin movimientos registrados todavía'}</strong><p>${q ? 'Prueba limpiando el buscador o cambiando el filtro.' : 'Cuando registres matrículas, pagos, uniformes o créditos aparecerán aquí.'}</p></div>`;
      return;
    }

    list.innerHTML = `
      <div class="jr-table-wrap">
        <table class="jr-table jr-table--md" aria-label="Historial de movimientos">
          <thead>
            <tr>
              <th>Tipo</th>
              <th>Fecha</th>
              <th>Movimiento</th>
              <th>Detalle</th>
              <th class="is-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.map(renderHistorialTableRow).join('')}
          </tbody>
        </table>
      </div>`;
  }

  async function loadHistorial() {
    initHistorialUi();
    if (historialLoading || !window.supabaseClient) return;
    historialLoading = true;
    const list = el('historial-list');
    if (list && !historialItems.length) {
      list.innerHTML = '<div class="historial-empty"><strong>Cargando movimientos…</strong></div>';
    }

    try {
      const client = window.supabaseClient;
      const [students, payments, uniforms, credits] = await Promise.all([
        safeSelect(client.from('students').select('id, full_name, dni, parent_name, parent_phone, sede, grupo, horario, enrollment_amount, tarifa_mensual, valid_until, created_at').order('created_at', { ascending: false }).limit(80)),
        safeSelect(client.from('mensualidades').select('id, student_id, monto, metodo_pago, fecha_inicio, fecha_vencimiento, created_at').order('created_at', { ascending: false }).limit(80)),
        safeSelect(client.from('uniform_orders').select('id, student_id, uniform_type, color_variant, size, dorsal_name, dorsal_number, amount, is_paid, status, created_at').order('created_at', { ascending: false }).limit(60)),
        safeSelect(client.from('credit_movements').select('id, student_id, delta, movement_type, concept, balance_after, created_at').order('created_at', { ascending: false }).limit(50))
      ]);

      const studentsById = new Map();
      const cache = typeof window.getAlumnosCache === 'function' ? window.getAlumnosCache() : [];
      if (Array.isArray(cache)) {
        cache.forEach(s => { if (s?.id) studentsById.set(s.id, s); });
      }
      students.forEach(s => { if (s?.id) studentsById.set(s.id, { ...(studentsById.get(s.id) || {}), ...s }); });

      const missingIds = [...new Set([
        ...payments.map(p => p.student_id),
        ...uniforms.map(u => u.student_id),
        ...credits.map(c => c.student_id)
      ].filter(id => id && !studentsById.has(id)))];

      if (missingIds.length) {
        const extraStudents = await safeSelect(
          client.from('students').select('id, full_name, dni, parent_name, parent_phone, sede, grupo').in('id', missingIds)
        );
        extraStudents.forEach(s => { if (s?.id) studentsById.set(s.id, s); });
      }

      const items = [];

      students.forEach(s => {
        const sedeLabel = (window.adminSedes?.getAlias?.(s.sede) || s.sede || 'Sin sede');
        const grupoTxt = s.grupo ? ` · Grupo ${s.grupo}` : '';
        const parentTxt = s.parent_name ? `Apoderado: ${s.parent_name}${s.parent_phone ? ` (${s.parent_phone})` : ''}` : (s.parent_phone ? `WhatsApp: ${s.parent_phone}` : 'Sin celular registrado');
        items.push({
          type: 'matricula',
          studentId: s.id,
          createdAt: s.created_at,
          title: `Matrícula: ${s.full_name || 'Alumno'}`,
          subtitle: `${sedeLabel}${grupoTxt} · ${parentTxt}`,
          extra: `Vigencia hasta ${formatShortDate(s.valid_until)}${s.enrollment_amount != null ? ` · Matrícula ${money(s.enrollment_amount)}` : ''}`,
          hasPhone: Boolean(phoneForWa(s.parent_phone)),
          searchBlob: `matricula ${s.full_name || ''} ${s.dni || ''} ${s.parent_name || ''} ${s.parent_phone || ''} ${sedeLabel} ${s.grupo || ''}`
        });
      });

      payments.forEach(p => {
        const st = studentsById.get(p.student_id) || {};
        const name = st.full_name || 'Alumno eliminado';
        const hasPhone = Boolean(phoneForWa(st.parent_phone));
        items.push({
          type: 'pago',
          studentId: p.student_id,
          createdAt: p.created_at,
          title: `Pago ${money(p.monto)} · ${name}`,
          subtitle: `Método: ${p.metodo_pago || 'Efectivo'} · Cobertura hasta ${formatShortDate(p.fecha_vencimiento)}`,
          extra: st.parent_phone ? `WhatsApp apoderado: ${st.parent_phone}` : '',
          hasPhone,
          payment: p,
          student: st,
          searchBlob: `pago ${name} ${st.dni || ''} ${p.metodo_pago || ''} ${p.monto || ''} ${st.sede || ''}`
        });
      });

      uniforms.forEach(u => {
        const st = studentsById.get(u.student_id) || {};
        const name = st.full_name || 'Alumno eliminado';
        const colorLabel = u.color_variant === 'rojo_azul' ? 'Rojo y azul' : 'Salmón y granate';
        items.push({
          type: 'uniforme',
          studentId: u.student_id,
          createdAt: u.created_at,
          title: `Uniforme ${u.uniform_type || 'completo'} · ${name}`,
          subtitle: `${colorLabel}${u.size ? ` · Talla ${u.size}` : ''}${u.dorsal_number != null ? ` · Dorsal #${u.dorsal_number}` : ''} · ${money(u.amount)}`,
          extra: `${u.is_paid ? 'Pagado' : 'Pendiente de pago'} · Etapa: ${u.status || 'pendiente'}`,
          searchBlob: `uniforme ${name} ${colorLabel} ${u.size || ''} ${u.dorsal_name || ''} ${u.status || ''}`
        });
      });

      credits.forEach(c => {
        const st = studentsById.get(c.student_id) || {};
        const name = st.full_name || 'Alumno eliminado';
        const sign = c.delta > 0 ? `+${c.delta}` : String(c.delta);
        items.push({
          type: 'credito',
          studentId: c.student_id,
          createdAt: c.created_at,
          title: `Créditos (${sign}) · ${name}`,
          subtitle: c.concept || 'Movimiento en caja',
          extra: c.balance_after != null ? `Saldo después del movimiento: ${c.balance_after} cr.` : '',
          searchBlob: `credito batido ${name} ${c.concept || ''} ${c.movement_type || ''}`
        });
      });

      items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      historialItems = items;
      renderHistorial();
    } catch (err) {
      console.error('Error cargando historial:', err);
      if (list) {
        list.innerHTML = '<div class="historial-empty"><strong>No se pudo cargar el historial</strong><p>Verifica tu conexión y vuelve a intentar.</p></div>';
      }
      const dashList = el('dash-historial-list');
      if (dashList) {
        dashList.innerHTML = '<div class="dash-empty-note">No se pudo cargar el historial reciente.</div>';
      }
    } finally {
      historialLoading = false;
    }
  }
  window.loadHistorial = loadHistorial;

  function buildBoletaResultFromDb(student, code, payments, uniforms, debts, photoDataUrl, snapshot, selectedPayment = null) {
    const portalLink = new URL('../portal/', window.location.href);
    portalLink.searchParams.set(code ? 'code' : 'dni', code || student.dni || student.id);
    const portalUrl = portalLink.href;

    const hasCreatedAt = Boolean(student.created_at);
    const createdMs = hasCreatedAt ? new Date(student.created_at).getTime() : Date.now();
    const initialUniforms = uniforms.filter(u => !u.created_at || Math.abs(new Date(u.created_at).getTime() - createdMs) <= 86400000);
    const uniSource = initialUniforms.length ? initialUniforms : [];
    const firstPay = payments[0] || null;
    const selectedPayMs = selectedPayment?.created_at ? new Date(selectedPayment.created_at).getTime() : NaN;
    const isOver24hSinceEnrollment = hasCreatedAt
      && Number.isFinite(createdMs)
      && Number.isFinite(selectedPayMs)
      && (selectedPayMs - createdMs) > 86400000;
    const isLaterPayment = Boolean(
      selectedPayment && (
        !firstPay ||
        String(selectedPayment.id) !== String(firstPay.id) ||
        (Number(student.enrollment_amount || 0) === 0 && isOver24hSinceEnrollment)
      )
    );
    const firstDebt = debts[0] || null;

    let result;
    if (snapshot && !isLaterPayment) {
      result = {
        ...snapshot,
        studentId: student.id,
        codigoQr: code || snapshot.codigoQr || student.id,
        portalUrl,
        nombre: student.full_name || snapshot.nombre,
        firstNames: student.first_names || snapshot.firstNames,
        lastNames: student.last_names || snapshot.lastNames,
        dni: student.dni || '',
        fechaNacimiento: student.fecha_nacimiento || null,
        apoderado: student.parent_name || '',
        telefono: student.parent_phone || '',
        telefonoAlternativo: student.parent_phone_secondary || '',
        observacion: student.notes || '',
        sede: student.sede || '',
        sedeAlias: window.adminSedes?.getAlias?.(student.sede) || snapshot.sedeAlias || '',
        categoria: student.categoria || '',
        horario: student.horario || '',
        turno: student.turno || '',
        grupo: student.grupo || '',
        photoDataUrl: photoDataUrl || ''
      };
    } else if (isLaterPayment) {
      const paidAmount = Number(selectedPayment.monto || 0);
      const trainingGroup = window.inscripcionCatalogo?.findGroup?.(student.sede, student.grupo, student.horario) || null;
      const vencIso = selectedPayment.fecha_vencimiento || student.valid_until || '';
      const now = new Date();
      const mesSig = nextMonthDateFromIso(vencIso) || new Date(now.getFullYear(), now.getMonth() + 1, 1);
      let mesSiguiente = new Intl.DateTimeFormat('es-PE', { month: 'long', year: 'numeric' }).format(mesSig);
      mesSiguiente = mesSiguiente.charAt(0).toUpperCase() + mesSiguiente.slice(1);

      result = {
        isReceipt: true,
        studentId: student.id,
        codigoQr: code || student.id,
        promotion: null,
        trainingGroup,
        portalUrl,
        nombre: student.full_name || 'Alumno',
        firstNames: student.first_names || '',
        lastNames: student.last_names || '',
        dni: student.dni || '',
        fechaNacimiento: student.fecha_nacimiento || null,
        apoderado: student.parent_name || '',
        telefono: student.parent_phone || '',
        telefonoAlternativo: student.parent_phone_secondary || '',
        observacion: student.notes || '',
        sede: student.sede || '',
        sedeAlias: window.adminSedes?.getAlias?.(student.sede) || '',
        categoria: student.categoria || '',
        horario: student.horario || '',
        turno: student.turno || '',
        grupo: student.grupo || '',
        uniforme: { quiere: false },
        pagoMat: 0,
        pagoPrimerMes: paidAmount,
        pagoUni: 0,
        pagoMesRegular: student.tarifa_mensual != null ? Number(student.tarifa_mensual) : 80,
        totalEsperado: paidAmount,
        pagadoHoy: paidAmount,
        saldoPendiente: 0,
        deudaNota: '',
        totalPagado: paidAmount,
        metodo: selectedPayment.metodo_pago || 'Efectivo',
        fechaInicio: selectedPayment.fecha_inicio || String(selectedPayment.created_at || '').slice(0, 10),
        fechaVencimiento: vencIso,
        mesSiguiente,
        createdAt: selectedPayment.created_at || new Date().toISOString(),
        photoDataUrl: photoDataUrl || ''
      };
    } else {
      const promo = student.enrollment_plan && typeof student.enrollment_plan === 'object' ? student.enrollment_plan : null;
      const pagoMat = Number(student.enrollment_amount || 0);
      const pagoUni = uniSource.reduce((acc, u) => acc + Number(u.amount || 0), 0);
      const colors = [...new Set(uniSource.map(u => u.color_variant).filter(Boolean))];
      const uniColor = colors.length >= 2 ? 'ambos' : (colors[0] || 'salmon_granate');
      const firstUni = uniSource[0] || null;

      const activePay = selectedPayment || firstPay;
      const activePayMonto = activePay ? Number(activePay.monto || 0) : 0;
      const paidNow = firstDebt
        ? (firstDebt.paid_amount != null ? Math.max(activePayMonto, Number(firstDebt.paid_amount || 0)) : activePayMonto)
        : activePayMonto;
      const saldo = firstDebt
        ? Math.max(0, Number(firstDebt.remaining_amount ?? (Number(firstDebt.total_amount || 0) - paidNow)))
        : 0;
      const totalExpected = firstDebt
        ? Math.max(paidNow + saldo, Number(firstDebt.total_amount || 0))
        : paidNow;
      const pagoPrimerMes = promo
        ? Number(promo.amount || Math.max(0, totalExpected - pagoMat - pagoUni))
        : Math.max(0, totalExpected - pagoMat - pagoUni);

      const baseDate = student.created_at ? new Date(student.created_at) : new Date();
      const mesSig = promo
        ? (nextMonthDateFromIso(promo.training_until) || new Date(2027, 2, 1))
        : new Date(baseDate.getFullYear(), baseDate.getMonth() + 1, 1);
      let mesSiguiente = new Intl.DateTimeFormat('es-PE', { month: 'long', year: 'numeric' }).format(mesSig);
      mesSiguiente = mesSiguiente.charAt(0).toUpperCase() + mesSiguiente.slice(1);

      const trainingGroup = window.inscripcionCatalogo?.findGroup?.(student.sede, student.grupo, student.horario) || null;
      result = {
        studentId: student.id,
        codigoQr: code || student.id,
        promotion: promo,
        trainingGroup,
        portalUrl,
        nombre: student.full_name || 'Alumno',
        firstNames: student.first_names || '',
        lastNames: student.last_names || '',
        dni: student.dni || '',
        fechaNacimiento: student.fecha_nacimiento || null,
        apoderado: student.parent_name || '',
        telefono: student.parent_phone || '',
        telefonoAlternativo: student.parent_phone_secondary || '',
        observacion: student.notes || '',
        sede: student.sede || '',
        sedeAlias: window.adminSedes?.getAlias?.(student.sede) || '',
        categoria: student.categoria || '',
        horario: student.horario || '',
        turno: student.turno || '',
        grupo: student.grupo || '',
        uniforme: {
          quiere: uniSource.length > 0,
          tipo: firstUni?.uniform_type || 'completo',
          color: uniColor,
          talla: firstUni?.size || null,
          nombre: firstUni?.dorsal_name || null,
          numero: firstUni?.dorsal_number ?? null,
          monto: pagoUni
        },
        pagoMat,
        pagoPrimerMes,
        pagoUni,
        pagoMesRegular: student.tarifa_mensual != null ? Number(student.tarifa_mensual) : 80,
        totalEsperado: totalExpected,
        pagadoHoy: paidNow,
        saldoPendiente: saldo,
        deudaNota: firstDebt?.notes || '',
        totalPagado: paidNow,
        metodo: activePay?.metodo_pago || 'Efectivo',
        fechaInicio: activePay?.fecha_inicio || String(student.created_at || '').slice(0, 10),
        fechaVencimiento: activePay?.fecha_vencimiento || student.valid_until || '',
        mesSiguiente,
        createdAt: student.created_at || new Date().toISOString(),
        photoDataUrl: photoDataUrl || ''
      };
    }

    const waNum = phoneForWa(student.parent_phone);
    const shareText = window.inscripcionBoleta?.buildWhatsAppText?.(result) || `Hola, te compartimos la boleta de matrícula de *${result.nombre}* en *JR Stars*.\n*Portal del Jugador:* ${portalUrl}`;
    result.whatsappText = shareText;
    result.whatsappUrl = waNum ? `https://api.whatsapp.com/send?phone=${waNum}&text=${encodeURIComponent(shareText)}` : '';
    return result;
  }

  async function openHistorialBoleta(studentId, paymentId = '') {
    const dialog = el('historial-boleta-modal');
    const loadingEl = el('historial-boleta-loading');
    const errEl = el('historial-boleta-error');
    const bodyEl = el('historial-boleta-body');
    const imgEl = el('historial-boleta-img');
    const metaEl = el('historial-boleta-meta');
    const waEl = el('historial-boleta-wa');
    const shareEl = el('historial-boleta-share');
    const noPhoneEl = el('historial-boleta-no-phone');
    const editPhoneBtn = el('historial-boleta-edit-phone');
    const hintEl = el('historial-boleta-hint');
    if (!dialog || !studentId) return;

    const token = ++boletaRequestToken;
    activeBoleta = null;
    if (loadingEl) loadingEl.hidden = false;
    if (errEl) errEl.hidden = true;
    if (bodyEl) bodyEl.hidden = true;
    if (imgEl) imgEl.removeAttribute('src');
    if (!dialog.open && typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');

    try {
      const client = window.supabaseClient;
      const cachedPhoto = window._alumnosFotosMap instanceof Map ? window._alumnosFotosMap.get(studentId) : '';
      const [studentRes, credRows, payRows, selectedPayRes, uniRows, debtRows, rpcPhoto] = await Promise.all([
        client.from('students').select('*').eq('id', studentId).maybeSingle(),
        safeSelect(client.from('credentials').select('code').eq('student_id', studentId).eq('is_active', true).limit(1)),
        safeSelect(client.from('mensualidades').select('*').eq('student_id', studentId).order('created_at', { ascending: true }).limit(1)),
        paymentId
          ? client.from('mensualidades').select('*').eq('id', paymentId).maybeSingle().then(r => (r?.error ? null : r?.data || null), () => null)
          : Promise.resolve(null),
        safeSelect(client.from('uniform_orders').select('*').eq('student_id', studentId).order('created_at', { ascending: true }).limit(5)),
        safeSelect(client.from('student_debts').select('*').eq('student_id', studentId).eq('source', 'inscripcion').order('created_at', { ascending: true }).limit(2)),
        cachedPhoto ? Promise.resolve(cachedPhoto) : client.rpc('admin_foto_alumno', { p_student_id: studentId }).then(r => (r.error ? '' : r.data), () => '')
      ]);

      if (token !== boletaRequestToken) return;
      if (studentRes.error || !studentRes.data) {
        throw studentRes.error || new Error('No se encontró la ficha del alumno.');
      }

      const student = studentRes.data;
      const code = credRows[0]?.code || student.id;
      const photoDataUrl = isValidPhotoDataUrl(rpcPhoto) ? rpcPhoto : '';
      const snapshot = readSnapshots()[String(studentId)] || null;
      const selectedPay = selectedPayRes && (!selectedPayRes.student_id || String(selectedPayRes.student_id) === String(studentId))
        ? selectedPayRes
        : (paymentId ? (payRows.find(p => String(p.id) === String(paymentId)) || null) : null);
      const result = buildBoletaResultFromDb(student, code, payRows, uniRows, debtRows, photoDataUrl, snapshot, selectedPay);

      const boleta = await window.inscripcionBoleta?.generate?.(result);
      if (token !== boletaRequestToken) return;
      if (!boleta?.dataUrl) {
        throw new Error('No se pudo generar la imagen de la boleta.');
      }
      activeBoleta = boleta;

      if (el('historial-boleta-title')) {
        el('historial-boleta-title').textContent = `${result.isReceipt ? 'Constancia de pago' : 'Boleta'} · ${student.full_name || 'Alumno'}`;
      }
      if (metaEl) {
        metaEl.innerHTML = `
          <div><span>Alumno</span><strong>${esc(student.full_name || 'Alumno')}</strong></div>
          <div><span>WhatsApp apoderado</span><strong>${esc(student.parent_phone || 'No registrado')}</strong></div>
          <div><span>Pagado / Saldo</span><strong>${esc(money(result.pagadoHoy))}${result.saldoPendiente > 0 ? ` · Saldo ${esc(money(result.saldoPendiente))}` : ''}</strong></div>`;
      }
      if (imgEl) imgEl.src = boleta.dataUrl;

      const waNum = phoneForWa(student.parent_phone);
      if (waEl && noPhoneEl) {
        if (waNum) {
          waEl.href = `https://api.whatsapp.com/send?phone=${waNum}&text=${encodeURIComponent(boleta.shareText || result.whatsappText)}`;
          waEl.hidden = false;
          noPhoneEl.hidden = true;
        } else {
          waEl.href = '#';
          waEl.hidden = true;
          noPhoneEl.hidden = false;
        }
      }
      if (editPhoneBtn) {
        editPhoneBtn.onclick = () => {
          dialog.close();
          if (typeof window.abrirModalEdicion === 'function') window.abrirModalEdicion(student.id);
        };
      }
      if (shareEl) shareEl.hidden = !window.inscripcionBoleta?.canShareFile?.(activeBoleta);
      if (hintEl) hintEl.textContent = 'Al tocar el botón verde se copia la imagen al portapapeles y se abre el chat listo para pegar (Ctrl+V).';

      if (loadingEl) loadingEl.hidden = true;
      if (bodyEl) bodyEl.hidden = false;
    } catch (err) {
      if (token !== boletaRequestToken) return;
      if (loadingEl) loadingEl.hidden = true;
      if (errEl) {
        errEl.textContent = err?.message || 'No se pudo generar la boleta de matrícula.';
        errEl.hidden = false;
      }
    }
  }
  window.abrirBoletaMatriculaHistorial = openHistorialBoleta;

  function initHistorialUi() {
    if (historialUiInit) return;
    historialUiInit = true;

    el('historial-refresh')?.addEventListener('click', loadHistorial);
    el('historial-search')?.addEventListener('input', (e) => {
      historialQuery = e.target.value;
      renderHistorial();
    });
    document.querySelectorAll('[data-historial-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        historialFilter = btn.dataset.historialFilter || 'todos';
        renderHistorial();
      });
    });

    const handleHistorialListClick = (e) => {
      const boletaBtn = e.target.closest('[data-historial-boleta]');
      if (boletaBtn) {
        return openHistorialBoleta(
          boletaBtn.dataset.historialBoleta,
          boletaBtn.dataset.historialPaymentId || ''
        );
      }

      const fichaBtn = e.target.closest('[data-historial-ficha]');
      if (fichaBtn && typeof window.adminAlumnoUI?.abrir === 'function') {
        return window.adminAlumnoUI.abrir(fichaBtn.dataset.historialFicha);
      }

      const gotoBtn = e.target.closest('[data-historial-goto]');
      if (gotoBtn && typeof window.goTo === 'function') {
        window.goTo(gotoBtn.dataset.historialGoto);
      }
    };

    el('historial-list')?.addEventListener('click', handleHistorialListClick);
    el('dash-historial-list')?.addEventListener('click', handleHistorialListClick);

    const modal = el('historial-boleta-modal');
    const closeModal = () => {
      boletaRequestToken += 1;
      activeBoleta = null;
      if (modal?.open && typeof modal.close === 'function') modal.close();
      else modal?.removeAttribute('open');
    };
    modal?.addEventListener('close', () => {
      boletaRequestToken += 1;
      activeBoleta = null;
    });
    el('historial-boleta-close')?.addEventListener('click', closeModal);
    el('historial-boleta-close-footer')?.addEventListener('click', closeModal);
    modal?.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });

    el('historial-boleta-wa')?.addEventListener('click', async (e) => {
      e.preventDefault();
      const href = el('historial-boleta-wa')?.getAttribute('href');
      if (!href || href === '#' || !activeBoleta) return;
      const target = activeBoleta;
      let copied = false;
      try { copied = Boolean(await window.inscripcionBoleta?.copyImage?.(target)); } catch {}
      if (!copied) window.inscripcionBoleta?.download?.(target);
      if (typeof window.openExternalUrl === 'function') window.openExternalUrl(href);
      else window.open(href, '_blank', 'noopener,noreferrer');
      showToast(copied ? 'Imagen copiada. Pégala (Ctrl+V) en WhatsApp y envía.' : 'Boleta descargada. Adjúntala en el chat del apoderado.');
    });

    el('historial-boleta-share')?.addEventListener('click', async () => {
      if (!activeBoleta) return;
      const res = await window.inscripcionBoleta?.share?.(activeBoleta);
      if (res?.ok) showToast(res.copiedText ? 'Boleta compartida. Mensaje copiado por si hace falta pegarlo.' : 'Boleta compartida.');
      else if (!res?.cancelled) showToast('No se pudo abrir el menú de compartir.', 'error');
    });

    el('historial-boleta-copy-img')?.addEventListener('click', async () => {
      if (!activeBoleta) return;
      const target = activeBoleta;
      const ok = await window.inscripcionBoleta?.copyImage?.(target);
      if (ok) showToast('Imagen de boleta copiada al portapapeles.');
      else {
        window.inscripcionBoleta?.download?.(target);
        showToast('Descargamos la boleta en PNG para adjuntarla.');
      }
    });

    el('historial-boleta-copy-text')?.addEventListener('click', async () => {
      if (!activeBoleta) return;
      const ok = await window.inscripcionBoleta?.copyText?.(activeBoleta.shareText);
      showToast(ok ? 'Mensaje y link del portal copiados.' : 'No se pudo copiar el texto.', ok ? 'ok' : 'error');
    });

    el('historial-boleta-download')?.addEventListener('click', () => {
      if (!activeBoleta) return;
      window.inscripcionBoleta?.download?.(activeBoleta);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHistorialUi, { once: true });
  } else {
    initHistorialUi();
  }
})();
