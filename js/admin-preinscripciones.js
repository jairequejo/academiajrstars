// Bandeja administrativa de pre-inscripciones enviadas por padres (con revisión de DNI y matrícula 1-clic).
(() => {
  let preItems = [];
  let preCounts = { pendiente: 0, aprobada: 0, rechazada: 0 };
  let preActiveTab = 'pendiente';
  let preQuery = '';
  let preCurrentItem = null;
  let preUiInit = false;
  let preMissingMigration = false;

  const COLOR_LABELS = {
    salmon_granate: 'Salmón y granate',
    rojo_azul: 'Rojo y azul',
    ambos: 'Ambos (Salmón + Rojo)'
  };

  const TYPE_LABELS = {
    completo: 'Completo',
    polo: 'Solo polo',
    short: 'Solo short',
    medias: 'Medias'
  };

  function el(id) {
    return document.getElementById(id);
  }

  function esc(val) {
    return typeof escapeAdminHtml === 'function'
      ? escapeAdminHtml(val)
      : String(val ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
  }

  function isMissingPreMigration(error) {
    const msg = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`;
    const code = String(error?.code || '');
    return code === '42883' || code === 'PGRST202' || code === '42P01'
      || /admin_listar_preinscripciones|preinscripciones|could not find the function/i.test(msg);
  }

  function getPublicPreUrl() {
    return new URL('../inscripcion/', window.location.href).href;
  }

  function formatDatePe(iso) {
    if (!iso) return 'Sin fecha';
    try {
      return new Date(iso).toLocaleString('es-PE', {
        timeZone: 'America/Lima',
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

  function formatDobLabel(iso) {
    if (!iso) return 'No indicada';
    const parts = String(iso).slice(0, 10).split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return iso;
    const [y, m, d] = parts;
    const now = new Date();
    let age = now.getFullYear() - y;
    if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--;
    return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y} (${age} años)`;
  }

  function phoneForWa(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (digits.length < 9) return '';
    return digits.length === 9 ? `51${digits}` : digits;
  }

  function updateBadges() {
    const pending = Number(preCounts.pendiente || 0);
    const navBadge = el('nav-preinscripciones-badge');
    if (navBadge) {
      navBadge.textContent = pending > 99 ? '99+' : String(pending);
      navBadge.hidden = pending <= 0;
    }
    const cPend = el('pre-count-pendiente');
    const cApr = el('pre-count-aprobada');
    const cRech = el('pre-count-rechazada');
    if (cPend) cPend.textContent = String(pending);
    if (cApr) cApr.textContent = String(Number(preCounts.aprobada || 0));
    if (cRech) cRech.textContent = String(Number(preCounts.rechazada || 0));
    if (typeof window.syncAdminNotifPreCount === 'function') window.syncAdminNotifPreCount(pending);
    window.syncAdminNavBadges?.({ preinscripciones: pending });
  }

  async function refreshPreinscripcionesBadge() {
    if (!window.supabaseClient) return;
    try {
      const { data, error } = await window.supabaseClient.rpc('admin_listar_preinscripciones', { p_status: null });
      if (error) {
        if (isMissingPreMigration(error)) {
          preMissingMigration = true;
          return 0;
        }
        throw error;
      }
      preMissingMigration = false;
      if (data && Array.isArray(data.items)) {
        preItems = data.items;
        preCounts = data.counts || { pendiente: 0, aprobada: 0, rechazada: 0 };
      } else if (Array.isArray(data)) {
        preItems = data;
        preCounts = {
          pendiente: preItems.filter(i => i.status === 'pendiente').length,
          aprobada: preItems.filter(i => i.status === 'aprobada').length,
          rechazada: preItems.filter(i => i.status === 'rechazada').length
        };
      }
      updateBadges();
      return Number(preCounts.pendiente || 0);
    } catch (err) {
      console.warn('No se pudo actualizar el contador de pre-inscripciones:', err);
    }
  }
  window.refreshPreinscripcionesBadge = refreshPreinscripcionesBadge;

  function renderPreList() {
    const list = el('pre-list');
    if (!list) return;

    if (preMissingMigration) {
      list.innerHTML = `
        <div class="pre-empty-state is-warn">
          <strong>Falta ejecutar la migración SQL de Pre-inscripciones</strong>
          <p>Ejecuta <code>supabase/migrations/20261210_preinscripciones_publicas.sql</code> en el SQL Editor de Supabase para recibir y revisar solicitudes de padres con foto de DNI.</p>
        </div>`;
      return;
    }

    const norm = typeof normalizeAdminSearch === 'function'
      ? normalizeAdminSearch(preQuery)
      : String(preQuery || '').trim().toLowerCase();

    const filtered = preItems.filter(item => {
      if (item.status !== preActiveTab) return false;
      if (!norm) return true;
      const hay = [item.codigo, item.full_name, item.dni, item.parent_name, item.parent_phone, item.sede, item.grupo]
        .filter(Boolean).join(' ');
      const target = typeof normalizeAdminSearch === 'function' ? normalizeAdminSearch(hay) : hay.toLowerCase();
      return target.includes(norm);
    });

    if (!filtered.length) {
      const emptyLabels = {
        pendiente: 'No hay pre-inscripciones pendientes por revisar.',
        aprobada: 'Aún no hay pre-inscripciones aprobadas.',
        rechazada: 'No hay pre-inscripciones rechazadas.'
      };
      list.innerHTML = `
        <div class="pre-empty-state">
          <strong>${esc(emptyLabels[preActiveTab] || 'Sin solicitudes')}</strong>
          <p>Comparte el enlace público con los apoderados usando el botón «Copiar link para padres» arriba.</p>
        </div>`;
      return;
    }

    const rowsHtml = filtered.map(item => {
      const waNum = phoneForWa(item.parent_phone);
      const waText = `Hola ${item.parent_name || ''}, te saludamos de Academia JR Stars sobre la pre-inscripción ${item.codigo} de ${item.full_name}.`;
      const waHref = waNum ? `https://api.whatsapp.com/send?phone=${waNum}&text=${encodeURIComponent(waText)}` : '';
      const uniResumen = item.uniform_wants
        ? `${TYPE_LABELS[item.uniform_type] || item.uniform_type} · ${COLOR_LABELS[item.uniform_color] || item.uniform_color}${item.uniform_size ? ` · Talla ${item.uniform_size}` : ''}${item.uniform_dorsal_number != null ? ` · #${item.uniform_dorsal_number}` : ''}`
        : 'Sin uniforme';
      const sedeResumen = item.sede
        ? `${window.adminSedes?.getAlias?.(item.sede) || item.sede}${item.grupo ? ` · Grupo ${item.grupo}` : ''}`
        : 'Sede por definir';

      const rowClass = item.status === 'aprobada'
        ? 'jr-row--ok'
        : (item.status === 'rechazada' ? 'jr-row--mora jr-row--inactive' : 'jr-row--pending');

      return `
        <tr class="${rowClass}">
          <td>
            <div class="jr-cell-stack">
              <span class="pre-code-chip">${esc(item.codigo)}</span>
              <small class="jr-cell-sub">${esc(formatDatePe(item.created_at))}</small>
            </div>
          </td>
          <td>
            <div class="jr-cell-stack">
              <strong>${esc(item.full_name)}</strong>
              <small class="jr-cell-sub">DNI ${esc(item.dni || 'No indicado')} · Nac. ${esc(formatDobLabel(item.fecha_nacimiento))}</small>
              ${item.notes ? `<p class="jr-cell-note" title="${esc(item.notes)}">Nota: ${esc(item.notes)}</p>` : ''}
              ${item.review_notes ? `<small class="jr-cell-sub">Rev.: ${esc(item.review_notes)}</small>` : ''}
            </div>
          </td>
          <td>
            <div class="jr-cell-contact">
              <strong>${esc(item.parent_name || 'Apoderado')}</strong>
              <small>${esc(item.parent_phone || 'Sin teléfono')}</small>
            </div>
          </td>
          <td>
            <div class="jr-cell-stack">
              <strong>${esc(sedeResumen)}</strong>
              <small class="jr-cell-sub">${esc(uniResumen)}</small>
            </div>
          </td>
          <td>
            <div class="jr-cell-stack">
              <span class="jr-pill ${item.has_dni_photo ? 'jr-pill--warn' : 'jr-pill--neutral'}">${item.has_dni_photo ? 'Foto DNI adjunta' : 'DNI verificado/borrado'}</span>
              ${item.has_payment_voucher ? '<span class="jr-pill jr-pill--ok">Comprobante Yape/Plin</span>' : ''}
            </div>
          </td>
          <td class="is-right">
            <div class="jr-table-actions">
              ${item.status === 'pendiente'
                ? `<button type="button" class="jr-tbtn jr-tbtn--gold" data-pre-review="${esc(item.id)}">Revisar y matricular</button>`
                : ''}
              ${item.status === 'aprobada' && item.approved_student_id
                ? `<button type="button" class="jr-tbtn jr-tbtn--outline" data-pre-profile="${esc(item.approved_student_id)}">Ver ficha</button>`
                : ''}
              ${waHref
                ? `<a class="jr-tbtn jr-tbtn--wa" href="${waHref}" target="_blank" rel="noopener noreferrer">WhatsApp</a>`
                : ''}
            </div>
          </td>
        </tr>`;
    }).join('');

    list.innerHTML = `
      <div class="jr-table-wrap">
        <table class="jr-table jr-table--wide" aria-label="Solicitudes de pre-inscripción">
          <thead>
            <tr>
              <th>Código / Fecha</th>
              <th>Alumno</th>
              <th>Apoderado</th>
              <th>Sede / Uniforme</th>
              <th>Adjuntos</th>
              <th class="is-right">Acciones</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>`;
  }

  async function loadPreinscripciones() {
    initPreinscripcionesUi();
    const list = el('pre-list');
    if (list) list.innerHTML = '<p style="color:var(--gray)">Cargando solicitudes…</p>';
    await refreshPreinscripcionesBadge();
    renderPreList();
  }
  window.loadPreinscripciones = loadPreinscripciones;

  async function openPreReviewModal(id) {
    const item = preItems.find(x => String(x.id) === String(id));
    if (!item) return;
    preCurrentItem = item;

    const modal = el('preinscripcion-review-modal');
    if (!modal) return;

    el('pre-review-title').textContent = `${item.codigo} · ${item.full_name}`;
    el('pre-review-notes').value = item.review_notes || '';

    const uniResumen = item.uniform_wants
      ? `${TYPE_LABELS[item.uniform_type] || item.uniform_type} · ${COLOR_LABELS[item.uniform_color] || item.uniform_color}${item.uniform_size ? ` · Talla ${item.uniform_size}` : ''}${item.uniform_dorsal_name ? ` · ${item.uniform_dorsal_name}` : ''}${item.uniform_dorsal_number != null ? ` #${item.uniform_dorsal_number}` : ''}`
      : 'No solicitó uniforme';

    el('pre-review-data').innerHTML = `
      <div><span>Nombres</span><strong>${esc(item.first_names)}</strong></div>
      <div><span>Apellidos</span><strong>${esc(item.last_names || '—')}</strong></div>
      <div><span>DNI del niño</span><strong>${esc(item.dni || 'No ingresado')}</strong></div>
      <div><span>Nacimiento</span><strong>${esc(formatDobLabel(item.fecha_nacimiento))}</strong></div>
      <div><span>Apoderado</span><strong>${esc(item.parent_name)}</strong></div>
      <div><span>WhatsApp</span><strong>${esc(item.parent_phone)}${item.parent_phone_secondary ? ` / ${esc(item.parent_phone_secondary)}` : ''}</strong></div>
      <div><span>Sede / Grupo</span><strong>${esc(item.sede || 'Por definir')}${item.grupo ? ` · Grupo ${esc(item.grupo)}` : ''}</strong></div>
      <div><span>Uniforme</span><strong>${esc(uniResumen)}</strong></div>
      ${item.notes ? `<div class="pre-review-span2"><span>Nota del padre</span><strong>${esc(item.notes)}</strong></div>` : ''}
    `;

    const waNum = phoneForWa(item.parent_phone);
    const waBtn = el('pre-review-wa');
    if (waBtn) {
      if (waNum) {
        waBtn.href = `https://api.whatsapp.com/send?phone=${waNum}&text=${encodeURIComponent(`Hola ${item.parent_name || ''}, revisamos la solicitud ${item.codigo} de ${item.full_name} en JR Stars.`)}`;
        waBtn.hidden = false;
      } else {
        waBtn.hidden = true;
      }
    }

    const dniImg = el('pre-review-dni-img');
    const dniEmpty = el('pre-review-dni-empty');
    const voucherWrap = el('pre-review-voucher-wrap');
    const voucherImg = el('pre-review-voucher-img');

    dniImg.hidden = true;
    dniImg.removeAttribute('src');
    dniEmpty.textContent = 'Cargando foto del DNI…';
    dniEmpty.hidden = false;
    voucherWrap.hidden = true;
    voucherImg.removeAttribute('src');

    if (typeof modal.showModal === 'function') modal.showModal();
    else modal.setAttribute('open', '');

    try {
      const { data, error } = await window.supabaseClient.rpc('admin_ver_preinscripcion_media', { p_id: item.id });
      if (error) throw error;
      if (data?.dni_image_data) {
        dniImg.src = data.dni_image_data;
        dniImg.hidden = false;
        dniEmpty.hidden = true;
      } else {
        dniEmpty.textContent = 'La foto del DNI ya no está almacenada o expiró.';
      }
      if (data?.voucher_image_data) {
        voucherImg.src = data.voucher_image_data;
        voucherWrap.hidden = false;
      }
    } catch (err) {
      dniEmpty.textContent = err?.message || 'No se pudo cargar la foto del DNI.';
    }
  }

  function closePreReviewModal() {
    const modal = el('preinscripcion-review-modal');
    if (modal) {
      if (modal.open && typeof modal.close === 'function') modal.close();
      else modal.removeAttribute('open');
    }
    preCurrentItem = null;
  }

  async function completeApprovedPreinscripcion(preId, studentId) {
    if (!preId || !window.supabaseClient) return;
    try {
      const { error } = await window.supabaseClient.rpc('admin_resolver_preinscripcion', {
        p_id: preId,
        p_status: 'aprobada',
        p_student_id: studentId || null,
        p_review_notes: null
      });
      if (error) throw error;
      window._activePreinscripcionId = null;
      showToast('Pre-inscripción aprobada y foto del DNI eliminada por privacidad.');
      await refreshPreinscripcionesBadge();
      if (document.getElementById('page-preinscripciones')?.classList.contains('active')) {
        renderPreList();
      }
    } catch (err) {
      console.warn('No se pudo cerrar la pre-inscripción:', err);
    }
  }
  window.completeApprovedPreinscripcion = completeApprovedPreinscripcion;

  async function rejectCurrentPreinscripcion() {
    if (!preCurrentItem) return;
    const item = preCurrentItem;
    if (!confirm(`¿Rechazar la solicitud ${item.codigo} de ${item.full_name}?\nLa foto del DNI se eliminará automáticamente.`)) return;

    const notes = el('pre-review-notes')?.value.trim() || null;
    try {
      const { error } = await window.supabaseClient.rpc('admin_resolver_preinscripcion', {
        p_id: item.id,
        p_status: 'rechazada',
        p_student_id: null,
        p_review_notes: notes
      });
      if (error) throw error;
      closePreReviewModal();
      showToast('Solicitud rechazada y foto del DNI eliminada.');
      await refreshPreinscripcionesBadge();
      renderPreList();
    } catch (err) {
      showToast(err?.message || 'No se pudo rechazar la solicitud.', 'error');
    }
  }

  function approveAndOpenMatricula() {
    if (!preCurrentItem) return;
    const item = preCurrentItem;
    closePreReviewModal();
    if (typeof window.openInscripcionWithPrefill === 'function') {
      window.openInscripcionWithPrefill(item);
    } else {
      showToast('No pudimos abrir el formulario de matrícula.', 'error');
    }
  }

  function initPreinscripcionesUi() {
    if (preUiInit) return;
    preUiInit = true;

    document.querySelectorAll('[data-pre-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        preActiveTab = btn.dataset.preTab;
        document.querySelectorAll('[data-pre-tab]').forEach(b => {
          const active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-selected', String(active));
        });
        renderPreList();
      });
    });

    el('pre-search')?.addEventListener('input', e => {
      preQuery = e.target.value;
      renderPreList();
    });

    el('pre-refresh-btn')?.addEventListener('click', loadPreinscripciones);

    el('pre-copy-link-btn')?.addEventListener('click', async () => {
      const link = getPublicPreUrl();
      try {
        await navigator.clipboard.writeText(link);
        showToast('Link de pre-inscripción copiado para enviar a los padres.');
      } catch {
        prompt('Copia este link para los padres:', link);
      }
    });

    el('pre-wa-link-btn')?.addEventListener('click', () => {
      const link = getPublicPreUrl();
      const msg = `Hola, para agilizar la matrícula en *Academia JR Stars*, completa este formulario con los datos de tu hijo y la foto de su DNI:\n${link}`;
      window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
    });

    el('pre-list')?.addEventListener('click', e => {
      const reviewBtn = e.target.closest('[data-pre-review]');
      if (reviewBtn) return openPreReviewModal(reviewBtn.dataset.preReview);

      const profileBtn = e.target.closest('[data-pre-profile]');
      if (profileBtn && typeof window.openStudent === 'function') {
        window.openStudent(profileBtn.dataset.preProfile);
      }
    });

    el('pre-review-close')?.addEventListener('click', closePreReviewModal);
    el('pre-review-reject')?.addEventListener('click', rejectCurrentPreinscripcion);
    el('pre-review-approve')?.addEventListener('click', approveAndOpenMatricula);
    el('preinscripcion-review-modal')?.addEventListener('click', e => {
      if (e.target === el('preinscripcion-review-modal')) closePreReviewModal();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPreinscripcionesUi, { once: true });
  } else {
    initPreinscripcionesUi();
  }
})();
