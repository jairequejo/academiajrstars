// Selectores inline compactos para reemplazar combobox nativos a pantalla completa en móvil.
(() => {
  const nativeDescriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  if (!nativeDescriptor) return;

  const instances = [];

  function closeAll(except = null) {
    instances.forEach((inst) => {
      if (inst !== except) inst.close();
    });
  }

  function enhanceSelect(select) {
    if (!select || select.dataset.jrEnhanced === '1') return;
    select.dataset.jrEnhanced = '1';

    const wrap = document.createElement('div');
    wrap.className = 'jr-select-wrap';
    if (select.classList.contains('select-sm')) wrap.classList.add('is-sm');
    if (select.style.width === 'auto') wrap.classList.add('is-auto');

    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);

    select.classList.add('jr-select-native');
    select.setAttribute('tabindex', '-1');
    select.setAttribute('aria-hidden', 'true');

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'jr-select-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    if (select.getAttribute('aria-label')) {
      trigger.setAttribute('aria-label', select.getAttribute('aria-label'));
    }

    const labelSpan = document.createElement('span');
    labelSpan.className = 'jr-select-value';

    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('class', 'jr-select-chevron');
    icon.innerHTML = '<path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>';

    trigger.append(labelSpan, icon);

    const menu = document.createElement('div');
    menu.className = 'jr-select-menu';
    menu.setAttribute('role', 'listbox');
    menu.hidden = true;

    wrap.append(trigger, menu);

    let observer = null;

    function syncLabelAndSelected() {
      const currentVal = nativeDescriptor.get.call(select);
      const selectedOption = select.selectedOptions?.[0] || [...select.options].find((o) => o.value === currentVal) || select.options[0];
      labelSpan.textContent = selectedOption ? selectedOption.textContent.trim() : '';
      trigger.classList.toggle('is-placeholder', !currentVal);

      menu.querySelectorAll('.jr-select-option').forEach((btn) => {
        const isSelected = btn.dataset.value === currentVal;
        btn.classList.toggle('is-selected', isSelected);
        btn.setAttribute('aria-selected', String(isSelected));
      });
    }

    function rebuildOptions() {
      menu.replaceChildren();
      let titulo = null;
      [...select.options].forEach((opt) => {
        const grupo = opt.parentElement.tagName === 'OPTGROUP' ? opt.parentElement : null;
        if (grupo !== titulo) {
          titulo = grupo;
          const cabeza = document.createElement('div');
          cabeza.className = 'jr-select-titulo';
          cabeza.setAttribute('role', 'presentation');
          cabeza.textContent = grupo?.label || '';
          menu.appendChild(cabeza);
        }
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'jr-select-option';
        item.setAttribute('role', 'option');
        item.dataset.value = opt.value;
        item.textContent = opt.textContent.trim();
        item.disabled = opt.disabled;
        item.addEventListener('click', (event) => {
          event.stopPropagation();
          if (opt.disabled) return;
          const prevVal = nativeDescriptor.get.call(select);
          nativeDescriptor.set.call(select, opt.value);
          syncLabelAndSelected();
          close();
          trigger.focus({ preventScroll: true });
          if (prevVal !== opt.value) {
            select.dispatchEvent(new Event('change', { bubbles: true }));
          }
        });
        menu.appendChild(item);
      });
      syncLabelAndSelected();
    }

    function open() {
      if (select.disabled) return;
      closeAll(api);
      menu.classList.remove('is-up');
      menu.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      wrap.classList.add('is-open');

      const rect = trigger.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      if (spaceBelow < 220 && rect.top > 220) {
        menu.classList.add('is-up');
      }

      const activeBtn = menu.querySelector('.jr-select-option.is-selected') || menu.querySelector('.jr-select-option:not(:disabled)');
      activeBtn?.scrollIntoView({ block: 'nearest' });
    }

    function close() {
      if (menu.hidden) return;
      menu.hidden = true;
      menu.classList.remove('is-up');
      trigger.setAttribute('aria-expanded', 'false');
      wrap.classList.remove('is-open');
    }

    const api = { select, wrap, trigger, menu, close, open, rebuildOptions, syncLabelAndSelected };
    instances.push(api);

    // Sincronizar automáticamente asignaciones directas en JS (select.value = '...')
    Object.defineProperty(select, 'value', {
      configurable: true,
      get() {
        return nativeDescriptor.get.call(select);
      },
      set(val) {
        nativeDescriptor.set.call(select, val);
        syncLabelAndSelected();
      }
    });

    trigger.addEventListener('click', (event) => {
      event.stopPropagation();
      if (menu.hidden) open();
      else close();
    });

    trigger.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (menu.hidden) {
          open();
        } else {
          const focusTarget = menu.querySelector('.jr-select-option.is-selected') || menu.querySelector('.jr-select-option:not(:disabled)');
          focusTarget?.focus();
        }
      } else if (event.key === 'Escape') {
        close();
      }
    });

    menu.addEventListener('keydown', (event) => {
      const options = [...menu.querySelectorAll('.jr-select-option:not(:disabled)')];
      const currentIdx = options.indexOf(document.activeElement);
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        const next = options[Math.min(options.length - 1, currentIdx + 1)] || options[0];
        next?.focus();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        const prev = options[Math.max(0, currentIdx - 1)] || options[options.length - 1];
        prev?.focus();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        close();
        trigger.focus();
      } else if (event.key === 'Tab') {
        close();
      }
    });

    select.addEventListener('change', syncLabelAndSelected);

    observer = new MutationObserver(() => rebuildOptions());
    observer.observe(select, { childList: true, subtree: true, characterData: true });

    rebuildOptions();
  }

  document.addEventListener('click', (event) => {
    if (!event.target.closest?.('.jr-select-wrap')) {
      closeAll();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeAll();
  });

  document.querySelectorAll('select.select-jr:not(.inscripcion-sr-control)').forEach(enhanceSelect);
  window.adminSelectUI = { enhanceSelect, closeAll };
})();
