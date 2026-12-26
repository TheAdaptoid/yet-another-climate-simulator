# Firefox phase trace: defer final drainage until water balance

## Setup

Firefox 151, headless, Ubuntu/Linux on Ryzen 5 4600H. Seed 17, 2048 × 2048 cells, sea level 30, dump rate 2×, 10 pairs. One cold and three warm requests reused one worker per fresh profile. The control is atlas source `b5aed5b`; both variants were built with identical scratch-only phase markers. The candidate moves climate and its checkpoint immediately before final drainage. The phase page uses the production worker and client; it does not draw the atlas, retain prior maps in app state, or run replay.

| Run order | Control warm wall time (s) | Candidate warm wall time (s) | Control tab PSS | Candidate tab PSS | Control tree PSS | Candidate tree PSS |
|---|---|---|---:|---:|---:|---:|
| Control first | 8.275 / 8.368 / 8.240 | 8.247 / 8.255 / 8.318 | 630.0 MiB | 486.0 MiB | 597.8 MiB | 452.2 MiB |
| Candidate first | 8.214 / 8.185 / 8.208 | 8.394 / 8.297 / 8.269 | 633.9 MiB | 529.9 MiB | 603.2 MiB | 499.1 MiB |

Memory numbers are incremental sampled Linux PSS above the median of five pre-compute samples. Read-start gaps were about 100 ms. All six candidate warm samples met the wall-time target. The observed tab proxy fell by 144.0 and 104.0 MiB respectively, though the second candidate sample remained above the numeric 512 MiB threshold.

Both control peaks fell within rainfall on the third warm run. Both candidate tab peaks fell within wetland classification on the third warm run, while both candidate tree peaks straddled a stage boundary. Process PSS reflects resident pages, including allocator pages that may survive after arrays become unreachable. Temporal attribution does not identify the responsible allocation stack. The warm control's rainfall peak fell from 630.0 to 297.5 MiB between two consecutive tab samples within the same phase.

Final drainage's five output arrays use 80 MiB at 2048². Deferral changes their lifetime relative to climate; it neither avoids their allocation nor establishes that they explain the entire observed difference. The direct combined client/worker peak remained unavailable. The release gate is unresolved.

## Correctness

Compared all delivered world fields and 62 replay frames byte-for-byte across six runs, including 1/5/10 pairs, sea levels 0/30/100, and two seeds. Preliminary erosion drainage remains before erosion, and water balance still receives the same final drainage and climatic inputs. Cancellation after climate skips final drainage.
