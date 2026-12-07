# Animaciones de Jota para la web

WebP de 384 × 384 y su imagen estática `*-poster.webp`. La landing utiliza diez acciones: dribling con actuación facial, pasito Lamine, Siuu, six seven, trofeo, dominadas, regate, saludo, muecas y remate a gol.

Fuentes: `IDENTIDAD_VISUAL/MASCOTA_JOTA/ANIMACION_CUADRO_A_CUADRO/` en el proyecto JR Stars. El exportador `src/exportar_web.py` de esa biblioteca produce las versiones ligeras; los originales, cuadros y prompts se conservan allí.

`remate.webp` mantiene el arco y el fondo claro de la escena. Su contenido se ajusta conservando las proporciones. Las otras animaciones usan transparencia. Cada poster contiene un solo cuadro.

La landing carga los posters inicialmente y reproduce las secuencias que están a la vista. Se detiene al pausar, salir de pantalla, ocultar la pestaña o activar la preferencia de movimiento reducido. El usuario puede cambiar de gesto sin volver a activar el movimiento. El portal conserva su controlador `js/jota-anim.js`.
