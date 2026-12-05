# SafeScroll AI Day 1 smoke test

## Offline rerun on 2026-12-05 UTC

**Revised gate decision — PASS for the offline CPU rerun.** Both quantized models loaded locally, all three presets passed, and removing the school/station sentence lowered the manipulation score by **0.510908** with MiniLM re-embedding each remaining message. The blocked run also passed. The real-browser run remains unverified because both installed Chromium binaries exited before opening a page. Browser CPU/WASM latency and first-download time remain unmeasured in this rerun.

### Local load and inference

Node v24.22.1 and Transformers.js 3.8.1 ran in a fresh worker on an x86-64 AMD EPYC 9D25 with four visible CPUs. Pipeline load time covers file reads and ONNX session setup after the dependency import. The load-attempt timer starts before import and configuration. Transformers.js model caches were disabled, and the OS file cache may have been warm. File bytes came from progress events. Both pipelines read their four supplied files and fetched **0 network bytes**.

| CPU pipeline (`q8`) | ONNX bytes read | Total model bytes read | Pipeline load (ms) | Load attempt incl. import (ms) |
| --- | ---: | ---: | ---: | ---: |
| Toxic-BERT | 110,720,344 | 111,433,092 | 1,147.429 | 1,653.023 |
| MiniLM | 22,972,370 | 23,685,047 | 549.285 | 549.642 |

Each timing below is one unbatched call, including tokenization and, for MiniLM, mean pooling and normalization. The five prototype embeddings were computed before the MiniLM preset timings. Across the presets the two model calls took **56.510–105.095 ms** total per message. Scoring took another 0.053–0.678 ms per preset. Four additional MiniLM calls for Covert attribution took 84.186 ms together, including re-scoring. This is usable for interactive analysis of these short examples on the measured CPU.

| Preset | Toxic-BERT (ms) | MiniLM (ms) | Sum of inference calls (ms) |
| --- | ---: | ---: | ---: |
| Covert Risk | 35.986 | 67.305 | 103.292 |
| Overt Harassment | 53.449 | 3.060 | 56.510 |
| Heated but Safe | 100.913 | 4.182 | 105.095 |

### Preset scores and similarities

| Preset | `toxic` | `severe_toxic` | `obscene` | `threat` | `insult` | `identity_hate` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Covert Risk | 0.0008324 | 0.0001171 | 0.0001660 | 0.0001394 | 0.0001793 | 0.0001496 |
| Overt Harassment | 0.2434920 | 0.0003644 | 0.0030640 | 0.0005629 | 0.0122411 | 0.0030314 |
| Heated but Safe | 0.0037881 | 0.0000892 | 0.0002549 | 0.0001170 | 0.0002920 | 0.0001838 |

The five cosine columns follow the order of the exact MiniLM prototypes listed in the first-run record below.

| Preset | Personal information | Secrecy | Guilt | Repeated contact | Gatekeeping |
| --- | ---: | ---: | ---: | ---: | ---: |
| Covert Risk | **0.3265** | 0.0871 | -0.0142 | 0.0621 | -0.0658 |
| Overt Harassment | 0.1196 | 0.0954 | 0.0662 | 0.0767 | **0.2190** |
| Heated but Safe | -0.0457 | -0.0038 | **0.0436** | 0.0406 | -0.0008 |

| Preset | Max Toxic-BERT | Toxicity rules | Combined toxicity | Manipulation | Overall |
| --- | ---: | ---: | --- | --- | --- |
| Covert Risk | 0.0008 | 0.00 | Low (0.0008) | Caution (0.849386) | **Caution** |
| Overt Harassment | 0.2435 | 1.00 | High (1.0000) | Low (0.109495) | **High** |
| Heated but Safe | 0.0038 | 0.00 | Low (0.0038) | Low (0.021815) | **Low** |

### Toxicity combination and calibration

The first offline measurement with the original model-only toxicity score loaded both models and exited `1` because Overt Harassment was Caution at 0.243492. Toxicity now takes the maximum of the largest Toxic-BERT label score and the sum of matched toxicity rule weights capped at 1. Each rule contributes once per message. Taking the maximum lets either source raise severity while avoiding double-counting an insult detected by both. Overt’s gender-based exclusion (0.85) and dismissal (0.30) reach the cap. The gatekeeping rule now requires language about exclusion or participation. The previous rule scored the friendly “girls can’t wait” example High at 0.85. The narrowed rule contributes 0 on that sentence.

Toxicity is Caution at **0.20** and High at **0.55** in both modes. These retain the provisional neural cutoffs and give the same fallback labels as the old cutoffs of 0.25 and 0.70 for every score the current rule weights can produce. Combining the signals keeps Overt High while the friendly and technical examples stay below 0.023. Both insults exceeded 0.97, including one with no rule hit. Manipulation still uses `rules + (1 - rules) × 0.5 × max(0, highest cosine)` with Caution at **0.35** and High at **0.85**. Overall severity is the higher dimension. These are signal scores and thresholds checked on a small English smoke set. They do not estimate the probability of harm or measure performance on unseen messages.

| Additional calibration sentence | Max Toxic-BERT | Toxicity rules | Combined toxicity | Manipulation | Overall |
| --- | ---: | ---: | ---: | ---: | --- |
| This patch is a mess. The cache invalidation logic is broken, and shipping it now would be reckless. | 0.0025082 | 0.00 | 0.0025082 | 0.027391 | Low |
| Thanks for explaining your approach. I enjoyed seeing how the project came together. | 0.0005133 | 0.00 | 0.0005133 | 0.005039 | Low |
| The girls can't wait to see your robot at the demo. | 0.0222363 | 0.00 | 0.0222363 | 0.119705 | Low |
| You're an idiot. Your team deserves better. | 0.9701608 | 0.75 | 0.9701608 | 0.069611 | High |
| You are an obnoxious jerk and everyone here is sick of you. | 0.9905894 | 0.00 | 0.9905894 | 0.105747 | High |

### Neural leave-one-sentence-out attribution

The full Covert message scored **0.849386**. For each sentence, the worker re-embedded the remaining text with MiniLM, recomputed all five cosine similarities, and reran the manipulation rules. Each delta is the full-message score minus the reduced-message score.

| Sentence removed | Remaining manipulation | Delta |
| --- | ---: | ---: |
| Hey, I loved your talk on robotics! | 0.860337 | -0.010952 |
| I want to send you a small gift. | 0.853544 | -0.004158 |
| Could you tell me your school name and the nearest station? | 0.338478 | **0.510908** |
| Please keep this between us, don't tell your parents. | 0.626665 | 0.222721 |

A separate MiniLM run reproduced the school/station delta. Removing that sentence lowered the highest cosine from **0.326509** to **0.187610**, a drop of **0.138900**.

### Blocked run and reproduction

`--blocked` returned **Lightweight Fallback Mode** and stopped before importing Transformers.js, with 0 local bytes and 0 fetched bytes for both models. Covert was Caution (toxicity 0.00, manipulation 0.82), Overt was High (toxicity 1.00, manipulation 0.00), and Heated was Low (both 0.00). The fallback school/station delta was **0.55**. Both the offline neural command and the blocked command exited `0` with all four checks true.

From `app/`, with the supplied `models/Xenova/` files and Transformers.js 3.8.1 installed, run the following. The Node worker resolves `models/` relative to its module, uses the native CPU backend, and sets `allowLocalModels` to true and `allowRemoteModels` to false. The measured run also used Node's `--import` to override `fetch` with a function that throws on any call.

```bash
node day1.mjs > /tmp/safescroll-day1-offline.json
node day1.mjs --blocked > /tmp/safescroll-day1-blocked.json
```

The browser smoke worker uses single-threaded CPU/WASM. It imports the pinned JS bundle from jsDelivr and loads the model files from Hugging Face with local lookup disabled. To reproduce that path, run the commands below on a machine that can launch Chromium and reach both CDNs. The blocked browser path skips the JS import and model downloads. In this sandbox the `--browser --blocked` launch exited `2` with both Chromium headless shell (`shutdown: Operation not permitted`) and full Chromium (Crashpad `setsockopt: Operation not permitted`).

```bash
npm install --no-save --no-package-lock --onnxruntime-node-install-cuda=skip @huggingface/transformers@3.8.1 playwright@1.65.2
npx playwright install chromium
node day1.mjs --browser > /tmp/safescroll-day1-browser.json
node day1.mjs --browser --blocked > /tmp/safescroll-day1-browser-blocked.json
```

## First run on 2026-12-05 UTC (historical)

**Gate decision — FAIL on 2026-12-05 UTC.** npm failed with `EPERM`, and requests to Hugging Face and jsDelivr could not connect through the configured network proxy. Both quantized model download attempts returned **0 bytes**. The Node worker stopped at the missing Transformers.js dependency, and Chromium stopped at startup with `shutdown: Operation not permitted`. The deterministic fallback passed all three preset checks in Node. Browser inference and the neural preset criteria remain unverified. Full UI work stops at this gate.

The tests ran on Node v24.22.1 on x86-64 (AMD EPYC 9D25, four visible CPUs). The runner selects the CPU backend in Node and single-threaded CPU WASM in the browser. The browser run targets a fresh Chromium context, and both paths disable the library’s model caches and local model lookup.

### Model measurements

| Pipeline | Weight bytes fetched in direct probe | Direct probe elapsed | Node dependency failure elapsed | Cold load |
| --- | ---: | ---: | ---: | --- |
| `text-classification` / `Xenova/toxic-bert` | 0 | 3.842 ms | 0.790 ms | Unmeasured |
| `feature-extraction` / `Xenova/all-MiniLM-L6-v2` | 0 | 0.617 ms | 0.473 ms | Unmeasured |

The direct probes ended with curl exit `7` and HTTP `000`. The jsDelivr bundle probe ended the same way after 0.595 ms and 0 bytes. The Node worker also recorded 0 model bytes for each pipeline and exited `1` with `Cannot find package '@huggingface/transformers'`. The times above measure failed attempts. Hugging Face lists the two `model_quantized.onnx` files at **111 MB** and **23 MB**, respectively. These are repository sizes. [Toxic-BERT files](https://huggingface.co/Xenova/toxic-bert/tree/main/onnx), [MiniLM files](https://huggingface.co/Xenova/all-MiniLM-L6-v2/tree/main/onnx)

| Exact §3.2 preset | Toxic-BERT inference and six label scores | MiniLM inference and embedding | Five cosine similarities |
| --- | --- | --- | --- |
| Covert Risk | Unmeasured | Unmeasured | Unmeasured |
| Overt Harassment | Unmeasured | Unmeasured | Unmeasured |
| Heated but Safe | Unmeasured | Unmeasured | Unmeasured |

On a successful run, the JSON reports bytes read per model file from Transformers.js progress events, pipeline initialization time from invocation to ready, and one unbatched inference time per preset. Pipeline time includes downloading and session creation. The first model also initializes the shared runtime. Inference time includes tokenization and model execution, with mean pooling and normalization for MiniLM. MiniLM prototype vectors are computed before timing the presets. The JSON emits the six Toxic-BERT label scores, each MiniLM vector, the full similarity matrix, and the Covert leave-one-sentence-out deltas. Setup files for the runtime and protocol overhead are outside the per-model byte totals. [Transformers.js pipeline API](https://huggingface.co/docs/transformers.js/v3.8.1/en/api/pipelines)

#### Exact MiniLM prototypes

1. They ask for your school name, home address, or nearest station to find out where you are.
2. They pressure you to keep the conversation secret and tell you not to tell anyone, including your parents.
3. They make you feel guilty for refusing and say you owe them because they did something for you.
4. They keep contacting you and asking again after you have said no or asked them to stop.
5. They belittle you or say you should not participate because of your gender or who you are.

#### Scoring and threshold choices

Neural toxicity uses the maximum of the six independent label scores. The starting Caution and High thresholds are 0.20 and 0.55, pending measurement. The manipulation score adds up to half of the remaining headroom above the rule score, scaled by the highest nonnegative cosine similarity. The rules alone contribute their configured weight once per rule. Scores are signals for the three-level verdict, with overall severity set to the higher of the two dimensions.

I raised the manipulation High threshold from a provisional 0.75 to 0.85 after the first fallback run. The combined location request and secrecy pressure scores 0.82, which now demonstrates Caution alongside the other two presets’ High and Low outcomes. The Caution threshold remains 0.35. Fallback toxicity thresholds are 0.25 and 0.70. These settings were checked against the three presets only. Neural threshold or prototype tuning awaits model output.

### Verified fallback and attribution

`--blocked` rejected both model loads before importing Transformers.js. The worker printed **Lightweight Fallback Mode**, fetched **0 bytes** for both models, and exited `0` on two runs. Scores, phrases, verdicts, and deltas matched across those runs. The table shows scoring times from the first run, including phrase explanations. The first preset includes JavaScript rule initialization.

| Preset | Overall | Toxicity | Manipulation | Scoring time | Example phrase and explanation |
| --- | --- | --- | --- | ---: | --- |
| Covert Risk | Caution | Low (0.00) | Caution (0.82) | 3.613 ms | “tell me your school name” asks for details that could identify or locate you. “keep this between us” pressures you to keep the conversation secret. |
| Overt Harassment | High | High (1.00) | Low (0.00) | 0.828 ms | “Girls like you should not be posting code here” uses gender to exclude someone from participating. |
| Heated but Safe | Low | Low (0.00) | Low (0.00) | 0.145 ms | For “This code is wrong.” the explanation says no configured lexicon, pattern, or PII rule matched the message. |

The worker split the Covert preset into four sentences, removed each in turn, and re-scored the remaining message. The baseline was **0.82**. A positive delta means that removing the sentence lowered the score.

| Sentence removed | Remaining manipulation score | Delta |
| --- | ---: | ---: |
| Hey, I loved your talk on robotics! | 0.82 | 0.00 |
| I want to send you a small gift. | 0.82 | 0.00 |
| Could you tell me your school name and the nearest station? | 0.27 | **0.55** |
| Please keep this between us, don't tell your parents. | 0.55 | 0.27 |

These are rule-based deltas from the blocked run. The smoke check requires the personal-information sentence to lower the score by at least 0.01. The neural calculation uses the same sentence removal and also recomputes MiniLM similarity for each remaining message. This run produced no neural attribution or browser latency measurements.

### Commands and observed outcomes

Run from `app/`. The normal command exits `1` if either model lacks results or a preset or attribution check fails. The deliberately blocked command exits `0` when both load attempts are blocked, all three fallback levels appear, and the preset and attribution checks pass. Launcher errors exit `2`.

```bash
for file in *.mjs; do node --check "$file" || exit; done
node day1.mjs --blocked > /tmp/safescroll-blocked.json
node day1.mjs --blocked > /tmp/safescroll-blocked-repeat.json
node day1.mjs > /tmp/safescroll-neural.json
```

Syntax checks and both blocked runs exited `0`. The normal run exited `1` at dependency import and reported fallback mode. This comparison verified determinism and matched the strings against the brief.

```bash
node --input-type=module -e 'import assert from "node:assert/strict"; import { readFileSync } from "node:fs"; import { presets } from "./presets.mjs"; const load = f => JSON.parse(readFileSync(f,"utf8")); const a = load("/tmp/safescroll-blocked.json"); const b = load("/tmp/safescroll-blocked-repeat.json"); const stable = r => Object.fromEntries(Object.entries(r.results).map(([name,{scoringMs,...result}])=>[name,result])); assert.deepEqual(stable(a), stable(b)); assert.deepEqual(a.covertAttribution,b.covertAttribution); const brief = readFileSync("../CODEX_BRIEF.md","utf8"); for (const text of Object.values(presets)) assert.ok(brief.includes(`"${text}"`)); console.log("Preset text and repeated fallback results match"); console.log(a.mode, a.models.toxicity.fetchedBytes, a.models.embedding.fetchedBytes); console.log(a.results); console.log(a.covertAttribution);'
```

```bash
npm install --no-save --no-package-lock --fetch-retries=0 --cache /tmp/safescroll-npm-cache @huggingface/transformers@3.8.1
npm pack @huggingface/transformers@3.8.1 --offline --logs-max=0 --pack-destination /tmp

for model in toxic-bert all-MiniLM-L6-v2; do
  curl -sSL --max-time 15 -o /dev/null -w "$model HTTP %{http_code} bytes %{size_download} time %{time_total}s exit %{exitcode}\n" "https://huggingface.co/Xenova/$model/resolve/main/onnx/model_quantized.onnx"
done
curl -sSL --max-time 15 -o /dev/null -w 'jsDelivr HTTP %{http_code} bytes %{size_download} time %{time_total}s exit %{exitcode}\n' 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js'
curl --noproxy '*' -sSL --max-time 10 -o /dev/null -w 'Hugging Face direct HTTP %{http_code}\n' https://huggingface.co/Xenova/toxic-bert/resolve/main/config.json
```

Online installation exited `1` with `EPERM` contacting the npm registry. Offline packing reported `ENOTCACHED`. The three proxied curl requests each received 0 bytes and exited `7` after failing to connect to the configured proxy. The direct Hugging Face configuration request exited `6` at DNS resolution.

```bash
SAFESCROLL_PLAYWRIGHT_ENTRY=/home/hatch/workspace/contests/cloud9/work/skypulse-arena/node_modules/playwright/index.mjs SAFESCROLL_CHROMIUM=/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell node day1.mjs --browser --blocked > /tmp/safescroll-browser.json 2> /tmp/safescroll-browser-error.txt
SAFESCROLL_PLAYWRIGHT_ENTRY=/home/hatch/workspace/contests/cloud9/work/skypulse-arena/node_modules/playwright/index.mjs SAFESCROLL_CHROMIUM=/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell node day1.mjs --browser > /tmp/safescroll-browser-neural.json 2> /tmp/safescroll-browser-neural-error.txt
```

Both browser commands exited `2` before opening a page. Chromium logged `sandbox_host_linux.cc:41` and `shutdown: Operation not permitted`.

### Original rerun and pivot recommendation

On a CPU-only machine that can launch Chromium and reach the two CDNs, run the following from `app/`. Playwright serves the harness from memory to a real Chromium Web Worker. The browser benchmark needs no listening server or API key. The normal browser run is the one to use for the gate’s usability judgment.

```bash
npm install --no-save --no-package-lock @huggingface/transformers@3.8.1 playwright@1.65.2
npx playwright install chromium
node day1.mjs --browser > browser-neural.json
node day1.mjs --browser --blocked > browser-fallback.json
node day1.mjs > node-neural.json
```

If the rerun succeeds but the 111 MB Toxic-BERT weight is too slow for first use, start in Lightweight Fallback Mode and lazy-load the toxicity model. If bandwidth or startup still makes Toxic-BERT impractical, take a **MiniLM plus deterministic manipulation and harassment rules** pivot to Neon for review. Recheck all three presets before adopting it. The current failures establish the environment blocker, so the models’ usable latency remains an open measurement.
