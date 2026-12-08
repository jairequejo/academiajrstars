"""Exporta recursos ligeros para la portada conservando los originales y sus cuadros."""
from pathlib import Path
import json
from PIL import Image, ImageOps

REPO = Path(__file__).resolve().parents[1]
SOURCE = REPO.parents[1] / 'IDENTIDAD_VISUAL/MASCOTA_JOTA/ANIMACION_CUADRO_A_CUADRO'
DEST = REPO / 'img/jota-landing'
DEST.mkdir(exist_ok=True)
catalog = {'cell': 320, 'columns': 4, 'clips': {}}
sizes = []

for slug, folder, label in [
    ('dribling', '09_DRIBLING_CON_ROSTRO', 'Dribling'),
    ('saludo', '04_SALUDO_ACTUADO', 'Saludo'),
    ('muecas', '07_MUECAS_MIRADAS', 'Muecas'),
]:
    source = SOURCE / folder
    frames = sorted((source / 'CUADROS_PNG').glob('*.png'))
    report = json.loads((source / 'VALIDACION.json').read_text())
    assert len(frames) == report['drawings']
    sheet = Image.new('RGBA', (1280, ((len(frames) + 3) // 4) * 320))
    for i, path in enumerate(frames):
        frame = ImageOps.contain(Image.open(path).convert('RGBA'), (320, 320), Image.Resampling.LANCZOS)
        tile = Image.new('RGBA', (320, 320))
        tile.alpha_composite(frame, ((320 - frame.width) // 2, (320 - frame.height) // 2))
        sheet.alpha_composite(tile, ((i % 4) * 320, (i // 4) * 320))
        if i == 0:
            tile.save(DEST / f'{slug}-poster.webp', quality=72, method=6)
    filename = f'{slug}-frames.webp'
    sheet.save(DEST / filename, quality=72, method=6)
    catalog['clips'][slug] = {
        'label': label, 'file': filename, 'frames': len(frames),
        'durations': report.get('frame_durations_ms', [80] * len(frames)),
    }
    assert len(catalog['clips'][slug]['durations']) == len(frames)
    sizes.append({'file': filename, 'before': (REPO / 'img/jota-anim' / filename).stat().st_size,
                  'after': (DEST / filename).stat().st_size})
(DEST / 'sequences.json').write_text(json.dumps(catalog, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')

# El mismo escudo se reutiliza en cabecera, menú y pie; no se redibuja.
logo = ImageOps.contain(Image.open(REPO / 'img/escudo-192.png'), (128, 128), Image.Resampling.LANCZOS)
logo.save(REPO / 'img/escudo-ui.webp', quality=90, method=6)
for orientation, widths in [('vertical', [720, 1122]), ('horizontal', [1280, 2055])]:
    original = Image.open(REPO / f'img/hero-jr-stars-{orientation}.png').convert('RGB')
    for width in widths:
        image = original.resize((width, round(original.height * width / original.width)), Image.Resampling.LANCZOS)
        for extension, options in [('avif', {'quality': 48, 'speed': 6}), ('webp', {'quality': 76, 'method': 6})]:
            output = REPO / f'img/hero-{orientation}-{width}-fast.{extension}'
            image.save(output, **options)
            sizes.append({'file': output.name, 'after': output.stat().st_size})
print(json.dumps(sizes, indent=2))
