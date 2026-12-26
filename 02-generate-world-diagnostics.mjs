import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { deflateSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';

const root = path.resolve(process.argv[2] ?? '.');
const out = path.resolve(process.argv[3] ?? './climate-diagnostics');
const sourceRevision = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
fs.mkdirSync(out, { recursive: true });
const require = createRequire(path.join(root, 'package.json'));
const { createServer } = await import(pathToFileURL(require.resolve('vite')).href);
const server = await createServer({ root, configFile: path.join(root, 'vite.config.ts'), server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
try {
  const { createClimateModel } = await server.ssrLoadModule('/src/core/explorer/model.ts');
  const { paintLayer } = await server.ssrLoadModule('/src/core/map/layers.ts');
  const layers = ['altitude', 'temperature', 'rainfall', 'biomes'];
  const labels = ['Altitude', 'Temperature', 'Rainfall', 'Biomes'];
  const seeds = [1, 17, 29, 37];
  const cases = [...seeds.map(seed => ({ seed, seaLevel: 30, label: `seed ${seed}` })), { seed: 1, seaLevel: 0, label: 'sea level 0 (low extreme)' }, { seed: 1, seaLevel: 100, label: 'sea level 100 (high extreme)' }];
  const samples = [];
  const paintStats = [];
  const pct = (a, p) => { if (!a.length) return null; const sorted = [...a].sort((x,y)=>x-y); const x=(sorted.length-1)*p; const lo=Math.floor(x), hi=Math.ceil(x); return sorted[lo]+(sorted[hi]-sorted[lo])*(x-lo); };
  const mean = a => a.length ? a.reduce((x,y)=>x+y,0)/a.length : null;
  for (const c of cases) {
    const settings = { width: 128, height: 128, seed: c.seed, seaLevel: c.seaLevel, dumpRate: 2, passes: 5 };
    const world = createClimateModel().runWorld(settings, () => {});
    const landElev=[], landTemp=[], landRain=[], seam=[], interior=[];
    const biomeCounts=Array(18).fill(0); let land=0, water=0, maxRain=0;
    for(let y=0;y<128;y++) for(let x=0;x<128;x++) {
      const i=y*128+x;
      biomeCounts[world.biomeIds[i]]++;
      if(world.waterMask[i]) water++; else { land++; landElev.push(world.elevation[i]); landTemp.push(world.temperature[i]); landRain.push(world.rainfall[i]); maxRain=Math.max(maxRain,world.rainfall[i]); }
      const right=y*128+((x+1)%128), grad=Math.abs(world.elevation[right]-world.elevation[i]);
      if(x===127) seam.push(grad); else interior.push(grad);
    }
    const counts = { water: biomeCounts[0], peatland: biomeCounts[3], marsh: biomeCounts[4], swamp: biomeCounts[5] };
    const scale={seaLevel:c.seaLevel,rainMaxVisibleLand:world.maximumLandRain,temperatureMin:-45,temperatureMax:40};
    const maps={};
    for(const layer of layers) {
      const pixels=paintLayer(layer,world,scale);
      let blue=0, mismatches=0;
      for(let i=0;i<world.waterMask.length;i++) {
        const o=i*4; const isBlue=pixels[o]===20&&pixels[o+1]===101&&pixels[o+2]===192&&pixels[o+3]===255;
        if(isBlue) blue++;
        if(isBlue !== (world.waterMask[i]!==0)) mismatches++;
      }
      maps[layer]=Buffer.from(pixels);
      paintStats.push({case:c.label,layer,blueWaterPixels:blue,waterPixels:water,waterPixelMismatches:mismatches});
    }
    samples.push({label:c.label,settings,landPixels:land,waterPixels:water,landFraction:land/16384,waterFraction:water/16384,landElevation:{min:Math.min(...landElev),p10:pct(landElev,.1),median:pct(landElev,.5),p90:pct(landElev,.9),max:Math.max(...landElev)},landTemperatureC:{min:Math.min(...landTemp),p10:pct(landTemp,.1),median:pct(landTemp,.5),p90:pct(landTemp,.9),max:Math.max(...landTemp)},landRainModelUnits:{min:landRain.length?Math.min(...landRain):null,p10:pct(landRain,.1),median:pct(landRain,.5),p90:pct(landRain,.9),max:landRain.length?Math.max(...landRain):null,mean:mean(landRain),maximumLandRain:world.maximumLandRain},biomeCounts,wetlandPixels:counts.peatland+counts.marsh+counts.swamp,wetlandFractionOfLand:land?(counts.peatland+counts.marsh+counts.swamp)/land:null,wetlandBiomePixels:{peatland:counts.peatland,marsh:counts.marsh,swamp:counts.swamp},horizontalReliefGradientAbs:{seamMean:mean(seam),interiorMean:mean(interior),seamP90:pct(seam,.9),interiorP90:pct(interior,.9),seamSamples:seam.length,interiorSamples:interior.length}, maps });
  }
  const crcTable=Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1);return c>>>0;});
  const crc=buf=>{let c=0xffffffff;for(const b of buf)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;};
  const chunk=(type,data)=>{const t=Buffer.from(type);const len=Buffer.alloc(4);len.writeUInt32BE(data.length);const body=Buffer.concat([t,data]);const sum=Buffer.alloc(4);sum.writeUInt32BE(crc(body));return Buffer.concat([len,body,sum]);};
  const png=(w,h,rgba)=>{const rows=Buffer.alloc((w*4+1)*h);for(let y=0;y<h;y++){const dst=y*(w*4+1);rows[dst]=0;Buffer.from(rgba.buffer,rgba.byteOffset+y*w*4,w*4).copy(rows,dst+1);}const hdr=Buffer.alloc(13);hdr.writeUInt32BE(w,0);hdr.writeUInt32BE(h,4);hdr[8]=8;hdr[9]=6;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);};
  for(const sample of samples) for(const layer of layers) sample.maps[layer]=`data:image/png;base64,${png(128,128,sample.maps[layer]).toString('base64')}`;
  const json={sourceRevision,settingsBase:{width:128,height:128,dumpRate:2,passes:5},seedCases:seeds,extremeCases:[{seed:1,seaLevel:0},{seed:1,seaLevel:100}],fieldUnits:{elevation:'normalized world elevation units',temperature:'°C seasonal mean',rainfall:'model units total delivered over both representative seasons; not mm',wetland:'biome IDs 3/4/5 (peatland/marsh/swamp)'},gradientDefinition:'absolute difference in elevation across horizontal cardinal neighbors; seam is x=127↔0, interior includes other 127 horizontal pairs per row',paintWaterColorRgb:[20,101,192],paintLayerStats:paintStats,samples:samples.map(({maps,...s})=>s)};
  fs.writeFileSync(path.join(out,'diagnostics.json'),JSON.stringify(json,null,2)+'\n');
  const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const cellW=160, cellH=177, marginL=220, marginT=88, cols=4, rows=samples.length;
  let svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${marginL+cols*cellW+20}" height="${marginT+rows*cellH+20}" viewBox="0 0 ${marginL+cols*cellW+20} ${marginT+rows*cellH+20}"><rect width="100%" height="100%" fill="#f7f4ee"/><style>text{font-family:system-ui,sans-serif;fill:#1d2927}.title{font-size:22px;font-weight:700}.sub{font-size:12px;fill:#465652}.row{font-size:13px;font-weight:600}.col{font-size:13px;font-weight:700}</style><text x="20" y="30" class="title">Generated-world diagnostics · real model + paintLayer output</text><text x="20" y="52" class="sub">128² · dump rate 2× · 5 pass pairs · seeds 1, 17, 29, 37 at sea level 30; final rows are sea-level extremes</text>`;
  labels.forEach((l,i)=>svg+=`<text x="${marginL+i*cellW+64}" y="78" class="col">${l}</text>`);
  samples.forEach((s,r)=>{const y=marginT+r*cellH;svg+=`<text x="16" y="${y+15}" class="row">${esc(s.label)}</text><text x="16" y="${y+33}" class="sub">land ${(s.landFraction*100).toFixed(1)}% · wetland ${s.wetlandPixels}</text>`;layers.forEach((l,i)=>{const x=marginL+i*cellW;svg+=`<image x="${x}" y="${y}" width="128" height="128" href="${s.maps[l]}" image-rendering="pixelated"/><rect x="${x}" y="${y}" width="128" height="128" fill="none" stroke="#8b9691" stroke-width="1"/>`});});
  svg+='</svg>\n';fs.writeFileSync(path.join(out,'world-panels.svg'),svg);
  console.log(JSON.stringify({count:samples.length, output:out, summary:samples.map(({label,landFraction,waterFraction,wetlandPixels,wetlandFractionOfLand,landRainModelUnits,horizontalReliefGradientAbs})=>({label,landFraction,waterFraction,wetlandPixels,wetlandFractionOfLand,rain:landRainModelUnits,seamVsInterior:horizontalReliefGradientAbs}))},null,2));
} finally { await server.close(); }
