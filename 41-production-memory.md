# Firefox memory check on the uninstrumented atlas worker

Exact source: `87a7f0f6442c237482d0edbc1c4e9f596a1ff797`.
Firefox 151 headless on Linux, AMD Ryzen 5 4600H. Bundled production worker
and client on a benchmark page, with no worker phase markers. The page marks
only request and receipt; it does not retain prior maps, render a canvas,
or run replay. Two fresh profiles ran the same seed 17, 2048², sea level 30,
dump rate 2×, and ten pairs. Each profile reused one worker for cold plus
three warm runs.

| Run | Cold | Warm | Incremental tab PSS | Incremental Firefox tree PSS |
|---|---:|---|---:|---:|
| 1 | 15.024 s | 8.378 / 8.256 / 8.211 s | 549.66 MiB | 516.53 MiB |
| 2 | 14.778 s | 8.258 / 8.187 / 8.242 s | 544.74 MiB | 511.81 MiB |

All six warm wall times met the 10-second target. The process sampler used
a median 100.15–100.16 ms start gap and a maximum 101.90 ms gap. PSS is
relative to the median of five samples after the page loads, before the worker
is created. The tab proxy includes the dedicated worker and other allocations
in the same process; the tree includes unrelated Firefox processes.

The uninstrumented tab-process peaks were higher than on the two phase-marked
runs (488.30 and 492.96 MiB). These runs do not establish why the two setups
differ. The uninstrumented result does not establish a pass for the 512 MiB
combined client-and-worker target. Direct combined peak is unavailable.
Keep the release review unresolved until direct evidence or an explicit
budget decision.
