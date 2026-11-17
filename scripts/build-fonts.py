"""Self-host Noto Sans SC, with a small common/UI subset and a rare-character fallback.
Usage: python build-fonts.py /path/to/NotoSansSC[wght].ttf
Requires fonttools and brotli. Download the source and OFL from google/fonts.
"""
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools import subset
import sys

root=Path(__file__).resolve().parent.parent
source=Path(sys.argv[1])
dest=root/'assets/fonts'
dest.mkdir(exist_ok=True)
common=set(range(32,127))
for high in range(0xb0,0xd8):
    for low in range(0xa1,0xff):
        try: common.update(map(ord,bytes([high,low]).decode('gb2312')))
        except UnicodeDecodeError: pass
for folder in ['game','server']:
    for path in (root/folder).glob('*'):
        if path.suffix in {'.js','.mjs'}: common.update(map(ord,path.read_text()))
available=set(TTFont(source).getBestCmap())
common &= available

def ranges(values):
    groups=[]
    for code in sorted(values):
        if groups and code==groups[-1][1]+1:groups[-1][1]=code
        else:groups.append([code,code])
    return ','.join('U+%X'%a+('-%X'%b if a!=b else '') for a,b in groups)

css=[]
for label,chars in [('ui',common),('extra',available-common)]:
    font=TTFont(source)
    opts=subset.Options();opts.flavor='woff2';opts.desubroutinize=True
    sub=subset.Subsetter(options=opts);sub.populate(unicodes=chars);sub.subset(font)
    font.flavor='woff2';name=f'noto-sans-sc-{label}-v1.woff2';font.save(dest/name)
    css.append("@font-face { font-family: 'Nai Sans'; font-style: normal; font-weight: 100 900; font-display: swap; src: url('../assets/fonts/"+name+"') format('woff2'); unicode-range: "+ranges(chars)+"; }")
    print(name,len(chars),(dest/name).stat().st_size)
css.append(':root { --font-ui: "Nai Sans", sans-serif; --heading: var(--font-ui); }\nbody, button, input, select { font-family: var(--font-ui); }\nhtml { text-size-adjust: 100%; -webkit-text-size-adjust: 100%; }')
(root/'game/fonts.css').write_text('\n'.join(css)+'\n')
