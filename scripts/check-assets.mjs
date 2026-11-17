import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';
const root=resolve(import.meta.dirname,'..');
const dir=resolve(root,'assets/tiles');
const manifest=JSON.parse(await readFile(resolve(dir,'manifest.json'),'utf8'));
const deck=JSON.parse(await readFile(resolve(dir,'deck-144.json'),'utf8'));
assert.equal(manifest.tiles.length,43);
assert.equal(deck.length,144);
assert.equal(new Set(deck.map(t=>t.instanceId)).size,144);
assert.equal(manifest.tiles.filter(t=>t.suit!=='back').length,42);
const expected={dots:9,bamboo:9,wan:9,honors:7,flowers:8,back:1};
for(const [suit,count] of Object.entries(expected))assert.equal(manifest.tiles.filter(t=>t.suit===suit).length,count,suit);
for(const tile of manifest.tiles){
  assert.equal(deck.filter(t=>t.faceId===tile.id).length,tile.copies,`${tile.id}: copies`);
  const svg=await readFile(resolve(dir,`${tile.id}.svg`),'utf8');
  assert(!/href="https?:/.test(svg),`${tile.id}: remote dependency`);
  if(tile.pipCount)assert.equal((svg.match(/data-part="pip"/g)||[]).length,tile.rank,`${tile.id}: visual pip count`);
  const png=await sharp(resolve(dir,`${tile.id}.png`)).metadata();
  assert.equal(png.width,512,tile.id);assert.equal(png.height,704,tile.id);
  assert(png.hasAlpha,`${tile.id}: transparency`);
  assert(tile.atlas.x+256<=manifest.atlas.width);assert(tile.atlas.y+352<=manifest.atlas.height);
}
console.log('PASS: 42 unique faces + 1 back; 144 unique instances; 1–9 dots/bamboo counts; all PNGs 512×704 with alpha; all SVGs self-contained.');
