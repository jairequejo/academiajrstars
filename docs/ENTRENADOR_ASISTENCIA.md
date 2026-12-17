# Asistencia del entrenador · 17 diciembre 2026

El portal abre en **Llamar lista**. Muestra hoy en America/Lima, aplica el grupo asignado al entrenador y activa Entrenan hoy. Filtros y opciones contiene botones de sede, días, turno y grupo, y el acceso opcional a mediciones. Cada fila permite marcar presente; para retirar una asistencia se confirma en un diálogo de hoy. QR/NFC se inicia al elegir esa pestaña.

Al tocar el nombre se abre la racha y las últimas 12 sesiones, solo de consulta. La racha usa el horario actual (LMV, LXS o MJS), desde la primera asistencia registrada, con un máximo de 365 días. Una sesión pasada sin registro interrumpe la racha; hoy pendiente no la interrumpe. Con horario desconocido muestra — y las fechas realmente registradas. No pretende reconstruir cambios históricos de horario ni cancelaciones de entrenamiento.

El marcado manual requiere conexión para confirmar conjuntamente la asistencia y cualquier aviso. Si `valid_until` venció hace **más de 15 días**, se guarda presente y un aviso privado al administrador en la misma transacción. El día 15 sigue dentro de la gracia. No se cambia la deuda ni se envía WhatsApp. El administrador ve el aviso en la campana, abre la ficha y puede marcarlo Revisado. Se actualiza al abrir, al volver al panel y cada minuto mientras está visible. Retirar la asistencia elimina su aviso vinculado. Un reintento no duplica la asistencia ni el aviso.

## Backend y permisos

`migrations/20261217082719_coach_today_attendance_alerts.sql` adapta las RPC existentes de marcar/quitar; rechaza ayer y fechas futuras antes de escribir. Mantiene el mecanismo existente de tokens de entrenador comprobados en `private.entrenador_id_from_token`. El nuevo historial exige ese mismo token. La tabla de avisos está en `private`, con RLS y sin acceso directo para anon/authenticated. Las RPC administrativas exigen `auth.uid()` y `private.is_admin()`.

Los avisos genéricos del advisor sobre SECURITY DEFINER son esperados para estas pasarelas: el entrenador usa tokens propios (no sesiones Auth); administración sí usa Auth y la lista administrativa existente. `search_path` está vacío y EXECUTE para PUBLIC está revocado. No se cambian las políticas de alumnos ni se aplica la migración histórica de lockdown.

## Validación

- `node --check` para JS y service workers; `git diff --check`.
- `node scripts/test-coach-admin-notifications.cjs`: carga y render de avisos, contador, nombres escapados, cambios de identificador y fallo temporal de red.
- `scripts/test-coach-attendance.sql`: ejecutar como transacción con rollback; crea únicamente fixtures sintéticos, prueba token inválido, ayer/mañana, gracia 15/16 días, reintentos, lectura/acuse administrativo, limpieza al retirar y racha según sesiones programadas. No deja alumnos ni asistencias de prueba.
- Revisión de navegador con fixtures sintéticos locales, sin marcar alumnos reales: móvil 390px y escritorio; marcado, búsqueda, filtros por botones, historial y medición opcional.
