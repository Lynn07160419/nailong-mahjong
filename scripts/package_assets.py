from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parent.parent
destination = root / 'assets' / 'nailong-mahjong-assets.zip'
paths = sorted((root / 'assets' / 'tiles').glob('*'))
paths += sorted((root / 'assets' / 'sprites').glob('*.png'))
paths += [root / 'assets' / 'preview' / 'full-set.png', root / 'assets' / 'generated' / 'prompts.json', root / 'DESIGN.md']
with ZipFile(destination, 'w', ZIP_DEFLATED, compresslevel=6) as output:
    for path in paths:
        output.write(path, str(path.relative_to(root)))
print(f'Packed {len(paths)} files: {destination} ({destination.stat().st_size / 1024 / 1024:.1f} MB)')
