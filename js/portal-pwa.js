// Instalación PWA del Portal del Jugador (JR Stars) para familias.
(() => {
  if (/\/index\.html$/i.test(window.location.pathname)) {
    window.history.replaceState(
      null,
      '',
      window.location.pathname.replace(/index\.html$/i, '') + window.location.search + window.location.hash
    );
  }

  let deferredPrompt = null;

  function registerPortalSw() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).catch((err) => {
      console.warn('No se pudo registrar el Service Worker del portal:', err?.message || err);
    });
  }

  function isStandaloneMode() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }

  function isIosDevice() {
    const ua = navigator.userAgent || '';
    return /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function isInAppBrowser() {
    const ua = navigator.userAgent || '';
    return /WhatsApp|FBAN|FBAV|Instagram/i.test(ua);
  }

  function buildGuideSteps() {
    if (isInAppBrowser()) {
      return [
        'Toca los <strong>3 puntos</strong> (arriba a la derecha) y elige <strong>Abrir en Chrome</strong> o <strong>Abrir en Safari</strong>.',
        'Ya en tu navegador principal, vuelve a tocar <strong>Descargar app del portal</strong>.',
        'Confirma <strong>Instalar</strong> o <strong>Agregar a pantalla de inicio</strong>.'
      ];
    }
    if (isIosDevice()) {
      return [
        'Abre esta página en <strong>Safari</strong>.',
        'Toca el botón <strong>Compartir</strong> (cuadro con flecha hacia arriba).',
        'Elige <strong>Agregar a pantalla de inicio</strong> y toca <strong>Agregar</strong>.'
      ];
    }
    return [
      'Toca el menú de tu navegador (<strong>⋮</strong> arriba a la derecha en Chrome o Edge).',
      'Elige <strong>Instalar aplicación</strong> o <strong>Agregar a la pantalla principal</strong>.',
      'Confirma <strong>Instalar</strong> para tener el ícono de JR Stars en tu pantalla.'
    ];
  }

  function syncUi() {
    const installBtn = document.getElementById('portal-pwa-install-btn');
    const installedBadge = document.getElementById('portal-pwa-installed');
    const guideBox = document.getElementById('portal-pwa-guide');
    const stepsEl = document.getElementById('portal-pwa-steps');
    if (!installBtn || !installedBadge) return;

    const installed = isStandaloneMode();
    installBtn.hidden = installed;
    installedBadge.hidden = !installed;
    if (installed && guideBox) {
      guideBox.hidden = true;
      installBtn.setAttribute('aria-expanded', 'false');
      return;
    }

    if (stepsEl) {
      stepsEl.innerHTML = buildGuideSteps().map((step) => `<li>${step}</li>`).join('');
    }
  }

  function initPortalPwaUi() {
    const installBtn = document.getElementById('portal-pwa-install-btn');
    const guideBox = document.getElementById('portal-pwa-guide');
    if (!installBtn) return;

    syncUi();

    installBtn.addEventListener('click', async () => {
      if (deferredPrompt) {
        installBtn.disabled = true;
        try {
          await deferredPrompt.prompt();
          const choice = await deferredPrompt.userChoice;
          deferredPrompt = null;
          if (choice?.outcome === 'accepted') {
            const installedBadge = document.getElementById('portal-pwa-installed');
            installBtn.hidden = true;
            if (installedBadge) installedBadge.hidden = false;
            if (guideBox) guideBox.hidden = true;
            return;
          }
        } catch {
          deferredPrompt = null;
        } finally {
          installBtn.disabled = false;
        }
      }

      if (guideBox) {
        const nextHidden = !guideBox.hidden;
        guideBox.hidden = nextHidden;
        installBtn.setAttribute('aria-expanded', String(!nextHidden));
        syncUi();
      }
    });
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    syncUi();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    const installBtn = document.getElementById('portal-pwa-install-btn');
    const installedBadge = document.getElementById('portal-pwa-installed');
    const guideBox = document.getElementById('portal-pwa-guide');
    if (installBtn) installBtn.hidden = true;
    if (installedBadge) installedBadge.hidden = false;
    if (guideBox) guideBox.hidden = true;
  });

  registerPortalSw();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPortalPwaUi, { once: true });
  } else {
    initPortalPwaUi();
  }
})();
