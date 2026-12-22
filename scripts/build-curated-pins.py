#!/usr/bin/env python3
"""Compose Pins from real Etsy listing photos. Usage: build-curated-pins.py PHOTO_DIR FONTS_CSS
PHOTO_DIR holds <listing_id>-<rank>.jpg. Needs google-chrome and Pillow. Nothing is AI-generated here."""
import html, json, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image
src, fonts = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
root = Path(__file__).resolve().parent.parent
out = root / 'data' / 'curated-pins'
pins = json.loads((root / 'data' / 'curated-pins.json').read_text())['pins']
THEME = {  # background, ink, accent, headline font, small-text font
    'dark': ('#120d0c', '#f3e3c2', '#c9a25e', 'Cormorant Garamond', 'Cormorant Garamond'),
    'parchment': ('#e6d5ab', '#33241a', '#7c5526', 'Cormorant Garamond', 'Cormorant Garamond'),
    'cream': ('#f8efe6', '#2d2723', '#80552f', 'Cormorant Garamond', 'Josefin Sans'),
    'calm': ('#f8f0e4', '#4c4239', '#c8642a', 'Baloo 2', 'Nunito'),
}
tmp = Path(tempfile.mkdtemp())
def make(p):
    d = p['design']; bg, ink, acc, hf, sf = THEME[d['theme']]
    pics = ''
    for n, (photo, x0, y0, x1, y1) in enumerate(d['photos']):  # crop as fractions of the photo
        im = Image.open(src / photo).convert('RGB'); w, h = im.size
        f = tmp / f"{p['id']}-{n}.png"; im.crop((int(x0*w), int(y0*h), int(x1*w), int(y1*h))).save(f)
        pics += f'<img src="{f.as_uri()}">'
    e = html.escape
    page = f'''<!doctype html><meta charset=utf-8><link rel=stylesheet href="{fonts.as_uri()}"><style>
*{{box-sizing:border-box;margin:0}}body{{width:1000px;height:1500px;background:{bg};color:{ink};display:flex;flex-direction:column;overflow:hidden;font-family:'{sf}'}}
header{{padding:58px 60px 40px;text-align:center}}h1{{font:700 {d.get('size',88)}px/1.02 '{hf}';text-wrap:balance}}
header p{{font-size:36px;font-weight:600;color:{acc};margin-top:18px;line-height:1.25}}
main{{flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;justify-content:center;gap:18px}}main img{{display:block;width:100%;{'padding:0 34px;' if d['theme']=='cream' else 'mask-image:linear-gradient(transparent,#000 9%,#000 91%,transparent);' if d['theme'] in ('dark','parchment') else ''}}}
footer{{padding:32px 50px 40px;text-align:center;font-size:33px;font-weight:600}}footer b{{display:block;color:{acc};font-size:28px;margin-top:8px}}</style>
<header><h1>{e(d['headline'])}</h1><p>{e(d['sub'])}</p></header><main>{pics}</main><footer>{e(d['foot'])}<b>Bliss Fox Studio</b></footer>'''
    h = tmp / f"{p['id']}.html"; h.write_text(page); png = tmp / f"{p['id']}.png"
    subprocess.run(['google-chrome','--headless=new','--disable-gpu','--hide-scrollbars','--allow-file-access-from-files',f"--user-data-dir={tmp}/c-{p['id']}",'--window-size=1000,1500','--virtual-time-budget=4000',f'--screenshot={png}',h.as_uri()],check=True,capture_output=True,timeout=60)
    im = Image.open(png).convert('RGB'); assert im.size == (1000,1500), im.size
    im.save(out / p['image'], quality=90)
with ThreadPoolExecutor(3) as x: list(x.map(make, pins))
s = Image.new('RGB', (4*410, -(-len(pins)//4)*610), 'white')
for i, p in enumerate(pins): s.paste(Image.open(out/p['image']).resize((400,600)), (i%4*410+5, i//4*610+5))
s.save(tmp/'sheet.png'); print(tmp/'sheet.png')
