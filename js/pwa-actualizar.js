// pwa-actualizar.js — La app instalada se pone al día sola.
// En una tablet la app queda abierta días sin recargar: aquí se busca una versión nueva al volver
// a ella y cada pocos minutos. Si nadie la está usando se recarga; si hay trabajo en curso, avisa.
(() => {
  if (!('serviceWorker' in navigator)) return;
  const CADA = 5 * 60 * 1000;
  const teniaVersion = Boolean(navigator.serviceWorker.controller);
  let enUso = false; // hubo toques o teclas desde que se abrió o se volvió a la app
  let pendiente = false;
  let ultima = 0;

  const ocupada = () => enUso || document.querySelector('dialog[open]') || window.adminAsistencia?.guardando?.();

  async function buscar() {
    if (!navigator.onLine || Date.now() - ultima < 15000) return;
    ultima = Date.now();
    try {
      const registro = await navigator.serviceWorker.getRegistration();
      await registro?.update();
      registro?.waiting?.postMessage({ type: 'SKIP_WAITING' });
    } catch { /* Sin conexión: se vuelve a intentar luego. */ }
  }

  // No recarga si hay asistencias sin guardar.
  function actualizar() {
    if (window.adminAsistencia?.guardando?.()) return false;
    location.reload();
    return true;
  }

  function avisar() {
    if (document.getElementById('pwa-nueva')) return;
    const aviso = document.createElement('div');
    aviso.id = 'pwa-nueva';
    aviso.setAttribute('role', 'status');
    aviso.style.cssText = 'position:fixed;z-index:9000;left:50%;top:calc(76px + env(safe-area-inset-top));transform:translateX(-50%);display:flex;align-items:center;gap:14px;width:max-content;max-width:calc(100vw - 24px);padding:10px 10px 10px 18px;border-radius:18px;background:#091D45;color:#FFFFFF;font:600 16px/1.25 Inter,system-ui,sans-serif;box-shadow:0 10px 30px rgb(9 29 69 / .35)';
    aviso.style.setProperty('border-radius', '18px', 'important');
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.textContent = 'Actualizar';
    boton.style.cssText = 'min-height:48px;padding:0 18px;border:0;background:#FFFFFF;color:#091D45;font:700 16px/1 Inter,system-ui,sans-serif;cursor:pointer';
    boton.style.setProperty('border-radius', '13px', 'important');
    boton.addEventListener('click', () => {
      if (!actualizar()) aviso.firstChild.textContent = 'Primero guarda la asistencia';
    });
    aviso.append('Hay una versión nueva', boton);
    document.body.append(aviso);
  }

  function aplicar() {
    pendiente = true;
    dispatchEvent(new Event('pwa-nueva')); // La campana de «Avisos» también lo muestra.
    if (ocupada()) avisar();
    else location.reload();
  }

  window.pwaActualizar = { hayNueva: () => pendiente, actualizar };

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (teniaVersion && !pendiente) aplicar();
  });
  ['pointerdown', 'keydown'].forEach(tipo => addEventListener(tipo, () => { enUso = true; }, { capture: true, passive: true }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    // Un formulario a medio llenar cuenta como trabajo en curso aunque se haya salido un momento.
    enUso = [...document.querySelectorAll('input, textarea')].some(campo => campo.offsetParent && !['checkbox', 'radio', 'date', 'hidden'].includes(campo.type) && campo.value !== campo.defaultValue);
    if (pendiente) aplicar();
    else buscar();
  });
  addEventListener('online', buscar);
  setInterval(() => { if (document.visibilityState === 'visible') buscar(); }, CADA);
  addEventListener('load', () => setTimeout(buscar, 3000));
})();
