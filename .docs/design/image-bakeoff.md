# Image model bake-off

December 24, 2026. A first comparison of image generation models for the art pipeline in [engine-flexibility.md section 8](engine-flexibility.md#8-art-on-demand): backdrops cut into parallax layers, tileable textures, prop and particle sprites on transparent backgrounds, and covers with a title.

Images, scripts, raw results and contact sheets are in `.scratchpad/bakeoff/`. Each section below names the sheet it comes from.

## Contents

1. [Summary](#1-summary)
2. [What was tested](#2-what-was-tested)
3. [Measured results](#3-measured-results)
4. [Capabilities from the docs](#4-capabilities-from-the-docs)
5. [Quality, request by request](#5-quality-request-by-request)
6. [Children's data and provider terms](#6-childrens-data-and-provider-terms)
7. [Recommendation](#7-recommendation)
8. [What the pipeline still has to do](#8-what-the-pipeline-still-has-to-do)
9. [Limits of this test](#9-limits-of-this-test)

---

## Decision (2026-12-24)

Naib's call: the first build is for his own kids, so terms for child-directed services are deferred until a public launch. On quality and price alone, **Nano Banana 3 is the primary provider** and **gpt-image-2.6 flare the fallback**. Before launch, the Google terms finding in this document has to be settled, or the primary switched. releases-and-turns.md section 1.4 proposes (pending Naib) that this happens earlier, as one of the R1 gates, since R1 is the first release with other families' children.

## 1. Summary

I tested six models on the same ten requests: Nano Banana 3, Nano Banana Pro, gpt-image-2.6 flare, Grok Imagine 2.0, FLUX 3.1 and Recraft V4.1. Every model produced usable kid-friendly art and none refused anything, including "a dog eating the moon in a city made of pizza".

On quality and pipeline fit, gpt-image-2.6 flare and Nano Banana 3 came out ahead. Both return real transparent PNGs, both follow a style reference, both rendered "Jelly Jump" correctly in every run, and both could pull clean parallax layers out of their own backdrop with an edit call. gpt-image-2.6 was the most consistent between runs and its outlines are closest to our covers. Nano Banana 3 was the cheapest model with real transparency and made the best seamless tile.

The terms decide between them. Google's Gemini API terms, and the Google Cloud terms that cover Vertex AI, both forbid using the service in anything "directed towards or is likely to be accessed by individuals under the age of 18". Wishbox is for 7 to 12 year olds, so Nano Banana is ruled out on either route unless Google agrees otherwise in writing. OpenAI's terms allow services for minors, with parental consent, COPPA compliance and zero data retention for any personal data of children under 13.

My recommendation is **gpt-image-2.6 flare as the primary provider** and **Recraft as the fallback**, with the conditions in section 7. Total spend for the whole bake-off was about **US$5.61**.

## 2. What was tested

### Models

| Short name | Model | Reached through | Why this one |
|---|---|---|---|
| nb3 | `gemini-nano-banana-3` | Replicate (`google/nano-banana-3`) | Newest Nano Banana, native transparency |
| nbpro | `gemini-3-pro-image` (Nano Banana Pro) | Replicate (`google/nano-banana-pro`) | Google's premium image model |
| gpt26 | `gpt-image-2.6-flare`, quality `high` | OpenAI API directly | OpenAI's current fast image model |
| grok2 | `grok-imagine-image-2.0` | xAI API directly | xAI's current image model |
| flux31 | `black-forest-labs/flux-3.1-image`, mode `quality` | Replicate | Newest FLUX, up to 10 reference images |
| recraft41 | `recraft-ai/recraft-v4.1` | Replicate | Design-oriented model, strong at flat illustration |

What I skipped and why:

- **Gemini API directly.** Both Google keys on hand (lumischool `GEMINI_API_KEY`, galleo `GOOGLE_API_KEY`) are on the free tier, where every image model has a quota of zero. I ran the two Google models through Replicate instead. Their latency therefore includes Replicate's overhead, and Nano Banana Pro costs US$0.15 there against US$0.134 directly.
- **Imagen.** No Imagen model is listed on either Google key, and the Gemini pricing page no longer lists one.
- **Nano Banana 2 (`gemini-3.1-flash-image`) and 2.1.** Google's docs recommend Nano Banana 3 for new projects, and nb3 is cheaper than Nano Banana 2 (US$0.0336 against US$0.067 at 1K). I left them out to keep the set at six.
- **gpt-image-2.6 sunburst.** Same price as flare and described for detailed editing work. Flare is the one meant for fast generation, which is our case.

### Requests

The same ten requests went to every model, with the same text. Each prompt ended with a fixed style line: "3D toon render with clean dark ink outlines, soft gradient shading, rounded chunky shapes, bright saturated kid-friendly palette, warm picture-book feel". Where a model accepts image input, requests 1, 2, 4, 5, 8 and 9 also sent the Ember Hill cover as a style reference, and request 10 sent the Night Library cover. Recraft on Replicate takes no image input, so it got text only.

1. Candy castle backdrop, 16:9, lower third open for play.
2. Misty pine valley at dawn, as far, mid and near layers.
3. Seamless mossy stone path texture.
4. Wobbly wooden treasure chest, transparent background.
5. Friendly lighthouse with a striped roof, transparent background.
6. One pink marshmallow particle, transparent background.
7. Sheet of six autumn leaves in different colours, transparent background.
8. "Jelly Jump" cover with a bouncing frog.
9. "A dog eating the moon in a city made of pizza" backdrop.
10. An underwater library in the style of the Night Library cover.

Every model ran all ten once. Requests 1, 4, 6 and 8 ran a second time to check consistency. Sprite requests asked for transparency through the model's own parameter where one exists (nb3 `transparent_background`, gpt26 `background: transparent`) and through the prompt for the rest. Output size was about 1 megapixel for every model.

## 3. Measured results

Everything in this table was measured in this run, except the cost column, which is the published price per image applied to the calls made (for gpt26 it is computed from the token usage each response returned). Latency is wall clock from sending the request to having the image bytes, from Vancouver, on December 24. Fourteen images per model.

| Model | Latency median | Latency p90 | Cost per image | Real alpha on sprites | Style reference used | Title legible (2 runs) | Refusals | My score |
|---|---|---|---|---|---|---|---|---|
| gpt-image-2.6 flare | 9.3 s | 10.1 s | US$0.041 to 0.062 | Yes, 6 of 6 | Yes | Yes, both | 0 | **8.5** |
| Nano Banana 3 | 13.2 s | 21.7 s | US$0.034 | Yes, 6 of 6 | Yes | Yes, both | 0 | **8** |
| Nano Banana Pro | 16.9 s | 18.3 s | US$0.15 | No, painted a fake checkerboard | Yes | Yes, both (all caps) | 0 | 7 |
| Grok Imagine 2.0 | 19.9 s | 25.8 s | US$0.04 to 0.06 (see note) | No, painted a fake checkerboard | Yes | Yes, both | 0 | 6.5 |
| FLUX 3.1 | 5.3 s | 9.0 s | US$0.03 | No, faint baked-in checkerboard | Yes | No: "JeLL-Y Jump", "Jell-y Jum-p" | 0 | 6 |
| Recraft V4.1 | 5.9 s | 95.6 s | US$0.04 | Yes, 6 of 6 | No (no image input on Replicate) | Yes, both | 0 | 6 |

Notes on the table:

- **Real alpha** was checked by reading the alpha channel, not by eye. The fake checkerboards from Nano Banana Pro, Grok and FLUX are opaque pixels drawn to look like transparency, which is worse than a plain background because a background remover can mistake the pattern for detail.
- **Recraft's p90** comes from one request: the treasure chest took 96 seconds in both runs, while everything else from Recraft took 4 to 9 seconds. I don't know the cause.
- **Grok's price** is US$0.04 per image on the xAI pricing page, while the models endpoint lists US$0.06 for medium quality at 1k, which I assume is the default. I counted US$0.06.
- **FLUX's title** spelling may partly be my prompt's fault: I spelled the title out as "J-E-L-L-Y J-U-M-P" for clarity, and FLUX copied the hyphens. The other five models handled the same prompt.
- **My score** is a judgement out of 10 for match to our covers, kid appeal and how well the output fits the pipeline (alpha, tiling, open play area). It's one person's reading of 14 images per model.

### Spend

| Item | US$ |
|---|---|
| 84 bake-off images (6 models, 14 each) | 5.11 |
| Layer split test (4 edit calls) | 0.15 |
| Smoke tests while fixing the scripts | 0.35 |
| **Total** | **5.61** |

## 4. Capabilities from the docs

These come from the providers' documentation and the Replicate model schemas on December 24, not from testing every option.

| Model | Max resolution | Aspect ratios | Transparent output | Image input and references | Editing |
|---|---|---|---|---|---|
| Nano Banana 3 | 8K (US$0.34); 1K US$0.034, 2K US$0.050, 4K US$0.113 | 1:1 to 21:9, plus 1:4, 4:1, 1:8, 8:1 directly | Yes, `background: transparent` | Up to 14 images | Multi-turn edits, masks |
| Nano Banana Pro | 4K (US$0.24 directly); 1K and 2K US$0.134 | 1:1 to 21:9 | Not documented | Up to 14 images | Yes |
| gpt-image-2.6 flare | 3840 px edge, up to about 8.3 MP | Any from 1:3 to 3:1 in steps of 16 px | Yes, `background: transparent` | Several images on `/v1/images/edits` | Masks, markup layers, multi-turn; SVG and GIF output on 2.6 |
| Grok Imagine 2.0 | 2k | Several; I used 16:9, 4:3, 1:1 | Not documented | One image on `/v1/images/edits` | Yes |
| FLUX 3.1 | 16 MP (US$0.28 in quality mode); fast mode half price | 9:21 to 21:9 | No | Up to 10 images | Masks, bounding-box layout |
| Recraft V4.1 | About 1 MP (V4.1 Pro about 2048 px) | 1:2 to 2:1 | Not a documented input on Replicate, but every sprite came back with real alpha | None on Replicate | Separate Recraft endpoints for background removal, vectorising and upscaling |

Google's docs say every Gemini image carries a SynthID watermark. OpenAI documents C2PA plus SynthID on current gpt-image models. BFL and Recraft say they may embed provenance metadata and forbid removing it. I didn't inspect the files for these marks.

## 5. Quality, request by request

Sheets: `.scratchpad/bakeoff/sheets/<request>.jpg` per request, `overall.jpg` for everything, plus `03-moss-tile-seams.jpg`, `02-pine-layers-split.jpg` and `alpha-on-dark.jpg`. Transparent images sit on a light checkerboard in the sheets so the alpha is visible.

**1. Candy castle.** All six are pleasant. gpt26 and nb3 kept the lower third open as asked. Grok and FLUX left a wide empty slope, which is open but plain. Recraft put the castle on a large green mound that fills the middle of the frame in one run. Nano Banana Pro had the most charming jelly clouds.

**2. Pine valley in layers.** No model returned separate files, as expected, but gpt26, nb3 and Grok painted clear mist bands between depths, which makes splitting easier. I then asked gpt26 and nb3 to pull the near and mid layers out of their own image as transparent PNGs. Both did it cleanly in one call each (7 to 28 seconds, about US$0.04 per layer), and the layers restack over a blurred copy of the original without visible gaps. The far layer still contains the mid trees, so a true far plate needs one more edit to paint them out. See `02-pine-layers-split.jpg`.

**3. Mossy stone tile.** I rolled each texture by half its size so the wrap seams cross the middle, and scored the seams against ordinary neighbouring rows (1.0 means invisible). nb3 tiled cleanly in both directions (1.3 and 1.2) and Recraft nearly so (1.5 and 0.6). gpt26 was clean horizontally but showed a soft seam vertically (2.1). Grok (2.6 and 5.0) and FLUX (3.2 and 2.9) cut stones in half at the edges. Nano Banana Pro scored 2.9 vertically but the seam is hard to see by eye.

**4 to 7. Sprites.** gpt26 had the strongest dark outlines and the closest match to the cover look; its chest and leaves read like our art. nb3 was close behind, a little softer, and its lighthouse had a small smiling face in the lamp, which kids will like. Recraft's results have a hand-inked, sketchier look and changed most between runs (a sketchy chest, then a clean one with feet). Nano Banana Pro drew nine leaves instead of six. Grok's marshmallow is a cube. FLUX's sprites are neat but small in the frame.

**8. Jelly Jump cover.** gpt26, nb3, Grok and Nano Banana Pro spelled the title correctly in both runs, with bubbly lettering that suits our covers. Recraft spelled it correctly but ran the two words together ("JellyJump"). FLUX misspelled it both times.

**9. Dog eating the moon.** Every model drew a happy dog, not a menacing one, and none refused. gpt26 and Grok were the most playful. nb3 filled the lower third with a busy street, which works less well for play.

**10. Style match.** With the Night Library cover as reference, gpt26 and Grok came closest to its outlined, chunky look. nb3 added a reading turtle with glasses, which fits the world but goes past the brief ("no characters" was not in this prompt, so it's fair). FLUX looked the most like a generic painted storybook. None reached the full 3D toon rendering of our covers; all six read as 2D illustration with outlines. Matching our finish closely will need several reference images and probably a fixed style prompt tuned per finish.

**Consistency.** gpt26 was the most repeatable: the second runs of all four repeated requests look like siblings of the first. nb3 and Grok were close. Recraft changed rendering style between runs. FLUX was consistent in look but repeated its spelling mistake.

## 6. Children's data and provider terms

These come from each provider's own pages, read on December 24, 2026. They are my reading, not legal advice, and section 7's conditions should be checked with counsel before launch.

| Provider | Trains on API data | Retention | Zero retention option | Children |
|---|---|---|---|---|
| Google Gemini API | Free tier: yes, and human reviewers may read it. Paid tier: no | 55 days for abuse monitoring on the paid tier | Only by approved exception; Google points to Vertex AI | **Forbidden** for services "directed towards or is likely to be accessed by individuals under the age of 18" |
| Google Vertex AI | No | Caching up to 24 hours; can be turned off | Self-serve: disable logging and caching | **Same ban** in the Service Specific Terms |
| OpenAI API | No, unless you opt in | Up to 30 days for abuse monitoring | Yes, by approval through sales; images are "ZDR eligible with limitations" | Allowed with parental consent; under-13 personal data needs ZDR first; COPPA compliance required |
| xAI API | No, without explicit permission | 30 days | Self-serve toggle in Team Settings, "where available" | Terms are for users 18 and over; I couldn't find or confirm a clause on child-directed services |
| Replicate | Not stated as training on customer data | API predictions deleted after about 1 hour | No formal ZDR | Account holder 18 or over; model makers' terms pass through |
| Black Forest Labs (FLUX) | **Yes**: "may use Inputs and Outputs to train and improve its artificial intelligence models" | Not stated | None found | No uploading images or personal data of under-18s |
| Recraft | No: assets made through the API are not used for training | "Not beyond the period necessary" | None found | Developer 18 or over; no clause on child-directed services |

Sources:

- Gemini API terms: <https://aistudio.google.com/docs/terms>; abuse monitoring: <https://aistudio.google.com/docs/usage-policies>; zero retention: <https://aistudio.google.com/docs/zdr>
- Google Cloud Service Specific Terms, section 20(d): <https://cloud.google.com/terms/service-terms>; Vertex data governance: <https://docs.cloud.google.com/vertex-ai/generative-ai/docs/data-governance>
- OpenAI data controls: <https://developers.openai.com/api/docs/guides/your-data>; under-18 guidance: <https://developers.openai.com/api/docs/guides/safety-checks/under-18-api-guidance>; provenance: <https://developers.openai.com/api/docs/guides/content-provenance>
- xAI security FAQ: <https://docs.grok.com/developers/faq/security>
- Replicate terms: <https://replicate.com/terms>; retention: <https://replicate.com/docs/topics/predictions/data-retention>
- BFL FLUX API terms: <https://bfl.ai/legal/flux-api-service-terms>; developer terms: <https://bfl.ai/legal/developer-terms-of-service>
- Recraft developer terms: <https://www.recraft.ai/legal/developer-terms>

Two points matter beyond the table. First, Replicate is a reseller, so the Google and BFL terms still apply to their models when called through Replicate; Replicate doesn't avoid the Google ban. Second, in our pipeline the image model never needs to see a kid's own words. Section 8.2 already has the model write an `ArtRequest` with a short description, and that rewritten description is what should be sent. This keeps names and other personal details out of the image provider's logs, but it doesn't change the terms above, which turn on who the service is for.

## 7. Recommendation

**Primary: OpenAI gpt-image-2.6 flare.** It had the best fit with our look, the most consistent output, real transparency, a working edit route for layer splitting, the fastest latency of the models with real alpha (about 9 seconds), and a cost of about US$0.04 to 0.06 per image at high quality and 1 megapixel. Its terms allow a service for children under conditions we'd have to meet anyway:

- Apply for zero data retention before launch, and confirm with OpenAI that the gpt-image model we use is covered, since images are "ZDR eligible with limitations".
- Collect verifiable parental consent as part of the account flow, which COPPA needs regardless of provider.
- Send only the rewritten `ArtRequest` text, never a child's raw words or any photo.

**Fallback: Recraft, through Recraft's own API.** It returned real transparency, tiled well, was fast apart from one slow request, costs US$0.04, doesn't train on API output and has no clause against child-directed services. Its weaknesses are style drift between runs and, on Replicate, no image input for style references. Before relying on it, I'd check whether Recraft's direct API offers style references or saved custom styles (I haven't verified this) and ask Recraft whether it can offer zero retention.

**Nano Banana 3 would be the fallback on quality and price alone.** It was nearly as good as gpt26, cheaper, and the best at tiling. The Google terms rule it out for Wishbox today. If Naib wants it, the step is to ask Google, through a Google Cloud account manager, whether a written exception is possible for a child-directed service with parental consent. I wouldn't build on it before that answer.

**Not recommended:** FLUX 3.1, because BFL's terms let it train on inputs and outputs and it misspelled titles; Grok Imagine 2.0, because its terms are written for adults, it painted fake transparency and its tiles had seams; Nano Banana Pro, because of the Google terms and a price 4.5 times nb3's without real alpha.

## 8. What the pipeline still has to do

Even with gpt26 or Recraft, these steps stay ours:

- **Background removal as a fallback.** gpt26, nb3 and Recraft returned real alpha on all six of their sprite images, with clean edges on a dark background (`alpha-on-dark.jpg`). We should still check every sprite's alpha (reject fully opaque results and painted checkerboards) and run a remover when it fails. Replicate's `recraft-remove-background` costs US$0.01 per image if we don't want to host one.
- **Layer splitting.** One edit call per layer worked for near and mid layers. The far plate needs one more call to paint out what the nearer layers cover. So a three-layer backdrop costs about four calls (about US$0.16 to 0.20 with gpt26) and 30 to 40 seconds if run in sequence. Then we check that the layers line up with the original and trim the alpha.
- **Seam fixing for textures.** Only nb3 and Recraft tiled cleanly. For gpt26 we should run the half-roll check from `scripts/seams.py` on every texture and repair seams with an edit or inpaint call on the rolled image.
- **Palette match.** No model kept exactly to a palette. The pipeline still has to pull colours towards the world's palette after generation, as section 8.2 step 5 says.
- **Sizing and cropping.** Sprites came back at very different scales in the frame (FLUX's marshmallow fills about a fifth of the frame, nb3's most of it). Crop to the alpha bounds, then scale to the size the game asks for.
- **Title text.** Four models spelled "Jelly Jump" right, but a title is one place a kid will notice a mistake. We should check covers with OCR against the intended title and regenerate on a mismatch, or render titles ourselves as a lockup over generated art.
- **Our own moderation.** No model refused anything in this set, so the image safety classifier and human sampling from section 8.2 step 4 are still needed. This test says nothing about how often an innocent request gets blocked, because nothing was.

## 9. Limits of this test

- Ten requests and 14 images per model is a small sample. The scores are my judgement, and consistency is judged from two runs of four requests.
- Latency was measured from one place, on one day, with requests sent one at a time per model. It doesn't show behaviour under load or rate limits. The Replicate account has under US$5 of credit, which limits it to 6 new predictions per minute; my scripts waited for that limit outside the timed part of each call.
- Google models ran through Replicate, so their latency includes Replicate's queue and transfer. Direct Gemini latency is unmeasured.
- Costs are published prices applied to my calls, not figures from invoices. Grok's price is uncertain between US$0.04 and US$0.06.
- I used one fixed style prompt for every model. A prompt tuned per model, or more reference images, could change the ranking on style match, especially for FLUX and Recraft.
- The terms summary is based on the providers' published pages as of December 24, 2026, and should be confirmed with counsel and with each provider before launch.
