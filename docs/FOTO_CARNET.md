# Foto carné opcional

En el primer paso de inscripción, «Foto carné» permite abrir la cámara o elegir un JPG, PNG o WebP (hasta 15 MB). Incluye guía de rostro y hombros, zoom y desplazamiento. «Usar esta foto» confirma el recorte a JPEG de 480 × 640; las guías y metadatos del archivo original no se guardan.

La foto requiere que el administrador confirme la autorización del apoderado para la ficha. Esa declaración no autoriza publicaciones ni sustituye el respaldo de autorización de la academia. La cámara se cierra al capturar, cambiar de paso, cerrar el panel, salir del diálogo u ocultar la página. Se puede completar la inscripción sin foto.

## Activación del guardado

Aplicar manualmente `migrations/20261206_student_photos.sql` en Supabase SQL Editor, después de comprobar el registro explícito de administradores en `private.admin_users` y la función `private.is_admin()`. Esta migración no se ejecuta al hacer push.

Las imágenes quedan en `private.student_photos`, sin acceso directo para `anon` o `authenticated`. Las funciones `admin_guardar_foto_alumno` y `admin_foto_alumno` exigen un administrador registrado. Se conserva la fecha declarada de autorización y el usuario que guardó la imagen. La ficha consulta la foto por separado; no se añade al listado de alumnos ni al portal público. El tamaño máximo por imagen es 250.000 caracteres.

Si falla el guardado de la foto (incluida una migración aún no aplicada), la inscripción sigue registrada. La pantalla final permite reintentar solo la foto o descargarla. No debe repetirse la inscripción. La foto permanece únicamente en memoria hasta salir o iniciar otro registro; no se incorpora al borrador local.

## Validación

Se probó el registro sin foto, selección de archivo, confirmación del recorte, revocación de autorización, cámara simulada, permisos denegados, reintento sin duplicar al alumno y visualización en la ficha con servicios simulados. La cámara física y la integración con Supabase de producción no se han probado.

La migración se ejecutó dos veces en PostgreSQL local mediante PGlite: acceso permitido al administrador registrado, rechazo de usuarios anónimos y no administradores, acceso directo a tabla bloqueado, autorización obligatoria, límite de tamaño y borrado en cascada comprobados.
