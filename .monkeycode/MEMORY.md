# User Instruction Memory

This file records user instructions, preferences, and teachings for reference in future interactions.

## Format

### User Instruction Entry
User instruction entries should follow this format:

[User Instruction Summary]
- Date: [YYYY-MM-DD]
- Context: [Mentioned scenario or time]
- Instructions:
  - [Content of user teaching or instruction, described line by line]

### Project Knowledge Entry
Entries discovered by the Agent during task execution should follow this format:

[Project Knowledge Summary]
- Date: [YYYY-MM-DD]
- Context: Discovered by Agent while performing [specific task description]
- Category: [Operations & Deployment|Build Methods|Testing Methods|Troubleshooting & Debugging|Workflow & Collaboration|Environment Configuration]
- Instructions:
  - [Specific knowledge points, described line by line]

## Deduplication Strategy
- Before adding a new entry, check for similar or identical instructions.
- If a duplicate is found, skip the new entry or merge it with the existing one.
- When merging, update the context or date information.
- This helps avoid redundant entries and keeps the memory file tidy.

## Entries

[Plant pot replacement is approximate]
- Date: 2026-11-08
- Context: User reviewed the leaf-pattern pot overlay after viewBox crop (commit b3f09f0); accepted current quality and will later provide element-separated assets for a deeper pass.
- Category: Troubleshooting & Debugging
- Instructions:
  - Plant stage PNGs bake in terracotta pot + stone saucer. Current replacement crops the base art via nested svg viewBox (`POT_CUT` in visuals.js) and draws `acc-plant-1` behind foliage.
  - Crop + overlay still leaves a visible seam / scale mismatch. Do not spend more cycles on clipPath, extra crop ratios, or WEAR_POS hacks for this pot.
  - Wait for layered exports (plant / pot / saucer as separate PNGs). Same constraint applies to adult cat/dog baked-in collar, scarf, and kerchief.
  - When layered assets arrive, treat pot as a furniture/base slot behind the plant, not as a worn overlay on a baked pot.

[Playwright and preview]
- Date: 2026-11-08
- Context: Discovered by Agent while running browser tests and local preview
- Category: Testing Methods
- Instructions:
  - Playwright: `require('/usr/local/lib/node_modules/@playwright/test')`, `channel:'chromium'`, `headless`, `--no-sandbox`, `process.exit`; scripts under `/tmp/opencode`.
  - Preview server: port 8000, `python3 -m http.server 8000 --directory /workspace`.
  - Full regression: `node --test engine.test.cjs visuals.test.cjs audio.test.cjs` then `node browser.test.cjs`.

[Visual QA loop for scene rendering]
- Date: 2026-11-12
- Context: Discovered by Agent while calibrating accessory wear positions across all 16 accessories and stages.
- Category: Testing Methods
- Instructions:
  - Seed state per shot via a FRESH page per state: `addInitScript` writing localStorage then `goto`; reusing one page across states leaves the app on the first state.
  - Force growth stage via `s.xp = 9999; s.born = NOW - 365*86400000` then `G.load(...)`; stage 0 needs xp 0 and fresh born.
  - Screenshot `#room-art` and read the PNG with the Read tool to judge placement; engine `G.stage(state).index` gates the stage, direct `state.stageIndex` edits are ignored.
  - Place-slot props need `bottom: true` or per-stage y tuning, else they float above the floor.

[Image generation uses Agnes image-2.5-flash]
- Date: 2026-11-22
- Context: User instructed to permanently use the Agnes model for all drawing tasks unless explicitly told otherwise.
- Category: Environment Configuration
- Instructions:
  - Use `agnes-image-2.5-flash` via `POST https://api.agnes-ai.cn/v1/images/generations`. Docs: https://www.agnes-ai.cn/zh-Hans/docs/agnes-image-25-flash
  - The API key is supplied by the user at runtime; never write it into the repo, MEMORY.md, or any committed file.
  - Prefer image-to-image (img2img) with the existing art as `extra_body.image` reference to keep character consistency; only change expression/pose.
  - Body shape: `{model, prompt, size, ratio, extra_body:{image:[url|dataURI], response_format:'url'}}`. Response path `data[0].url`. Do not put `response_format` at the top level; do not send `tags:["img2img"]`.
  - Sizes use tiers `1K`/`2K`/`3K`/`4K` plus a `ratio`; `3:4` at `1K` = 864x1152.
  - Generated white-background portraits are cut to transparent RGBA (white -> alpha) before use as stage variants.

[Push command and test suite layout]
- Date: 2026-12-04
- Context: Discovered by Agent while shipping tuning/morning/legacy/moments features (3954e74..7193727)
- Category: Operations & Deployment
- Instructions:
  - Platform credential helper keeps returning HTTP 500; push with an inline helper instead: `git -c credential.helper='!f() { echo username=<user>; echo password=<token>; }; f' push origin main`
  - The PAT has appeared in chat plaintext repeatedly; advise rotating it.

[Game regression suite layout]
- Date: 2026-12-04
- Context: Discovered by Agent while running full regressions across four feature iterations
- Category: Build Methods
- Instructions:
  - engine.test.cjs (node --test) is the fast unit baseline; browser.test.cjs (static server on :8000) covers UI; ops.test.cjs (server.js on PORT=8099 + real Chromium) covers end-to-end smoke with save injection.
  - As of 7193727: engine 91 pass, server+visuals+audio 16 pass, browser 17 checks, ops 7 scenarios (interact, lowEnergy, dream, satisfied, visitor, morning, legacy).
  - ops.test.cjs installs a save rewriter via page.addInitScript (pagehide auto-save would overwrite direct localStorage edits); smoke-needs/smoke-moment/smoke-legacy markers inject state.
  - Keep ops scenarios per new system as it ships; do not accumulate one-off /tmp smoke scripts again.

[Engine test global-state hygiene and update-dialog interference]
- Date: 2026-12-04
- Context: Discovered by Agent while debugging two new-test failures that passed in isolation
- Category: Troubleshooting & Debugging
- Instructions:
  - engine.js keeps module-level night/pace/restDays state; engine.test.cjs tests earlier in the file can leave configureRestDays enabled, slowing need drain and breaking later departure tests. New tests touching health/departure should reset G.configureRestDays/ G.configureNight at the top, and any test mutating global config must restore it.
  - game.js shows the changelog dialog (#update-dialog) on first open after a version bump, and it intercepts all clicks. browser.test/ops.test auto-close it on load instead of pinning a seen-version string (`window.addEventListener('load', ...)` closing the dialog is version-proof).
  - Care-page rendering targets #home-page but growth/diary/etc. render into #secondary-page; assert on the right container in smoke tests.

[Accessory rendering diagnostics]
- Date: 2026-12-05
- Context: Discovered by Agent while researching the "accessories look wrong" complaint (research-only brief, then S1/S2 fixes)
- Category: Troubleshooting & Debugging
- Instructions:
  - The agent has no image input: do not attempt to read screenshots; diagnose rendering issues with PIL on the PNGs (alpha bounding box, head/torso centroid, downsampled ASCII contour of the alpha channel) plus geometry math from WEAR_POS/STAGE_ART.
  - assets/acc/* are all warm red/orange (mean hue 4-20 deg, sat 0.14-0.66); hue-rotate dye tiers [0,30,200] were verified pixel-accurate to stay clean, disproving the "200 deg looks muddy" hypothesis. Re-verify with an HSV simulation before touching dye numbers; per-frame tuning still needs user eyes.
  - Accessory size tables in code matched all real PNGs (16 acc + 32 stage files), so mis-rendering traced to layering/positioning, never to asset mismatch.
