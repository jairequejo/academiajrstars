// entrenador/login.js — Verificación de acceso del entrenador
// Extraído del <script> inline de login.html

const TOKEN_KEY = 'jr_entrenador_token';
const NAME_KEY = 'jr_entrenador_nombre';
const PROFILE_KEY = 'jr_entrenador_profile';

// ── PWA: registrar y mantener actualizado el service worker ────────────────
if ('serviceWorker' in navigator) {
    let recargandoPorVersion = false;

    navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' })
        .then(reg => {
            reg.update().catch(() => {});

            reg.addEventListener('updatefound', () => {
                const nuevo = reg.installing;
                if (!nuevo) return;
                nuevo.addEventListener('statechange', () => {
                    if (nuevo.state === 'installed' && navigator.serviceWorker.controller) {
                        nuevo.postMessage({ type: 'SKIP_WAITING' });
                    }
                });
            });

            setInterval(() => reg.update().catch(() => {}), 5 * 60 * 1000);
            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'visible') reg.update().catch(() => {});
            });
        })
        .catch(error => {
            console.warn('PWA entrenador no disponible:', error.message);
        });

    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (recargandoPorVersion) return;
        recargandoPorVersion = true;
        if (document.visibilityState === 'visible') location.reload();
    });
}

// Entrada sin conexión: el profe ya validó su acceso antes en este dispositivo.
// Se permite entrar para que pueda seguir registrando asistencia en cola; la
// validación real se repite en cuanto vuelve la red.
function entrarSinConexion(nombre) {
    sessionStorage.setItem('jr_nombre', nombre || '');
    const msg = document.getElementById('status-msg');
    if (msg) msg.textContent = 'Sin conexión. Entrando con el acceso guardado…';
    setTimeout(() => { window.location.href = './'; }, 600);
}

async function init() {
    if (/\/login\.html$/i.test(location.pathname)) {
        history.replaceState({}, '', './login' + location.search + location.hash);
    }
    const hashToken = new URLSearchParams(location.hash.slice(1)).get('token');
    const legacyQueryToken = new URLSearchParams(location.search).get('token');
    const urlToken = hashToken || legacyQueryToken;

    // Si llegó un token nuevo en la URL, guardarlo y limpiar la URL
    if (urlToken) {
        history.replaceState({}, '', './login');
        if(urlToken!==localStorage.getItem(TOKEN_KEY)) { [NAME_KEY,PROFILE_KEY].forEach(k=>localStorage.removeItem(k)); }
        localStorage.setItem(TOKEN_KEY, urlToken);
    }

    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) return showNoAccess();

    const nombreGuardado = localStorage.getItem(NAME_KEY) || '';

    // Sin red no se puede verificar: se usa el acceso ya guardado.
    if (navigator.onLine === false) {
        if(nombreGuardado) return entrarSinConexion(nombreGuardado);
        document.getElementById('status-msg').textContent='Conéctate para validar este acceso por primera vez.';
        document.getElementById('spinner').style.display='none';
        return;
    }

    // La función SQL compara el hash; la tabla y los tokens no quedan expuestos al navegador.
    try {
        const { data, error } = await window.supabaseClient.rpc('verify_entrenador_access', {
            p_token: token
        });

        if (error) throw error;

        if (!data?.valid) {
            // Token inválido o revocado
            localStorage.removeItem(TOKEN_KEY);
            localStorage.removeItem(NAME_KEY);
            localStorage.removeItem(PROFILE_KEY);
            return showNoAccess();
        }

        // Acceso permitido
        const fullName = [data.nombre, data.apellidos].filter(Boolean).join(' ').trim() || data.nombre || '';
        sessionStorage.setItem('jr_nombre', fullName);
        localStorage.setItem(NAME_KEY, fullName);
        try {
            localStorage.setItem(PROFILE_KEY, JSON.stringify({
                id: data.id || null,
                nombre: data.nombre || '',
                apellidos: data.apellidos || '',
                sede: data.sede || '',
                horarios: data.horarios || ''
            }));
        } catch {}
        document.getElementById('status-msg').textContent = `¡Hola, ${data.nombre || fullName}! Abriendo panel...`;
        setTimeout(() => { window.location.href = './'; }, 600);

    } catch (e) {
        console.error(e);
        // Falla de red con acceso ya guardado: dejar trabajar y reintentar luego.
        if (nombreGuardado) return entrarSinConexion(nombreGuardado);

        document.getElementById('status-msg').textContent = 'Sin conexión. Reintenta en un momento.';
        document.getElementById('status-msg').classList.add('error');
        document.getElementById('spinner').style.display = 'none';
    }
}

function showNoAccess() {
    document.getElementById('spinner').style.display = 'none';
    document.getElementById('status-msg').style.display = 'none';
    document.getElementById('no-access').style.display = 'block';
}

// Ejecutar al cargar la página
init().catch(()=>{
    const msg=document.getElementById('status-msg');
    if(msg)msg.textContent='No se pudo abrir el acceso. Permite el almacenamiento del sitio e intenta otra vez.';
    const spinner=document.getElementById('spinner');if(spinner)spinner.style.display='none';
});
