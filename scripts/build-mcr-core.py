#!/usr/bin/env python3
"""Build the pinned WMO-calibrated core with Emscripten 3.1.74."""
import argparse, hashlib, json, shutil, subprocess, tempfile
from pathlib import Path
root=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser();parser.add_argument('--emcc',default='emcc');args=parser.parse_args()
version=subprocess.check_output([args.emcc,'--version'],text=True).splitlines()[0]
if '3.1.74' not in version:raise SystemExit('Expected Emscripten 3.1.74, got '+version)
source=root/'vendor/mahjong-algorithm';target=root/'server/vendor/mcr-core.mjs'
with tempfile.TemporaryDirectory(prefix='nai-mcr-build-') as tmp:
 work=Path(tmp)
 for p in source.iterdir():
  if p.suffix in ['.h','.cpp']: (work/p.name).write_text(p.read_text(encoding='utf-8-sig'))
 subprocess.run(['patch','-p1','-i',str(source/'wmo2014.patch')],cwd=work,check=True)
 subprocess.run([args.emcc,'-std=c++11','-O2','-DMAHJONG_ALGORITHM_ENABLE_SHANTEN','bridge.cpp','fan_calculator.cpp','shanten.cpp',
 '-s','MODULARIZE=1','-s','EXPORT_ES6=1','-s','ENVIRONMENT=node','-s','SINGLE_FILE=1','-s','FILESYSTEM=0','-s','ALLOW_MEMORY_GROWTH=1',
 '-s','EXPORTED_FUNCTIONS=["_mcr_eval","_mcr_distance","_mcr_fan_name","_mcr_fan_value","_mcr_fan_count","_malloc","_free"]',
 '-s','EXPORTED_RUNTIME_METHODS=["UTF8ToString"]','-o',str(target)],cwd=work,check=True)
metadata={'upstream':'https://github.com/summerinsects/mahjong-algorithm','commit':'44a178af08bf11f82a8993fddbe2fe8876ddd8f3','ruleSetId':'mcr-wmo2014-v1','compiler':version,'artifactSha256':hashlib.sha256(target.read_bytes()).hexdigest(),'patchSha256':hashlib.sha256((source/'wmo2014.patch').read_bytes()).hexdigest()}
(root/'server/vendor/mcr-core-version.json').write_text(json.dumps(metadata,ensure_ascii=False,indent=2)+'\n')
print(metadata)
