import sharp from 'sharp';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'..');
await mkdir(resolve(root,'assets/ui'),{recursive:true});
for(const [name,source] of [['naiwa','red'],['naigou','dog'],['naiji','chicken'],['naidan','egg']]){
  await sharp(resolve(root,`assets/sprites/${source}.png`)).resize({width:480,height:480,fit:'inside',withoutEnlargement:true}).webp({quality:88,alphaQuality:100}).toFile(resolve(root,`assets/ui/${name}.webp`));
}
console.log('Prepared four lightweight UI character assets from the original sprites.');
await import('./build-brand-icons.mjs');
