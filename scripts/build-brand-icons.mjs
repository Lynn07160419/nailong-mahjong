import sharp from 'sharp';
import {resolve} from 'node:path';

const directory=resolve(import.meta.dirname,'../assets/ui');
// Reuse the approved egg artwork for browser and home-screen icons.
for(const size of [64,180,192,512]){
  const egg=await sharp(resolve(directory,'naidan.webp'))
    .resize({width:Math.round(size*.72),height:Math.round(size*.72),fit:'inside'})
    .png().toBuffer();
  await sharp({create:{width:size,height:size,channels:4,background:size===64?'#00000000':'#ffd84d'}})
    .composite([{input:egg,gravity:'centre'}]).png()
    .toFile(resolve(directory,`icon-${size}.png`));
}
