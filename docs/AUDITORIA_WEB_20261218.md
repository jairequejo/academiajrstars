# Auditoría web JR Stars · 18 diciembre 2026

## Resultado y alcance

Revisión de las diez entradas HTML, sus recursos locales, clientes JS, contratos RPC y políticas de las tablas operativas. Se inició con tres agentes por área (público/jugador, administración/caja, entrenador/scanner); al agotarse su cuota, la integración, revisión de cambios incompletos, pruebas y publicación quedaron a cargo del agente principal. No se publicaron los otros cambios pendientes de la carpeta original.

La comprobación de una ruta HTTP 200 demuestra disponibilidad, no todas sus acciones. Las escrituras financieras y de asistencia se probaron con fixtures sintéticos dentro de transacciones terminadas en ROLLBACK. Se verificó que no quedaran alumnos, entrenadores ni triggers de prueba.

| Ruta | Revisión y validación |
| --- | --- |
| / | HTML/JS/recursos; se restauraron dos posters de Jota ya referenciados y ausentes. |
| /portal/ | Consulta por DNI/código, calendario Lima, racha por horario, mediciones 10/20 m, cierre y carreras de consultas, privacidad de URL y salida HTML; helpers probados con fixtures. |
| /admin/ | API del scanner, mensualidades, abonos, saldo/créditos, campana de avisos y QR; sintaxis y contratos revisados, transacciones verificadas con fixtures. |
| /admin/login | Sesión Auth y destino Caja restringido a ruta conocida; recuperación de contraseña revisada en código, sin enviar correos ni cambiar contraseñas. |
| /entrenador/ | Lista de hoy, cambios restringidos en servidor, aviso por mora, historial y mediciones opcionales; revisión visual móvil y fixtures de marcado/filtros/historial. |
| /entrenador/login | Verificación del token, enlace por fragmento y compatibilidad con enlaces anteriores, limpieza de URL y manejo del primer acceso sin conexión. |
| /scanner/ | Confirmación real del servidor, acceso del entrenador, QR/NFC, cola local y tratamiento de días antiguos; código y sincronización con respuestas simuladas. |
| /caja/ | Sesión y rol administrativos, búsqueda, catálogo, consumo atómico, reintento con UUID persistente, NFC/cámara y alternativa manual. |
| /inscripcion/ | Formulario, referencias, validación y contrato de catálogo/envío; fotos no se guardan en el borrador local. No se envió una solicitud real con DNI. |
| /guia-academia-futbol-cajamarca/ | Disponibilidad, HTML/JS y enlaces/recursos; no se certifican horarios/cupos reales por una revisión técnica. |

Las diez rutas respondieron HTTP 200 en la comprobación de disponibilidad. El script reproducible separa disponibilidad de integridad estática y de pruebas funcionales.

## Fallos encontrados y correcciones

1. Caja dependía de funciones PIN y canje inexistentes. Ahora comparte la sesión Admin existente, comprueba su rol y usa RPC de caja con autorización en servidor. No se creó un PIN ni se amplió el acceso a usuarios no administradores.
2. Los scanners del administrador llamaban a /attendance/scan, inexistente en el hosting estático. Ahora llaman admin_marcar_asistencia y normalizan las URLs QR/NFC.
3. El scanner podía anunciar éxito aunque fallara la escritura. Ahora exige status ok/duplicado confirmado y muestra un fallo explícito si el servidor no confirma.
4. La cola offline llamaba a /attendance/sync-batch, también inexistente. Ahora sincroniza por la RPC existente, conserva errores y registros antiguos y no cambia una asistencia de ayer por una de hoy.
5. IndexedDB usaba getAll(false), una clave booleana no válida. La cola se lee y filtra correctamente; el guardado local se confirma antes de anunciar que está pendiente.
6. El entrenador rechazaba credenciales JRS online si no tenía clave HMAC local. Online resuelve contra el servidor; offline exige una firma verificable y falla cerrado si falta la clave. No se distribuye ni publica un secreto de firma.
7. La resolución JRS del servidor aceptaba solo el prefijo, ignorando sufijos alterados. Ahora exige coincidencia exacta con una credencial activa. Se conservan las formas anteriores de consulta autorizada donde se usan; el portal sigue admitiendo DNI.
8. El cobro mensual actualizaba vigencia y recibos por separado, ignorando algunos errores. admin_registrar_mensualidad bloquea la fila, valida el estado esperado y guarda todo en una sola transacción. Incluye idempotencia por administrador/UUID, validación de importes y reparto exacto de céntimos.
9. Los meses se calculaban con desbordamiento de JavaScript (p. ej. 31 de enero). La vista previa y la base usan ajuste al último día del mes. Los periodos se añaden secuencialmente y se conserva el vencimiento anterior como ancla del cobro, incluso si está atrasado.
10. El abono de deuda podía guardarse sin su recibo. admin_abonar_deuda actualiza deuda y recibo opcional conjuntamente, comprueba saldo y evita cobros repetidos con el mismo identificador.
11. El saldo tenía un respaldo read/modify/write cuando fallaba la RPC. Se retiró: un fallo no ejecuta una escritura alternativa; hay bloqueo del doble clic por alumno.
12. El canje de Caja tiene catálogo y coste en servidor, bloqueo de saldo, movimiento de crédito y UUID para reintentar tras una respuesta incierta sin repetir el consumo. No depende de que esté al día la mensualidad. No ofrece productos de suplementos a menores.
13. El portal calculaba rachas por huecos de hasta cuatro días, con registros sin ordenar. Ahora ordena y deduplica días de Lima y usa el horario actual. Hoy pendiente no corta la racha; una sesión pasada sin registro sí.
14. El portal no mostraba tiempo_sprint que guarda el entrenador (20 m). Ahora lo representa por separado del dato histórico de 10 m; no convierte ni mezcla ambas distancias.
15. Había criterios distintos de mora. La referencia es valid_until y 15 días posteriores. El marcado manual fuera de ese plazo registra presente y avisa al Admin; los avisos se guardan en la misma transacción.
16. El portal podía quedar roto por respuestas concurrentes y por almacenamiento bloqueado al salir. Se descartan respuestas antiguas y se limpia la ficha y datos de compartir al volver a la búsqueda.
17. Había texto sin escapar en calendario, recibos y salida de escáneres. Se escapan los campos interpolados o se usa textContent.
18. Los QR administrativos enviaban credenciales a un generador externo. Ahora se generan localmente con qrcode-generator 1.4.4, MIT, vendorizado con su licencia. La vista y descarga se abren en un diálogo local para evitar bloqueos del navegador al navegar a URLs de datos.
19. Se retira el código/DNI de la URL del portal antes de cargar recursos y se establece no-referrer. El payload público deja de devolver el UUID interno del alumno.
20. Se versionaron scripts y caches de Admin, entrenador y scanner para que las instalaciones reciban los cambios.

## Pruebas ejecutadas

- scripts/audit-routes.cjs: diez HTML, 43 scripts/fragmentos analizados, referencias locales sin ausencias; inventario de 36 RPC literales comprobado contra el catálogo actual.
- scripts/test-audit-frontends.cjs: gracia 15/16 días, cruce de medianoche Lima, racha por calendario, deduplicación y ausencia prolongada, sincronización solo de hoy, error del servidor sin acuse, reintento idempotente de Caja y QR local.
- scripts/test-coach-admin-notifications.cjs: carga, contador, firma de avisos, nombres escapados y conservación de avisos ante error temporal.
- scripts/test-coach-attendance.sql: tokens inválidos, ayer/mañana, gracia, duplicados, aviso/acuse de Admin, retirada y racha; ROLLBACK.
- scripts/test-audit-atomic-operations.sql: administrador/no administrador, credencial exacta/alterada, meses y céntimos, reintentos, vigencia/saldo obsoletos, abonos, consumos y duplicados; ROLLBACK.
- scripts/test-audit-rollback-failures.sql: fallos deliberados en segundo recibo y en ledger; se comprobó que no quedaran vigencia, recibos, deuda, saldo ni caché de operación parcialmente modificados; ROLLBACK.
- RLS actual en students, credentials, attendance, mensualidades, student_debts y credit_movements: políticas administrativas, con USING y WITH CHECK basados en private.is_admin(). Las nuevas funciones de cobro/canje no conceden EXECUTE a anon y exigen auth.uid() y rol administrativo.

Migraciones: migrations/20261217082719_coach_today_attendance_alerts.sql y supabase/migrations/20261217172453_audit_atomic_operations.sql. Se añade supabase/migrations/20261218060012_preserve_billing_anchor.sql para conservar el ancla de cobro anterior. Todas se probaron primero y se aplicaron al proyecto que usa el cliente actual. No se aplicó la antigua migración de lockdown indiscriminadamente.

## Límites y decisiones pendientes

- El acceso público por DNI sigue siendo el modelo solicitado anteriormente. Conocer el DNI permite consultar esa ficha; no equivale a autenticar al apoderado. Retirar el UUID y evitar filtraciones de URL no sustituye una futura autenticación de familias o un límite de intentos en el borde.
- La racha usa el horario actual y registros existentes; no reconstruye cambios históricos de grupo ni suspensiones de entrenamiento. Historial disponible según el periodo que entrega cada RPC.
- Las colas de días anteriores se conservan y se señalan para revisión administrativa; nunca se trasladan automáticamente a hoy. El marcado manual necesita conexión para confirmar junto con el aviso.
- No se hicieron pagos, canjes, matrículas ni asistencias de alumnos reales. No se envió correo/WhatsApp, no se cambió contraseña y no se probó hardware NFC/cámara en cancha ni un ciclo físico completo sin red.
- La revisión visual usó fixtures sintéticos. El navegador de prueba tuvo un bloqueo con una confirmación nativa; se sustituyó por diálogo de página y el flujo se verificó además con pruebas del código y servidor. No se presenta como recorrido manual completo de cada botón autenticado.
- El advisor mantiene avisos genéricos sobre RPC SECURITY DEFINER (pasarelas explícitas con verificación de rol/token y search_path vacío), tablas privadas con RLS sin acceso directo, y protección de contraseñas filtradas desactivada en Auth. No se modificó esta configuración de cuenta ni se afirma que el sitio esté libre de todo riesgo.
- Los borradores de preinscripción conservan texto en este navegador hasta borrarlos o enviar; no contienen las fotos de DNI ni voucher. En un equipo compartido conviene borrar el borrador desde el formulario.

## Reproducción

Ejecutar node scripts/audit-routes.cjs --live, node scripts/test-audit-frontends.cjs y node scripts/test-coach-admin-notifications.cjs. Los SQL de prueba son exclusivamente transaccionales y deben terminar en ROLLBACK. No ejecutar pruebas que creen datos reales para validar cobros.
