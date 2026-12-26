import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const source = resolve(process.argv[2] ?? 'src/core/hydrology/drainage.ts');
const output = resolve(process.argv[3] ?? 'drainage-diagnostic');
const { analyzeDrainage } = await import(pathToFileURL(source).href);

function fixture(kind) {
  const width = kind === 'coequal' ? 5 : 7;
  const height = kind === 'coequal' ? 3 : 5;
  const elevation = new Array(width * height).fill(kind === 'seam' ? 60 : 50);
  let seaLevel = kind === 'seam' ? 30 : 0;
  if (kind === 'seam') {
    elevation[2 * width] = 20;
    elevation[2 * width + 6] = 45;
    elevation[2 * width + 5] = 50;
  } else if (kind === 'bowl') {
    elevation[1] = 0;
    elevation[2] = 30;
    elevation[3] = 30;
    elevation[2 * width + 2] = 20;
    elevation[2 * width + 3] = 10;
    elevation[2 * width + 4] = 20;
    elevation[1 * width + 3] = 30;
    elevation[3 * width + 3] = 30;
  } else {
    seaLevel = 30;
    elevation.splice(0, elevation.length, ...[
      0, 80, 80, 80, 0,
      35, 80, 80, 80, 35,
      31, 31, 31, 31, 31,
    ]);
  }
  const neighbor = (index, dx, dy) => {
    const x = index % width;
    const y = Math.floor(index / width) + dy;
    const nextX = x + dx;
    if (y < 0 || y >= height) return -1;
    if (nextX < 0 || nextX >= width) {
      if (kind === 'bowl') return -1;
      return y * width + (nextX + width) % width;
    }
    return y * width + nextX;
  };
  const result = analyzeDrainage({
    size: { width, height },
    elevation: new Float32Array(elevation),
    seaLevel,
    neighbor,
  });
  return { width, height, elevation, result, neighbor, seaLevel };
}

function cellColor(value, max, palette) {
  const ratio = max === 0 ? 0 : value / max;
  const [low, high] = palette;
  const channel = (a, b) => Math.round(a + (b - a) * ratio);
  return `rgb(${channel(low[0], high[0])},${channel(low[1], high[1])},${channel(low[2], high[2])})`;
}

function renderPanel(data, mode, title) {
  const { width, height, elevation, result, neighbor, seaLevel } = data;
  const cell = 46;
  const pad = 22;
  const maxCatchment = Math.max(...result.catchment);
  const maxDepth = Math.max(...result.poolDepth);
  let body = '';
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      const value = mode === 'catchment' ? result.catchment[index] : result.poolDepth[index];
      const water = elevation[index] <= seaLevel;
      const basin = result.basinId[index] >= 0;
      const fill = mode === 'catchment'
        ? cellColor(value, maxCatchment, [[238, 241, 230], [38, 103, 72]])
        : (water ? '#80b6d9' : cellColor(value, maxDepth, [[244, 240, 226], [173, 84, 180]]));
      const px = pad + x * cell;
      const py = 40 + y * cell;
      body += `<rect x="${px}" y="${py}" width="${cell}" height="${cell}" rx="3" fill="${fill}" stroke="${basin ? '#be7b2e' : '#d2d2c9'}" stroke-width="${basin ? 2.5 : 1}"/>`;
      if (mode === 'arrows') {
        const target = result.downstream[index];
        if (target >= 0) {
          const tx = target % width;
          const ty = Math.floor(target / width);
          const sx = px + cell / 2;
          const sy = py + cell / 2;
          const ex = pad + tx * cell + cell / 2;
          const ey = 40 + ty * cell + cell / 2;
          if (Math.abs(tx - x) > 1) {
            const right = pad + width * cell - 2;
            const left = pad + 2;
            body += `<path d="M ${sx} ${sy} L ${right} ${sy - 8} M ${left} ${ey + 8} L ${ex} ${ey}" fill="none" stroke="#274c3d" stroke-width="2.5" marker-end="url(#arrow)"/>`;
          } else {
            body += `<line x1="${sx}" y1="${sy}" x2="${ex}" y2="${ey}" stroke="#274c3d" stroke-width="2" marker-end="url(#arrow)"/>`;
          }
        }
      }
      if (mode !== 'arrows') {
        body += `<text x="${px + cell / 2}" y="${py + cell / 2 + 5}" text-anchor="middle" font-size="14" fill="#1e2b25">${value}</text>`;
      }
    }
  }
  return `<svg width="${pad * 2 + width * cell}" height="${40 + height * cell + 15}" viewBox="0 0 ${pad * 2 + width * cell} ${40 + height * cell + 15}"><defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8z" fill="#274c3d"/></marker></defs><text x="${pad}" y="25" font-family="sans-serif" font-size="16" font-weight="700" fill="#27392e">${title}</text>${body}</svg>`;
}

const sections = [];
for (const kind of ['seam', 'bowl', 'coequal']) {
  const data = fixture(kind);
  const title = kind === 'seam'
    ? 'Wrapped channel → water'
    : kind === 'bowl'
      ? 'Closed bowl + saddle'
      : 'Coequal spill, two sea terminals';
  sections.push(`<section><h2>${title}</h2><div class="panels">${renderPanel(data, 'arrows', 'Drainage arrows')}${renderPanel(data, 'catchment', 'Contributing land cells')}${renderPanel(data, 'pool', 'Pool depth (world units)')}</div></section>`);
}
const html = `<!doctype html><html><head><meta charset="utf-8"><title>Drainage diagnostic</title><style>body{font-family:system-ui,sans-serif;background:#f5f3eb;color:#1e2b25;margin:28px}h1{font-family:Georgia,serif;margin-bottom:5px}p{color:#52645a;margin-top:0}.panels{display:flex;gap:14px;flex-wrap:wrap}section{margin:24px 0;background:#fffdf6;padding:18px;border:1px solid #d9d8cf;border-radius:10px}h2{font-size:18px;margin:0 0 10px}.panels svg{background:#fff;padding:6px;border:1px solid #ebe8dd;border-radius:6px}</style></head><body><h1>Drainage & basin diagnostics</h1><p>Real output from analyzeDrainage · 7 × 5 fixtures · arrows, land contributing count, and finite pool depth</p>${sections.join('')}</body></html>`;
await writeFile(`${output}.html`, html);
const exported = ['seam', 'bowl', 'coequal'].map((kind) => {
  const data = fixture(kind);
  return {
    kind,
    width: data.width,
    height: data.height,
    elevation: data.elevation,
    seaLevel: data.seaLevel,
    downstream: Array.from(data.result.downstream),
    catchment: Array.from(data.result.catchment),
    poolDepth: Array.from(data.result.poolDepth),
    basinId: Array.from(data.result.basinId),
  };
});
await writeFile(`${output}-data.json`, JSON.stringify(exported));
