"""Hojas estáticas para reproducir los cuadros de Jota una sola vez en canvas."""
from pathlib import Path
from PIL import Image, ImageOps
import argparse,json

REPO=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser()
parser.add_argument('--source-root',type=Path,default=REPO.parents[1]/'IDENTIDAD_VISUAL/MASCOTA_JOTA/ANIMACION_CUADRO_A_CUADRO')
args=parser.parse_args()
items=[('dribling','09_DRIBLING_CON_ROSTRO','Dribling'),('lamine','10_LAMINE_YAMAL','Pasito Lamine'),('siuu','05_SIUU','¡SIUU!'),('six-seven','06_SIX_SEVEN','Six Seven'),('trofeo','11_TROFEO_CAMPEON','Campeón'),('dominadas','03_DOMINADAS','Dominadas'),('regate','02_REGATE','Regate'),('muecas','07_MUECAS_MIRADAS','Muecas'),('saludo','04_SALUDO_ACTUADO','Saludo'),('remate','08_REMATE_GOL','Remate a gol')]
dest=REPO/'img/jota-anim'; data={'cell':320,'columns':4,'clips':{}}
for slug,folder,label in items:
 source=args.source_root/folder
 frames=sorted((source/'CUADROS_PNG').glob('*.png'))
 report=json.loads((source/'VALIDACION.json').read_text())
 assert len(frames)==report['drawings']
 durations=report.get('frame_durations_ms',[80]*len(frames))
 assert len(durations)==len(frames)
 sheet=Image.new('RGBA',(1280,((len(frames)+3)//4)*320))
 for i,path in enumerate(frames):
  frame=ImageOps.contain(Image.open(path).convert('RGBA'),(320,320),Image.Resampling.LANCZOS)
  tile=Image.new('RGBA',(320,320),'white' if slug=='remate' else (0,0,0,0))
  tile.alpha_composite(frame,((320-frame.width)//2,(320-frame.height)//2))
  sheet.alpha_composite(tile,((i%4)*320,(i//4)*320))
 name=slug+'-frames.webp'; sheet.save(dest/name,quality=84,method=4)
 check=Image.open(dest/name); assert check.n_frames==1 and check.size==sheet.size
 data['clips'][slug]={'label':label,'file':name,'frames':len(frames),'durations':durations}
(dest/'sequences.json').write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'clips':len(items),'frames':sum(x['frames'] for x in data['clips'].values()),'bytes':sum((dest/x['file']).stat().st_size for x in data['clips'].values())}))
