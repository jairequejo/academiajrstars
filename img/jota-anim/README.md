# Animaciones de Jota para la web

WebP de 384 × 384 y su imagen estática `*-poster.webp`. La landing utiliza diez acciones: dribling con actuación facial, pasito Lamine, Siuu, six seven, trofeo, dominadas, regate, saludo, muecas y remate a gol.

Fuentes: `IDENTIDAD_VISUAL/MASCOTA_JOTA/ANIMACION_CUADRO_A_CUADRO/` en el proyecto JR Stars. El exportador `src/exportar_web.py` de esa biblioteca produce las versiones ligeras; los originales, cuadros y prompts se conservan allí.

`remate.webp` mantiene el arco y el fondo claro de la escena. Su contenido se ajusta conservando las proporciones. Las otras animaciones usan transparencia. Cada poster contiene un solo cuadro.

La landing usa hojas estáticas `*-frames.webp` y `sequences.json` para dibujar los cuadros reales en canvas. Cada gesto se reproduce una sola vez al aparecer y conserva su último cuadro. `Repetir` o pulsar la mascota vuelve a animar el mismo gesto; `Otro gesto` reproduce el siguiente únicamente a petición del visitante. No hay cambio automático, bucle ni reinicio al volver a la sección. Ocultar la pestaña o salir de pantalla suspende el gesto y después continúa donde quedó.

La reproducción breve inicial fue solicitada expresamente por Jair; no se sustituye por un poster al detectar reducción de movimiento. No hay halo giratorio ni efectos CSS repetidos. Los posters quedan como alternativa si falla la carga de la animación. El portal conserva su controlador `js/jota-anim.js`.

Para regenerar las hojas desde los PNG originales: `python3 scripts/export-jota-frames.py` (ejecutar desde la raíz del repositorio web; permite `--source-root`). Los videos y sus prompts originales siguen en el proyecto de marca.
