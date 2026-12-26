import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const [
  worktree,
  baselineFile,
  fixtureFile = '/tmp/opencode/drainage-diagnostic-data.json',
  outputFile = '/tmp/opencode/climate-drainage-stage-outputs.html',
] = process.argv.slice(2);
const { analyzeDrainage, analyzeErosionDrainage, analyzeBasinDrainage } =
  await import(pathToFileURL(`${worktree}/src/core/hydrology/drainage.ts`));
const { analyzeDrainage: previous } = await import(pathToFileURL(baselineFile));
const fixtures = JSON.parse(readFileSync(fixtureFile, 'utf8'));
const cases = fixtures.map(({ kind, width, height, elevation, seaLevel }) => {
  const input = {
    size: { width, height },
    elevation: Float32Array.from(elevation),
    seaLevel,
    neighbor(index, dx, dy) {
      const row = Math.floor(index / width) + dy;
      return row < 0 || row >= height ? -1 : row * width + (index % width + dx + width) % width;
    },
  };
  const expected = previous(input);
  const full = analyzeDrainage(input);
  const erosion = analyzeErosionDrainage(input);
  const basin = analyzeBasinDrainage(input);
  assert.deepEqual(full, expected);
  for (const projection of [erosion, basin]) {
    for (const [key, value] of Object.entries(projection)) {
      assert.deepEqual(value, expected[key]);
    }
  }
  return {
    kind, width, height, elevation, seaLevel,
    catchment: Array.from(erosion.catchment),
    poolDepth: Array.from(basin.poolDepth),
    basinId: Array.from(basin.basinId),
  };
});

const names = {
  seam: 'Wrapped channel to ocean',
  bowl: 'Closed bowl and saddle',
  coequal: 'One basin, two sea outlets',
};
const panels = cases.map(({kind, width, height, elevation, seaLevel, catchment, poolDepth, basinId}) => {
  const grid = (values, color) => `<div class="grid" style="--columns:${width}">${values.map((value, i) => {
    const isOcean = elevation[i] <= seaLevel;
    const fill = isOcean ? '#b2d7ed' : `color-mix(in srgb, ${color} ${65 * value / Math.max(1, ...values)}%, #f8f6eb)`;
    return `<span style="background:${fill}" class="${basinId[i] >= 0 ? 'basin' : ''}">${value}</span>`;
  }).join('')}</div>`;
  assert.equal(catchment.length, width * height);
  return `<article><h2>${names[kind]}</h2><div class="pair">
    <section><h3>Contributing land cells</h3>${grid(catchment, '#63ae85')}</section>
    <section><h3>Potential pool depth</h3>${grid(poolDepth, '#ac93ce')}</section>
    </div></article>`;
});

writeFileSync(outputFile, `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>Drainage stage outputs</title>
<style>
body{font:16px system-ui;background:#f4f2e9;color:#17342a;max-width:1000px;margin:32px auto;padding:0 24px}
h1{font:36px Georgia;margin:0}p{margin:10px 0 22px}
article{background:#fffdf6;border:1px solid #d2d9cc;border-radius:10px;margin:12px 0;padding:12px 20px}
h2{font-size:18px;margin:0 0 8px}h3{font-size:14px;margin:0 0 6px;font-weight:500}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:20px}
.grid{display:grid;grid-template-columns:repeat(var(--columns), 36px);gap:3px}
.grid span{height:27px;display:grid;place-items:center;border:1px solid #d4d9cc;border-radius:4px;font-size:13px}
.grid .basin{border:2px solid #77529c;height:25px}
</style>
<h1>Drainage stage outputs</h1>
<p>Three fixtures. Every returned array exactly matches the previous full analyzer.<br>
Blue cells are ocean. Outlined cells belong to a filled basin.</p>
${panels.join('\n')}
<p>At 2048²: erosion avoids 48 MiB of derived arrays; basin analysis avoids 16 MiB of catchment.</p>
</html>`);
console.log('All seven legacy arrays and both consumer projections match on all 3 rendered fixtures.');
