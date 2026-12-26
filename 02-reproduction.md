# Climate atlas evidence

Source revision: `ce35d244dbdef5a6868c1db5f842fc9617ec8cde`.
The tested tree was `959176d88c440950b395058358d749087a23726c`.

## Firefox walkthrough

1. Check out that revision with Node 24.16.0.
2. Run `npm ci`, `npm run build`, and `npm run preview`. Open the root route.
3. Set seed **37**, size **128 × 128**, sea level **30**, and dump rate **2×**.
4. Leave the default **five pairs** and switch among all four maps.
5. Start Rainfall replay. Pause during the first west-to-east frame and resume
   to see the east-to-west frame. Select **Show final map**.
6. Change to **one pair**. After Biomes reloads, select Rainfall.
7. Set the viewport to **400 CSS pixels** and confirm the map still fits.

Firefox 151 recorded the actual running production build at 1330 and 400 CSS
pixels. The capture checked that both open-water masks painted the same blue
cells in all four views and reported no horizontal overflow. The Rainfall map
shows coastal rain and broad dry interiors on its fixed, linear run scale.

## 2048² worker benchmark

The production worker used seed 17, size 2048 × 2048, sea level 30, dump rate
2×, and ten pairs. The machine used a Ryzen 5 4600H, Linux, and Firefox 151.

| Sample                    | Worker wall time |
| ------------------------- | ---------------- |
| Cold                      | 17.853 s         |
| Warm 1                    | 10.003 s         |
| Warm 2                    | 9.332 s          |
| Warm 3                    | 8.359 s          |
| Warm review target         | ≤10 s            |

All timed runs reused one worker. In the rapid-change scenario, both 2048²
requests were superseded and only a 128² result was accepted. The first warm
sample exceeded the target by 3 ms. The sampled incremental Firefox
process-tree PSS peaked at **638.9 MiB**, compared with the **512 MiB** review
target for client and worker combined. Process-tree PSS includes browser
overhead and is a proxy, not an isolated peak for those two components.
Firefox did not provide long-task or retained replay memory counts for this run.

To reproduce worker timing, copy `02-worker-benchmark.html` to the repository
root as `worker-benchmark.html`. Build that page as a separate Vite entry:

```sh
node --input-type=module -e 'import { build } from "vite"; await build({build:{rolldownOptions:{input:"worker-benchmark.html"},outDir:"benchmark-dist"}})'
npm exec -- vite preview --outDir benchmark-dist
```

Open `/worker-benchmark.html` in Firefox and run the following in the browser
console. Fill in the machine details before collecting comparison data.

```js
await window.runClimateBenchmark({
  cpu: 'CPU model',
  os: 'OS version',
  revision: 'ce35d244dbdef5a6868c1db5f842fc9617ec8cde',
  date: new Date().toISOString().slice(0, 10),
});
```

The linked JSON records wall time, heartbeat gaps, worker reuse, rapid
replacement, and process-tree PSS samples taken from Linux `/proc` every
250 ms. The browser entry alone records timings and heartbeat gaps.
