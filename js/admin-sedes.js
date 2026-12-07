// Catálogo compartido. students.sede guarda el nombre de la sede, no su ID.
(() => {
  const selects = [...document.querySelectorAll('[data-admin-sede]')];
  const sedeCardsContainer = document.getElementById('inscripcion-sede-cards');
  const aSedeSelect = document.getElementById('a-sede');
  const status = document.getElementById('inscripcion-sedes-status');
  const retry = document.getElementById('inscripcion-sedes-retry');
  const addBtn = document.getElementById('inscripcion-sede-add-btn');
  const newWrap = document.getElementById('inscripcion-sede-nueva-wrap');
  const newInput = document.getElementById('inscripcion-sede-nueva');
  const saveNewBtn = document.getElementById('inscripcion-sede-save-btn');
  const cancelNewBtn = document.getElementById('inscripcion-sede-cancel-btn');

  let catalog = null;
  let pending = null;

  function setStatus(text, canRetry = false) {
    if (status) status.textContent = text;
    if (retry) retry.hidden = !canRetry;
  }

  function syncSedeCardsSelection() {
    if (!sedeCardsContainer || !aSedeSelect) return;
    const current = (aSedeSelect.value || '').toLowerCase();
    sedeCardsContainer.querySelectorAll('.inscripcion-choice-card').forEach((card) => {
      const selected = (card.dataset.choiceValue || '').toLowerCase() === current;
      card.classList.toggle('is-selected', selected);
      card.setAttribute('aria-checked', String(selected));
    });
  }

  function renderSedeCards() {
    if (!sedeCardsContainer || !aSedeSelect) return;
    sedeCardsContainer.replaceChildren();

    const list = catalog || [];
    const seen = new Set(['']);
    const items = [];

    list.forEach((sede) => {
      const key = sede.nombre.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      items.push({ value: sede.nombre, title: sede.alias || sede.nombre, subtitle: sede.nombre });
    });

    [...aSedeSelect.options].forEach((opt) => {
      const key = (opt.value || '').toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        items.push({ value: opt.value, title: opt.value, subtitle: 'Sede registrada' });
      }
    });

    items.push({ value: '', title: 'Por asignar', subtitle: 'Lo defines después' });

    items.forEach((item) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'inscripcion-choice-card';
      card.dataset.choiceValue = item.value;
      card.setAttribute('role', 'radio');
      card.setAttribute('aria-checked', 'false');

      const titleEl = document.createElement('strong');
      titleEl.textContent = item.title;
      const subEl = document.createElement('span');
      subEl.textContent = item.subtitle;

      card.append(titleEl, subEl);
      card.addEventListener('click', () => {
        aSedeSelect.value = item.value;
        aSedeSelect.dispatchEvent(new Event('change', { bubbles: true }));
        syncSedeCardsSelection();
      });
      sedeCardsContainer.appendChild(card);
    });

    syncSedeCardsSelection();
  }

  function setValue(id, value) {
    const select = typeof id === 'string' ? document.getElementById(id) : id;
    if (!select) return;
    // Conservar las sedes de alumnos anteriores aunque ya no estén en el catálogo.
    let addedOption = false;
    if (value && ![...select.options].some((option) => option.value.toLowerCase() === value.toLowerCase())) {
      select.add(new Option(value, value));
      addedOption = true;
    }
    const match = [...select.options].find((option) => option.value.toLowerCase() === (value || '').toLowerCase());
    select.value = match ? match.value : '';
    if (select === aSedeSelect) {
      if (addedOption) renderSedeCards();
      else syncSedeCardsSelection();
    }
  }

  function render() {
    const list = catalog || [];
    selects.forEach((select) => {
      const selected = select.value;
      select.replaceChildren(new Option(select.dataset.sedePlaceholder, ''));
      list.forEach((sede) => {
        const label = sede.alias || sede.nombre;
        select.add(new Option(label, sede.nombre));
      });
      setValue(select, selected);
    });
    renderSedeCards();
    aSedeSelect?.dispatchEvent(new Event('change', { bubbles: true }));
  }

  async function loadFallbackFromStudents(client) {
    const { data, error } = await client
      .from('students')
      .select('sede')
      .not('sede', 'is', null);
    if (error) throw error;
    const unique = new Map();
    (data || []).forEach((row) => {
      const nombre = row?.sede?.trim();
      if (['La Molina', 'Las Torrecitas'].includes(nombre)) {
        unique.set(nombre.toLocaleLowerCase('es'), { nombre, alias: '' });
      }
    });
    return [...unique.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  async function load(refresh = false) {
    if (pending) {
      const firstOk = await pending;
      if (!refresh || (catalog && catalog.length > 0)) return firstOk;
    }
    if (catalog && catalog.length > 0 && !refresh) return Promise.resolve(true);

    selects.forEach((select) => select.setAttribute('aria-busy', 'true'));
    setStatus('Cargando sedes…');

    pending = (async () => {
      try {
        const client = window.supabaseClient;
        if (!client) throw new Error('No se pudo conectar con el catálogo de sedes.');

        // Esperar sesión JWT antes de consultar public.sedes (evita correr como anon bajo RLS).
        await client.auth?.getSession?.().catch(() => null);

        let list = [];
        let fromStudents = false;
        let sedesErr = null;

        try {
          const { data, error } = await client.from('sedes').select('nombre, alias').eq('is_active', true).order('nombre');
          if (error) throw error;
          const unique = new Map();
          (data || []).forEach((sede) => {
            const nombre = sede?.nombre?.trim();
            if (nombre) {
              unique.set(nombre.toLocaleLowerCase('es'), { nombre, alias: sede.alias?.trim() || '' });
            }
          });
          list = [...unique.values()];
        } catch (err) {
          sedesErr = err;
        }

        if (list.length === 0) {
          try {
            const fallbackList = await loadFallbackFromStudents(client);
            if (fallbackList.length > 0) {
              list = fallbackList;
              fromStudents = true;
            } else if (sedesErr) {
              throw sedesErr;
            }
          } catch (fbErr) {
            if (sedesErr) throw sedesErr;
            throw fbErr;
          }
        }

        catalog = list;
        render();

        if (catalog.length === 0) {
          setStatus('No hay sedes registradas todavía. Puedes agregar una con «+ Nueva sede».', true);
        } else if (fromStudents) {
          setStatus(
            catalog.length === 1
              ? '1 sede cargada desde alumnos.'
              : `${catalog.length} sedes cargadas desde alumnos.`,
            false,
          );
        } else {
          setStatus(
            catalog.length === 1 ? '1 sede disponible.' : `${catalog.length} sedes disponibles.`,
            false,
          );
        }
        return true;
      } catch (error) {
        console.error('Error cargando sedes:', error);
        setStatus(
          catalog && catalog.length
            ? 'No se pudo actualizar la lista de sedes. Vuelve a intentarlo.'
            : 'No se pudieron cargar las sedes. Reintenta o agrégala con «+ Nueva sede».',
          true,
        );
        return false;
      }
    })();

    pending.finally(() => {
      pending = null;
      selects.forEach((select) => select.removeAttribute('aria-busy'));
    });

    return pending;
  }

  async function addSede(rawNombre, targetSelectId = 'a-sede') {
    const nombre = String(rawNombre || '').trim().replace(/\s+/g, ' ');
    if (!nombre) {
      setStatus('Escribe el nombre de la sede antes de agregarla.', false);
      newInput?.focus();
      return false;
    }

    const key = nombre.toLocaleLowerCase('es');
    if (!catalog) catalog = [];
    let savedToTable = false;

    try {
      const client = window.supabaseClient;
      if (client) {
        await client.auth?.getSession?.().catch(() => null);
        const { error } = await client.from('sedes').insert({ nombre });
        if (!error || error.code === '23505') {
          savedToTable = !error;
        }
      }
    } catch {
      // Si RLS bloquea el insert o la tabla no acepta escritura, la sede igual queda lista en el formulario.
    }

    if (!catalog.some((s) => s.nombre.toLocaleLowerCase('es') === key)) {
      catalog.push({ nombre, alias: '' });
      catalog.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    }

    render();
    setValue(targetSelectId, nombre);
    const targetEl = document.getElementById(targetSelectId);
    targetEl?.dispatchEvent(new Event('change', { bubbles: true }));

    if (newWrap) newWrap.hidden = true;
    if (addBtn) addBtn.hidden = false;
    if (newInput) newInput.value = '';

    setStatus(
      savedToTable
        ? `Sede «${nombre}» agregada y seleccionada.`
        : `Sede «${nombre}» lista para esta inscripción.`,
      false,
    );
    return true;
  }

  function getAlias(nombre) {
    if (!catalog || !nombre) return nombre;
    const match = catalog.find((s) => s.nombre.toLowerCase() === nombre.toLowerCase());
    return match && match.alias ? match.alias : nombre;
  }

  addBtn?.addEventListener('click', () => {
    if (newWrap) newWrap.hidden = false;
    addBtn.hidden = true;
    window.requestAnimationFrame(() => {
      newWrap?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    newInput?.focus();
  });

  cancelNewBtn?.addEventListener('click', () => {
    if (newWrap) newWrap.hidden = true;
    if (addBtn) addBtn.hidden = false;
    if (newInput) newInput.value = '';
  });

  saveNewBtn?.addEventListener('click', async () => {
    if (saveNewBtn.disabled) return;
    saveNewBtn.disabled = true;
    try {
      await addSede(newInput?.value, 'a-sede');
    } finally {
      saveNewBtn.disabled = false;
    }
  });

  newInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      saveNewBtn?.click();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      cancelNewBtn?.click();
    }
  });

  aSedeSelect?.addEventListener('change', syncSedeCardsSelection);
  renderSedeCards();
  window.adminSedes = { load, setValue, getAlias, addSede };
  retry?.addEventListener('click', () => load(true));
  load();
})();
