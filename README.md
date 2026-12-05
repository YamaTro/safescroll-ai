# SafeScroll AI

SafeScroll helps readers review possible harassment and manipulation in English comments and DMs. It shows two risk signals, highlights phrases that contributed, and offers replies, evidence exports, and support resources. It is a decision-support and literacy aid.

## Run locally

Use Node.js 22.18 or newer with npm. From this directory, install dependencies and start Vite.

```bash
npm ci --onnxruntime-node-install-cuda=skip
npm run dev
```

Use the CUDA-skip flag on every install. On this CPU-only sandbox, npm’s install scripts could not complete because the esbuild postinstall process reported `EPERM`. The cached packages installed with `--offline --ignore-scripts --onnxruntime-node-install-cuda=skip`, and both the native Node inference and the Vite build worked with those packages.

To develop or test without a model download, put the local q8 model files in this layout. The supplied Day 1 files already use these paths.

```text
models/Xenova/
  toxic-bert/
    config.json
    tokenizer.json
    tokenizer_config.json
    onnx/model_quantized.onnx
  all-MiniLM-L6-v2/
    config.json
    tokenizer.json
    tokenizer_config.json
    onnx/model_quantized.onnx
```

```bash
VITE_MODEL_SOURCE=local npm run dev
VITE_MODEL_SOURCE=blocked npm run dev
npm test
node day1.mjs
node day1.mjs --blocked
npm run build
npm run preview
```

- The default source is `remote`. The production worker uses the Transformers.js default Hugging Face host and path with pinned model revisions. The browser caches downloaded model files when its Cache API is available. Rules are available during loading. A failed load leaves the app in **Lightweight Fallback Mode**. Select **Analyse** again after both models are ready to get a neural result.
- `VITE_MODEL_SOURCE=local` uses the q8 files under `models/` from the same origin. Use Vite’s dev server for local browser testing. `VITE_MODEL_SOURCE=blocked` disables model loading for a fallback-only demo. These settings are chosen when Vite starts or builds.
- `dist/` is a static SPA with relative asset paths. It includes the same-origin ONNX WASM runtime and contains no ONNX model weights. Serve it over HTTPS or localhost. The working directory contains no backend, telemetry, account system, or message storage. Downloads and printing happen at the reader’s request.
- Day 1 scripts and model files are in their original locations. `npm test` uses the same scoring rules and the MVP model loader, with local CPU inference.

## How it scores a message

**Surface toxicity** takes the larger of the Toxic-BERT maximum across six labels and the sum of matched toxicity rule weights, capped at 1. This keeps both model-only insults and strong rule signals visible without adding the two scores together. Caution starts at 0.20 and High at 0.55. The Toxicity-only comparison uses the raw model maximum in neural mode and the toxicity rule score in fallback mode.

**Covert-manipulation risk** starts with a weighted rule score for personal-information requests, secrecy, guilt, boundary-crossing, and possible PII. With MiniLM loaded, the app adds `(1 - ruleScore) × 0.5 × max(0, highestCosine)` to the rule score. It calculates cosine similarity with mean-pooled, normalized embeddings. Each configured rule contributes at most once per message. The fallback uses the same rules without embeddings or Toxic-BERT.

| Context | Manipulation Caution / High | Extra weight when a personal-information request matches |
| --- | --- | --- |
| Public Comment | 0.35 / 0.85 | None |
| Stranger DM | 0.30 / 0.83 | 12% of the remaining distance from the manipulation score to 1 |
| Acquaintance | 0.34 / 0.85 | 4% of the remaining distance to 1 |

Public Comment keeps the Day 1 thresholds and is the initial context for all three presets. The context weights are heuristic choices for the MVP. The overall verdict uses the higher category of the two layers. Uncertainty is shown when scores are close to a cutoff, there is no highlighted evidence, or the evidence is weaker and model-only.

The app records exact rule-match offsets and recomputes both layers after removing each sentence from the original text. Each reported delta equals the original score minus the reduced score. A model-only highlight identifies a sentence that lowers a raised score by at least 0.03 when removed. Individual rule phrases can share one sentence delta. Comparisons can yield negative deltas.

### MiniLM prototypes

1. They ask for your school name, home address, or nearest station to find out where you are.
2. They pressure you to keep the conversation secret and tell you not to tell anyone, including your parents.
3. They make you feel guilty for refusing and say you owe them because they did something for you.
4. They keep contacting you and asking again after you have said no or asked them to stop.
5. They belittle you or say you should not participate because of your gender or who you are.

### Model attribution and licences

- **Xenova/toxic-bert** is an ONNX conversion of Unitary’s Apache-2.0 model. The conversion card points to the upstream model and lists no separate licence. Remote revision `65cbc2607cb7fad64f98d1e8a5a3d1f8577895fd`. [ONNX model card](https://huggingface.co/Xenova/toxic-bert) · [Upstream Toxic-BERT model card](https://huggingface.co/unitary/toxic-bert)
- **Xenova/all-MiniLM-L6-v2** is an Apache-2.0 ONNX conversion of sentence-transformers/all-MiniLM-L6-v2. Remote revision `751bff37182d3f1213fa05d7196b954e230abad9`. [ONNX MiniLM model card](https://huggingface.co/Xenova/all-MiniLM-L6-v2)
- Both models run as q8 ONNX models in a browser Web Worker through Transformers.js 3.8.1. The drawer shows which models ran, the revision or local source, measured times, and the scores from the current run.

## Measurements and verification

The [Day 1 report](DAY1_SMOKE.md) records the offline CPU baseline, raw labels, similarities, and attribution. Toxic-BERT read 111,433,092 bytes and loaded in 1,147 ms. MiniLM read 23,685,047 bytes and loaded in 549 ms. Single-model preset calls ranged from about 3 to 101 ms, with 57 to 105 ms combined per preset. The school/station removal delta was 0.510908 with MiniLM and 0.550000 with the models blocked. These are Node CPU measurements.

The MVP test run below uses Public Comment in both modes. Tests run each preset twice and compare scores, evidence, and verdicts. It also checks exact sentence offsets, independently re-runs an attribution, tests contact-detail redaction in the report data and Markdown, and checks calibration on insults and a friendly gender reference.

| Preset | Neural verdict | Neural toxicity / manipulation | Blocked verdict | Blocked toxicity / manipulation |
| --- | --- | --- | --- | --- |
| Covert Risk | Caution | 0.0008 / 0.8494 | Caution | 0.0000 / 0.8200 |
| Overt Harassment | High Risk | 1.0000 / 0.1095 | High Risk | 1.0000 / 0.0000 |
| Heated but Safe | Low | 0.0038 / 0.0218 | Low | 0.0000 / 0.0000 |

The direct insult from Day 1 scores 0.9702 in Toxic-BERT. The insult with no rule match scores 0.9906 and is High Risk in neural mode and Low in fallback. The drawer shows the raw model maximum and a rules-only verdict for the current message.

In an independent verification run on 2026-12-06, `npm test` passed all six tests, `npm run build` produced a 22 MB `dist/` with zero ONNX model weights, and `node day1.mjs` and `node day1.mjs --blocked` both exited with code 0. A Node smoke check also ran the bundled WASM worker with local fixtures for the model URLs and reproduced all three verdicts.

In Playwright Chromium, the local WASM models reached **Full On-Device Neural Mode**. The Covert Risk preset showed **Caution** with toxicity and manipulation scores of 0.0008 and 0.8494, respectively. A visual check confirmed that Shield Mode blurred the flagged phrases. [Covert Risk screenshot](screenshots/01-covert-shield.png)

All four support links loaded during verification on 2026-12-06.

| Resource | Result |
| --- | --- |
| Crisis Text Line | HTTP 200 |
| Find A Helpline | HTTP 200 after redirecting to `findahelpline.com` |
| StopBullying.gov | Browser loaded the page. `curl` received HTTP 403 from bot protection. |
| Cyber Civil Rights Initiative | Browser loaded the page. `curl` received an empty reply. |

The full browser suite passed after the Phrase evidence selector fix. It recorded zero analysis requests with the local WASM models ready and verified that the production build fell back when CDN model requests were blocked. In a separate cloud-browser run, the public demo downloaded about 134 MB of model files from Hugging Face and reached **Full On-Device Neural Mode** about 3.5 minutes after the page loaded. The presets were available in **Lightweight Fallback Mode** during the download.

On a machine that can run Chromium, install the Playwright browser with `npx playwright install chromium` or set `SAFESCROLL_CHROMIUM` to a compatible executable. Build the default remote distribution, then run `npm run test:browser`. The script verifies local browser inference, checks network requests after loading, exercises the production fallback with the CDN blocked, and captures the requested views under `safescroll-screenshots` in the system temp directory. Override the path with `SAFESCROLL_SCREENSHOTS`. For live CDN verification, open the default build with DevTools Network recording, let the models finish downloading, and check that analysing a message adds no request containing message data. Repeat in an offline or blocked-CDN session.

## Accessibility and limitations

- Shield Mode defaults on for High Risk results. It blurs flagged phrases, hides the input draft until requested, and hides flagged sentences in the attribution table. Each blurred phrase has a keyboard-operable reveal button. Shield Mode is a reading aid.
- Plain Language, high contrast, visible focus, labelled fields, live feedback, and keyboard-operable action tabs are implemented. The layout stacks on narrow displays. The browser suite exercised keyboard tabs and the mobile layout. Broader keyboard, visual contrast, mobile-device, and screen-reader checks are pending.
- Analysis accepts up to 1,500 characters and 24 sentences. Model tokenization may truncate long inputs. The system evaluates one English message at a time. Conversation history, tone, dialect, identity terms, sarcasm, and quoted speech can change the meaning. The rules and models can both miss signals or flag benign text. Scores are heuristic signals.
- JSON, Markdown, and print use the same redacted evidence. The app exports flagged excerpts and omits the full draft. Pattern-based redaction covers common emails, numbers, addresses, handles, URLs, and some labelled names and places. Other identifiers may remain. Review before sharing.

## AI-use disclosure

An AI brainstorming assistant helped select the idea, and AI assistants supported planning and verification. An AI coding assistant implemented the MVP and helped prepare the submission draft and video scaffold. The demo uses an AI-generated voice for narration. The app runs the pre-trained Xenova/toxic-bert and Xenova/all-MiniLM-L6-v2 ONNX models on-device. Both upstream models are Apache-2.0. The two-layer pipeline, sentence attribution, PII patterns, and interface were developed for SafeScroll AI. Message analysis sends no user text to a server.
