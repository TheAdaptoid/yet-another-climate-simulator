# Firefox phase traces: reuse the first-season saturation buffer

Water balance now replaces each cell’s first-season saturation with final
soil wetness after wetland classification has read both seasonal values.
This avoids one full Float32 allocation, 16 MiB at 2048². All three water
balance results matched byte for byte over 200 synthetic cases, and the
generated world fields and 62 replay frames matched over six actual runs.

## Instrumented Firefox

Firefox 151, Ryzen 5 4600H, seed 17, 2048², sea level 30, dump rate 2×,
ten pairs. Each fresh profile performed cold plus three warm requests on
one worker. PSS readings are incremental above the pre-compute median.

| Scratch configuration | Warm times (s) | Sampled tab PSS | Sampled tree PSS | Tab peak phase |
|---|---|---:|---:|---|
| Deferred drainage, sample 1 | 8.247 / 8.255 / 8.318 | 486.04 MiB | 452.23 MiB | Warm 3 wetland classification |
| Deferred drainage, sample 2 | 8.394 / 8.297 / 8.269 | 529.86 MiB | 499.15 MiB | Warm 3 wetland classification |
| Reused wetness, sample 1 | 8.268 / 8.321 / 8.294 | 488.30 MiB | 456.08 MiB | Warm 3 rainfall |
| Reused wetness, sample 2 | 8.259 / 8.196 / 8.301 | 492.96 MiB | 460.55 MiB | Warm 3 rainfall |

The two reuse runs were sequential follow-ups, not a new order-balanced
trial. They show both sampled tab peaks below 512 MiB and a change in
the sampled peak phase. The earlier deferred-drainage range overlaps
the new range, so this does not establish a reproducible peak reduction
by itself. Sampling gaps were about 100 ms and could miss shorter
peaks. This diagnostic does not render a canvas or measure direct
combined client/worker peak memory.
