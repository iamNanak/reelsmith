# Research: context-aware stock B-roll retrieval

Status: research and proposal only. Nothing is built. Written 2026-12-18 on `feat/motion-p1`.
Needs a lead decision before any work starts (section 22).

How to read the evidence labels:

- **[code]** checked in this repository, with a file path.
- **[V]** read on the provider's or vendor's own page (link given).
- **[S]** from search snippets or secondary sources; not confirmed on the official page.
- **[I]** my inference. Not verified.

I am not a lawyer. The licensing sections summarise public terms; they are not legal advice.

> **Corrections (2026-12-18).** A later audit verified facts this report had as unconfirmed, and
> found errors. Read [`production-engine-gap-analysis.md`](production-engine-gap-analysis.md),
> section 13, before acting on this report:
>
> - **Pexels has paused new API keys**, so Pixabay goes first.
> - **Pixabay's 24 h request cache is mandatory**, so it belongs in the MVP.
> - **Openverse allows anonymous clients only 10 searches a day**, so each user registers a client.
> - **Unsplash discourages each user bringing their own key.**
> - **The A.10 claim that moodboard pictures cannot reach a render is false.**

---

## 1. Executive summary

**The main finding: about two thirds of this feature already exists.** Reelsmith already has a
B-roll director, a picture search over Openverse (CC0 and public domain only), keyword ranking,
contact-sheet previews for the agent, provenance records, credits files, a QC pass for footage and
a disabled AI-generation port. The request was written as if for a hosted SaaS with its own agents.
Reelsmith is local-first and makes no LLM calls of its own, so several parts of the brief do not apply:
multi-tenant storage, S3/R2, token budgets on our side, a vector database, new agents.

**What is actually missing** is small and concrete:

1. **Stock video.** Today web results are photos only (Openverse). Stock clips come only from the
   user's own folder or from yt-dlp research downloads.
2. **More providers behind the existing port.** Pexels and Pixabay (photos and video, free keys),
   then NASA and wider Openverse/Wikimedia licences with credits.
3. **A licence gate that knows more than "CC0 or own".** Every asset needs a licence class,
   attribution text and a provenance record. Unsafe or unclear licences must never reach render.
4. **Better meaning for queries.** Today the queries come from word rules. The user's agent
   already understands the script ("Apple" is the company). It should write the query, the
   intended meaning and words to avoid. We then filter and the agent checks the thumbnails.
5. **Security hardening for provider URLs:** a host allowlist and stricter checks on the media.

**Recommendation:**

- Extend the existing `BrollLibrary` port with a Pexels adapter (photos and video) and a Pixabay
  adapter. Run stock clips through the existing footage QC (`footage-scan.ts`).
- Generalise the provenance record and add a licence gate.
- Let the agent pick from contact sheets, as `find_broll` already does.
- No schema change, no new agent, no vector database, no embeddings in the MVP.
- A local SigLIP 2 ranker is a later, optional step, and only after the provider terms on ML
  processing are confirmed (section 7).

**Pinterest is not usable as a media source.** Its developer terms forbid storing anything from
the API and making new content from pins, and it gives no licence data. It can still be a
**moodboard** (choosing among our own presets and stock search words) and a **pointer to
originals** on licensed providers. Appendix A has the full analysis and a staged plan that starts
with a local moodboard folder and needs no Pinterest API.

**Beyond B-roll (Appendix B).** A comparison with LaunchXD, an open-source launch-film skill set,
found more gaps: audio search and a licence re-check, product UI demos, brand logos, brand colour
tokens, an effects library (ours ships none), transitions, kinetic type, story backdrops, motion
checks on the output, music start offsets, and a directing method for launch films. The directing
method is adopted now as `skills/reelsmith-launch`; the rest needs lead decisions (B.10).

---

## 2. Feasibility

| Question               | Answer                                                                                                                                                                                                                                                                |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Technically feasible?  | **Yes.** The hard parts (timing on words, six layouts, transitions, clip readers, footage QC, contact sheets, provenance) exist. The new work is adapters, a licence gate and query quality.                                                                          |
| Commercially feasible? | **Yes, with free sources, for most topics.** Pexels and Pixabay licences allow use in commercial videos without credit [V]. Each user brings their own free key. We sell nothing and host nothing, so no reseller agreement is needed.                                |
| Where it is weak       | Named entities (brands, products, people). Stock libraries ban trademark use and implied endorsement [V]. These beats should go to the existing **receipt** or **entity** route, or to a graphic, not to stock. Niche technical topics also have thin stock coverage. |
| Main risks             | Provider terms on ML processing (affects ranking), rate limits on long videos, generic "stock look", and trademarks or people in clips.                                                                                                                               |

---

## 3. What the codebase already has

### 3.1 The rule that shapes everything

The user's own agent (Claude Code, Codex…) reasons; our deterministic engine draws
(`CLAUDE.md`, brief). So:

- **Reelsmith makes no LLM calls.** Every "LLM step" in the request is done by the user's agent,
  which reads tool output and calls the next tool. We pay no tokens. The user's plan does.
- Our job is **tools that return good, structured, honest options**, plus **checks** that make
  bad choices impossible or loud.

### 3.2 End-to-end flow today [code]

```mermaid
flowchart LR
  A[analyze<br/>words + timestamps,<br/>faces, person masks] --> B[plan_broll<br/>director: beats,<br/>treatment, route]
  B -->|user approves table| C[source_broll]
  C -->|own-graphic| V1[viz visual from<br/>the speaker's words]
  C -->|receipt| V2[receipt card from<br/>a real public URL]
  C -->|entity / stock / user-folder| D[BrollLibrary.search<br/>folder → footage shots → Openverse]
  D --> E[contact sheet<br/>to the agent]
  E -->|agent picks| F[get_broll<br/>download + provenance]
  F --> G[revise add_visual<br/>photo / video visual]
  G --> H[render<br/>Skia + FFmpeg]
  H --> I[check_broll / look<br/>agent checks frames]
```

### 3.3 Components and where they live [code]

| Capability                                                                                                                                                                                                                      | Where                                                                                                                                                                                 | Reuse?                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Word timestamps, transcript                                                                                                                                                                                                     | `packages/analyze` (whisper.cpp), `TranscriptWord` in `packages/schema`                                                                                                               | As is                                                          |
| Lines worth a picture (rules: proper nouns, concrete nouns, lead-ins, no abstract nouns, no hook's first 2.2 s, ≥ 4 s apart, 1.5–3.5 s long)                                                                                    | `packages/mcp/src/domain/broll-moments.ts`                                                                                                                                            | As is; the agent overrides with `searches`                     |
| B-roll director: beats, treatment (speaker / overlay / split / cover / stage), route (`own-graphic`, `entity`, `receipt`, `user-folder`, `stock`, `generate`), cadence (calm / reel / dense / documentary), talking-head limits | `domain/director-*.ts`, `domain/broll-rhythm.ts`, tool `plan_broll` (`adapters/tools/plan-broll.tool.ts`)                                                                             | As is. **This is the "visual planning" the request asks for.** |
| Sourcing approved beats                                                                                                                                                                                                         | `application/source-broll.ts`, `source-pictures.ts`, `source-footage.ts`, tool `source_broll`                                                                                         | Extend: stock video                                            |
| Picture search port                                                                                                                                                                                                             | `ports/broll-library.port.ts` (`BrollLibrary`: `search`, `fetch`, `thumbnail`, `footage`, `findText`)                                                                                 | **Extend** (main integration point)                            |
| Port composition: folder first, then web                                                                                                                                                                                        | `adapters/broll/broll-library.adapter.ts` (`createBrollLibrary`)                                                                                                                      | Extend to N providers                                          |
| Openverse adapter: CC0 + PDM only, ≥ 600 px short side, rate gap 700 ms, one retry on 5xx/429, 15 MB cap, magic-byte check, `.part` then rename, provenance JSON                                                                | `adapters/broll/openverse-broll.adapter.ts`, `openverse-items.ts`                                                                                                                     | **Template for new adapters**                                  |
| Capped HTTP GET, picture sniffing                                                                                                                                                                                               | `adapters/broll/http-body.ts` (`getCapped`, `pictureType`); `packages/platform/src/adapters/http-get.adapter.ts` (8 redirects max, refuses HTTPS→HTTP)                                | Reuse; harden (section 15)                                     |
| Ranking                                                                                                                                                                                                                         | `domain/broll-rank.ts`: counts query words found in title and tags                                                                                                                    | Replace with a scored ranker (section 14)                      |
| Footage QC: scene cuts (FFmpeg scene detect via `sceneDetectArgs`), black/fade/still/title stretches dropped, letterbox and burned-in text cropped, upscale > 1.3x refused, 4:3 "on white" for wide clips                       | `adapters/broll/footage-scan.ts`, `footage-index.adapter.ts`, `domain/footage-framing.ts`; Apple Vision text via `findText`                                                           | **Reuse for stock clips**                                      |
| Window QC, crop, pixels                                                                                                                                                                                                         | `domain/broll-qc.ts`, `broll-qc-pixels.ts`, `broll-crop.ts`, `application/broll-qc.ts`, tool `check_broll`                                                                            | Reuse                                                          |
| Visual templates                                                                                                                                                                                                                | `packages/viz/src/templates/photo` (Ken Burns `push-in / pull-out / pan-left / pan-right`, `frame: wide`), `.../video` (`startMs`, `crop`, `onWhite`, `sourceUrl` for credits, muted) | As is                                                          |
| B-roll render layer (the user's own files, six layouts, designer transitions)                                                                                                                                                   | Decision `0014`, `packages/schema/src/domain/broll.ts`, `packages/render`                                                                                                             | As is                                                          |
| Credits next to the render                                                                                                                                                                                                      | `domain/broll-credits.ts` (research path)                                                                                                                                             | Generalise                                                     |
| Research flow for real footage (yt-dlp, approval token)                                                                                                                                                                         | `application/broll-research.ts`, tools in `broll-research.tool.ts`, `broll-fetch.tool.ts`; proposal `docs/proposals/broll-research.md`                                                | Separate path; keep                                            |
| AI generation port, gated by cost approval, **off**                                                                                                                                                                             | `ports/broll-generator.port.ts`, `domain/generation-gate.ts`; `docs/proposals/broll-generation.md`                                                                                    | Keep off                                                       |
| Asset folders, model downloads with checksums, ONNX runtime                                                                                                                                                                     | `container-assets.ts`, `packages/platform`, `packages/analyze/src/adapters/onnx-runtime.adapter.ts`                                                                                   | Reuse for an optional ranker later                             |
| Switch-off for web search                                                                                                                                                                                                       | `REELSMITH_BROLL_WEB=0` (`domain/config.ts`)                                                                                                                                          | Reuse                                                          |
| Long work as jobs                                                                                                                                                                                                               | `application/job-queue.ts`, `job-book.ts`                                                                                                                                             | Needed for long videos only                                    |

### 3.4 Gaps and inconsistencies found

1. **The agent guide contradicts the tools.** `skills/reelsmith-broll/SKILL.md` says "never fetch
   pictures from links", but `find_broll` fetches Openverse pictures. The main `skills/reelsmith`
   guide does not mention `plan_broll`, `find_broll` or `source_broll` at all. Agents learn these
   tools only from the tool descriptions.
2. **Two B-roll paths.** The user's files go through the schema `broll` list (0014: six layouts,
   designer transitions, entry sounds). Searched pictures go through viz `photo`/`video` visuals
   (`get_broll`). Stock should pick one path. Proposal: keep the viz path for search results (what
   ships today) and decide later whether to merge them (open question Q6).
3. **`BrollCandidate.source` is `'folder' | 'openverse'`** and `licence` is free text. There is no
   machine-readable licence class.
4. **Openverse anonymous quota.** The provider agent saw response headers on 2026-12-17 that
   suggest an anonymous limit of 1,000 requests a day, plus an unexplained `anon_search 10/day`
   header [V-observed, unexplained]. If searches really are capped that low, today's anonymous
   adapter is fragile. Registering an Openverse client (OAuth) would fix it.
5. **No host allowlist** on downloaded URLs (section 15).

---

## 4. Media providers

### 4.1 Comparison matrix

Researched 2026-12-17/18. Full notes and links are in section 4.4.

| Provider                                                 | API / auth                                                                       | Free limit                                                                                | Media, filters                                                                                                                  | Credit                                                                                        | Cache / hotlink                                                       | ML-processing terms                                                                               | Commercial use in a published video                                                                                                                    | Class                                                             |
| -------------------------------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| **Pexels**                                               | Yes, key header                                                                  | 200 req/h, 20k/month; unlimited on request [V]                                            | Photos and video; `orientation=portrait`, `size`, photo `color`; video MP4 up to 4K incl. 1080×1920; **no duration filter** [V] | Not needed by the licence. The API asks for a visible Pexels link and photographer credit [V] | Not addressed [V]                                                     | ToS bans scraping "for machine learning purposes"; help centre says no datasets or training [V/S] | Yes, modified. No unaltered resale, no endorsement, no trademarks [V]                                                                                  | **Recommended**                                                   |
| **Pixabay**                                              | Yes, `key` param                                                                 | 100 req / 60 s [S]                                                                        | Photos, vectors, illustrations, video; orientation, type, colours, min size, safesearch [S]                                     | Not needed by the licence [V]; show source in results [S]                                     | **Must cache requests 24 h; must download, no permanent hotlink** [S] | No scraping "for machine learning purposes" without authorisation [V]                             | Yes, not standalone; branded content not for goods and services [V]                                                                                    | **Recommended**                                                   |
| **NASA Image & Video Library**                           | Yes, **no key** [V]                                                              | Not documented                                                                            | Images, video, audio [V]                                                                                                        | "NASA should be acknowledged" [V]                                                             | –                                                                     | –                                                                                                 | Generally public domain. **No endorsement; insignia and logos are not public domain; current astronauts' likeness barred in commercial promotion** [V] | **Recommended** (with guards)                                     |
| **Openverse** (Flickr, Commons, museums)                 | Yes, anonymous or OAuth                                                          | ~100/min burst, ~1,000/day anonymous (observed)                                           | Images, audio; `license_type=commercial,modification`, `aspect_ratio=tall`                                                      | Per CC licence                                                                                | –                                                                     | –                                                                                                 | Per licence; Openverse says "verify the licence" [V]                                                                                                   | **Suitable with restrictions** (already integrated, CC0/PDM only) |
| **Wikimedia Commons**                                    | MediaWiki API                                                                    | 200/min with a proper User-Agent [V]                                                      | Images, WebM video; licence per file [V]                                                                                        | Per licence                                                                                   | Hotlinking discouraged [V]                                            | –                                                                                                 | Mostly; exclude NC/ND; personality and trademark rights still apply [V]                                                                                | **Suitable with restrictions**                                    |
| **Smithsonian Open Access**                              | api.data.gov key                                                                 | 1,000 req/h [V]                                                                           | Images, 3D; CC0 items [S]                                                                                                       | Requested                                                                                     | –                                                                     | –                                                                                                 | CC0 items only [S]                                                                                                                                     | **Recommended** (CC0 only)                                        |
| **Library of Congress**                                  | JSON API, no key                                                                 | 20 req/min, 1 h block if exceeded [V]                                                     | Photos, prints, film                                                                                                            | –                                                                                             | –                                                                     | –                                                                                                 | Only items marked public domain / no known restrictions [V]                                                                                            | Suitable with restrictions                                        |
| **Internet Archive / Prelinger**                         | Yes, no key                                                                      | ?                                                                                         | Video, audio, images                                                                                                            | Appreciated                                                                                   | –                                                                     | –                                                                                                 | **No rights guarantee** [V]                                                                                                                            | Suitable with restrictions                                        |
| **Flickr**                                               | Key                                                                              | ~3,600/h non-commercial [S]                                                               | Photos; licence filter                                                                                                          | Licence + "not endorsed" notice [V]                                                           | Reasonable periods; remove within 24 h on request [V]                 | –                                                                                                 | CC-commercial licences only                                                                                                                            | Suitable with restrictions (Openverse covers it)                  |
| **Europeana**                                            | `wskey`                                                                          | "Reasonable" [S]                                                                          | Images, video, 3D; `reusability=open`                                                                                           | Per item                                                                                      | ?                                                                     | ?                                                                                                 | `open` rights only                                                                                                                                     | Suitable with restrictions; key may not be shared [S]             |
| **Unsplash**                                             | Client-ID; production needs approval                                             | 50/h demo, 1,000/h prod [V]                                                               | Photos only; portrait, colour                                                                                                   | **Required** by API terms [V]                                                                 | **Must hotlink to display; must call `download_location`** [V]        | §12: any ML/AI purpose needs separate permission [V]                                              | Yes, modified [V]                                                                                                                                      | **Suitable with restrictions** (later)                            |
| **Coverr**                                               | Key                                                                              | 50/h demo; 2,000/h needs a paid plan [V]                                                  | Video                                                                                                                           | **Demo tier: credit in every post's caption** (since 2026-12-14) [V]                          | No bulk download [V]                                                  | "Nothing from Coverr may be used to train AI models" [V]                                          | Yes [V]                                                                                                                                                | Suitable with restrictions                                        |
| **Freepik / Magnific** (Videvo now redirects here [V])   | Paid credits                                                                     | –                                                                                         | Photos, vectors, icons; filter to exclude AI images [V]                                                                         | Per item                                                                                      | ?                                                                     | ?                                                                                                 | Per item                                                                                                                                               | **Requires commercial agreement**                                 |
| **Storyblocks, Shutterstock, Getty/iStock, Adobe Stock** | Partner keys                                                                     | Trial only; Shutterstock test: 0 videos [V]; Adobe API enterprise-only since Nov 2024 [V] | Large, high quality                                                                                                             | Per deal                                                                                      | Shutterstock: **no raw asset access** outside the app's projects [V]  | –                                                                                                 | Per deal                                                                                                                                               | **Requires commercial agreement**                                 |
| **AP, Reuters, British Pathé**                           | Licensed only                                                                    | –                                                                                         | News, archive                                                                                                                   | –                                                                                             | –                                                                     | –                                                                                                 | Editorial or quoted                                                                                                                                    | **Requires commercial agreement**                                 |
| **Mixkit, Envato Elements**                              | **No API**; scripted mass download banned [V]                                    | –                                                                                         | –                                                                                                                               | –                                                                                             | –                                                                     | –                                                                                                 | –                                                                                                                                                      | **Not recommended**                                               |
| **GIPHY**                                                | Key; production by application                                                   | 100/h beta [V]                                                                            | GIF/MP4                                                                                                                         | "Powered by GIPHY"                                                                            | **Must not cache or store copies** [V]                                | ?                                                                                                 | Not granted; content often third-party film/TV                                                                                                         | **Not recommended**                                               |
| **Tenor**                                                | **Shut down**: no new clients since Jan 2026 [V]; sunset reported 2026-06-30 [S] | –                                                                                         | –                                                                                                                               | –                                                                                             | –                                                                     | –                                                                                                 | –                                                                                                                                                      | **Not recommended**                                               |
| **Pinterest**                                            | OAuth, own pins                                                                  | Trial/Standard tiers [V]                                                                  | Own pins and boards                                                                                                             | Link back                                                                                     | **"May not store any information accessed through … the API"** [V]    | **No AI/ML training or improving** [V]                                                            | **No rights granted** to others' pins [V]                                                                                                              | **Not recommended**                                               |

**Icons, illustrations, science**

| Source                                                                       | Licence                                                       | Class                                                                 |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------------- |
| Iconify (self-hostable) with Lucide (ISC), Heroicons, Tabler, Phosphor (MIT) | Per set [V]                                                   | **Recommended**; these licences already fit the bundle rule           |
| Noto Emoji                                                                   | Apache-2.0 images, OFL font [V]                               | **Recommended** (already used for emoji pops)                         |
| Simple Icons (brand logos)                                                   | Repo CC0, but **logos are trademarks** [V]                    | Suitable with restrictions; never imply endorsement                   |
| Twemoji                                                                      | CC BY 4.0 [V]                                                 | User download only (not on the bundle list)                           |
| Open Peeps                                                                   | CC0 [S]                                                       | Recommended, verify                                                   |
| unDraw, Storyset, Lordicon                                                   | Ban automated access, apps built on them or AI "evaluate" [V] | **Not recommended**                                                   |
| LottieFiles free                                                             | Lottie Simple License [V]                                     | Not for styles (styles are designer templates); at most user stickers |
| Servier Medical Art                                                          | CC BY 4.0 [V]                                                 | Suitable with restrictions (credit)                                   |
| NIH BioArt                                                                   | Per entry, some NC [S]                                        | Suitable with restrictions (filter)                                   |

### 4.2 Classification summary

- **Recommended:** Pexels, Pixabay, NASA, Smithsonian CC0, Iconify (MIT/ISC sets), Noto Emoji.
- **Suitable with restrictions:** Openverse, Wikimedia Commons, Library of Congress, Prelinger,
  Flickr, Europeana, Unsplash, Coverr, Simple Icons, Servier, NIH BioArt.
- **Requires commercial agreement:** Storyblocks, Shutterstock, Getty/iStock, Adobe Stock,
  Freepik/Magnific, AP, Reuters, British Pathé.
- **Not recommended:** Pinterest, GIPHY, Tenor, Mixkit, Envato Elements, Videvo (now Freepik),
  unDraw, Storyset, Lordicon.

### 4.3 Pinterest verdict

**Use it for inspiration only, and even that is optional.**

- The v5 API is built around a user's own pins and boards (OAuth). Keyword search across public
  pins is reported as a beta that not every app can use [S].
- The Developer Guidelines say you "may not store any information accessed through … the API".
  You must "not create new content from Pins". No scraping. No use "to train, fine-tune, or
  otherwise improve" AI models [V](https://policy.pinterest.com/en/developer-guidelines).
- Pins are often re-uploads of other people's images, so even the pinner may not hold the rights
  [V](https://policy.pinterest.com/en/copyright).
- **So:** downloading or compositing a pin breaks the terms and probably someone's copyright.
  Pinterest still has legitimate roles: as a **moodboard** and as a **pointer to an original
  source** that we license elsewhere. Appendix A covers this in depth: three architectures, a
  separate `VisualDiscovery` port, exact policy quotes and the simplest viable path.

### 4.4 Sources

- **Pexels:** [API docs](https://www.pexels.com/api/documentation/),
  [licence](https://www.pexels.com/license/), [ToS](https://www.pexels.com/terms-of-service/)
  (updated 2026-10-20).
- **Pixabay:** [licence](https://pixabay.com/service/terms/), [API docs](https://pixabay.com/api/docs/).
  The API page returned HTTP 429 to us, so its rules come from search snippets. **Re-check them by
  hand before building.**
- **NASA:** [usage guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/).
  We made a keyless `images-api.nasa.gov/search` call and it worked.
- **Openverse:** [made with Openverse](https://docs.openverse.org/api/reference/made_with_ov.html),
  [throttling](https://docs.openverse.org/api/reference/authentication_and_throttling.html).
- **Wikimedia:** [rate limits](https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits),
  [reuse](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia).
- **Unsplash:** [API terms](https://unsplash.com/api-terms),
  [guidelines](https://help.unsplash.com/en/articles/2511245-unsplash-api-guidelines).
- **Coverr:** [licence and changelog](https://coverr.co/license), [API tiers](https://api.coverr.co/docs/start/).
- **GIPHY:** [API docs](https://developers.giphy.com/docs/api/).
- **Tenor:** [quickstart banner](https://developers.google.com/tenor/guides/quickstart).
- **Pinterest:** [access tiers](https://developers.pinterest.com/docs/key-concepts/access-tiers/),
  [ToS](https://policy.pinterest.com/en/terms-of-service).
- **Paid libraries:** [Shutterstock API pricing](https://www.shutterstock.com/api/pricing),
  [Getty developer docs](https://developer.gettyimages.com/docs/),
  [Adobe Stock API](https://developer.adobe.com/stock/docs/getting-started/),
  [Storyblocks API](https://www.storyblocks.com/api).
- **Other archives:** [Library of Congress limits](https://www.loc.gov/apis/json-and-yaml/working-within-limits/),
  [Internet Archive rights](https://help.archive.org/help/rights/),
  [Flickr API ToS](https://www.flickr.com/services/api/tos/),
  [Mixkit terms](https://mixkit.co/terms/).
- **Icons and illustrations:** [Iconify API](https://iconify.design/docs/api/),
  [Simple Icons disclaimer](https://github.com/simple-icons/simple-icons/blob/develop/DISCLAIMER.md),
  [unDraw licence](https://undraw.co/license), [Lordicon](https://lordicon.com/licenses),
  [Servier](https://smart.servier.com/).

We could not open these pages directly (403 or 429): Pixabay API docs, Smithsonian FAQ, GIPHY
API ToS, Pexels help centre, Shutterstock developer docs and British Pathé terms. Treat the [S]
facts from them as unconfirmed.

---

## 5. Competitors

Researched from help centres, product pages and reviews. Nothing was tested hands-on.

| Product                                                            | Auto B-roll                                       | How it picks (verified vs inferred)                                                                  | Sync              | Providers                                                | Replace UX                                         |
| ------------------------------------------------------------------ | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------- | -------------------------------------------------------- | -------------------------------------------------- |
| OpusClip                                                           | Yes: "Find spots", then fill with stock or AI [V] | Marketing says "semantic search against video tags + visual embeddings", one insert every 8–12 s [M] | Phrase            | Own library [V]; Pexels, Storyblocks per a blog post [M] | Regenerate per clip; re-run keeps manual picks [V] |
| VEED                                                               | "Magic B-Roll" on narration key points [V]        | Undocumented                                                                                         | Key points        | Unnamed                                                  | Regenerate or replace per clip [V]                 |
| Pictory                                                            | Visual per scene [V]                              | **Keyword highlighting drives visuals** [V/I]                                                        | Sentence or scene | Storyblocks, Getty, Pixabay [V]                          | Per-scene search, "Search similar" [V]             |
| InVideo AI                                                         | Every scene [V]                                   | Undocumented (LLM prompt) [I]                                                                        | Scene             | Storyblocks, Shutterstock, iStock (metered) [V]          | Text command, shuffle, search [V]                  |
| Descript                                                           | Ask Underlord for B-roll; preview in chat [V]     | Chat                                                                                                 | Script            | Storyblocks, Unsplash [M]                                | Preview options before adding [V]                  |
| Submagic, Kapwing, Vizard, Jupitrr, Fliki, Lumen5, Revid, Zebracat | Yes [M]                                           | Mostly "context" wording; Lumen5 uses Storyblocks metadata [case study]                              | Phrase or scene   | Storyblocks, Pexels, iStock, Pixabay (varies) [M]        | Swap, regenerate                                   |
| CapCut                                                             | **No official auto stock B-roll found**           | –                                                                                                    | –                 | –                                                        | –                                                  |
| Canva, Synthesia                                                   | Library in templates; no auto B-roll found        | Manual                                                                                               | –                 | Canva library; Getty (Synthesia)                         | Swap                                               |

**What users complain about** (anecdotal reviews: G2, Trustpilot, Capterra, blogs):

- **Irrelevant or generic picks.** "Had to replace almost every single asset" (Pictory,
  [G2](https://g2.com/products/pictory-ai/reviews)).
- **Literal matches for abstract lines,** e.g. gas pumps and handshakes for a video about an oil
  crisis.
- **Repeated clips** (InVideo, [Trustpilot](https://uk.trustpilot.com/review/ai.invideo.io?page=4)).
  There is also the YouTube "reused content" risk.
- **Watermarks and paywalled clips.** Credit and quota confusion.
- **Random static images in place of footage** (OpusClip, per a review summary).
- AI-generated B-roll was described as inconsistent. One editor went back to stock for about 80 %
  of shots (second-hand).

**Pattern across tools [I]:** an LLM picks phrases, writes one keyword query, takes the library's
top result and falls back to AI generation. Only OpusClip claims visual embeddings, and only
OpusClip documents a pacing rule.

**Where Reelsmith can be better:**

1. **The agent writes the intent, not just keywords.** It sends the meaning, the literal or
   metaphorical choice and words to avoid. It then **sees** the candidates before choosing.
2. **Editorial rules enforced by the engine.** Cadence, talking-head limits, no reuse within a
   reel and the hook rule already exist; no competitor documents most of these.
3. **A licence record per asset and a credits file.** No competitor exposes this.
4. **No watermarks, quotas or credits.** The user's own free keys, files kept on their disk.
5. **Stock is one route among several:** graphic, receipt, the user's own footage, stock.
   Competitors default to stock everywhere.

---

## 6. Open-source projects and papers

| Project                                                                                 | What                                                                                              | Licence        | Status                  | Use for us                                                                                    |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | -------------- | ----------------------- | --------------------------------------------------------------------------------------------- |
| [MoneyPrinterTurbo](https://github.com/harry0703/MoneyPrinterTurbo)                     | Topic → script → Pexels/Pixabay clips → TTS → render                                              | MIT            | Very active             | Reference for provider calls. Clips are chosen randomly or in order, with no ranking. Python. |
| [short-video-maker](https://github.com/gyoridavid/short-video-maker)                    | Scenes → Pexels → captions; MCP server                                                            | MIT            | **Archived 2026-12-01** | Idea: fallback "joker" queries. Uses Remotion (banned for us).                                |
| [OpenMontage](https://github.com/calesthio/OpenMontage)                                 | Agentic production with a CLIP-searchable corpus (Archive.org, NASA, Wikimedia, Pexels, Unsplash) | **AGPL-3.0**   | Active                  | Design idea only. AGPL, Remotion and GSAP are all off-limits.                                 |
| [EverythingAI-Pro/ai-video-editor](https://github.com/EverythingAI-Pro/ai-video-editor) | Routes moments to receipt, entity or concept; places on the word                                  | MIT            | Tiny                    | Same routing idea that `plan_broll` already has                                               |
| [autobroll](https://github.com/andriidrok1/autobroll)                                   | User footage first, then Pexels; MCP                                                              | MIT            | Small                   | Confirms our order. Remotion.                                                                 |
| [PySceneDetect](https://github.com/Breakthrough/PySceneDetect)                          | Shot detection                                                                                    | BSD-3          | v0.7.4 (2026-12)        | Not needed: we already use FFmpeg scene detection                                             |
| [TransNetV2](https://github.com/soCzech/TransNetV2)                                     | Neural shot boundaries                                                                            | MIT            | Old                     | Overkill: stock clips are mostly one shot                                                     |
| [MediaPipe AutoFlip](https://github.com/google-ai-edge/mediapipe)                       | Saliency reframing                                                                                | Apache-2.0     | **Legacy, unsupported** | Design reference only. We have face tracks and masks.                                         |
| sharp-phash, blockhash-core, imghash                                                    | Perceptual hash                                                                                   | MIT [S]        | Mixed                   | Optional duplicate check. The provider asset id already removes most duplicates.              |
| [transformers.js](https://github.com/huggingface/transformers.js)                       | Runs CLIP/SigLIP in Node                                                                          | Apache-2.0 [V] | Active                  | Optional route for a later ranker. We could also call ONNX Runtime directly.                  |

**Papers worth reading:**

- [B-Script (CHI 2019)](https://arxiv.org/abs/1902.11216): transcript-based B-roll
  recommendations. Built from data on 115 expert editors and tested with 110 novices; its
  automatic suggestions were rated comparable to experts'. It is the closest prior work.
- [Write-A-Video (SIGGRAPH Asia 2019)](https://faculty.runi.ac.il/arik/site/includes/papers/WriteAVideo.pdf):
  keywords first, then an embedding score, plus shot quality scores. This is essentially our
  proposed pipeline.
- [MemComposer (arXiv 2610.01884)](https://arxiv.org/abs/2610.01884): retrieval-only sequences
  were preferred for visual alignment (58.2 %). This supports retrieval first and generation as a
  fallback.
- [LAVE (IUI 2024)](https://arxiv.org/abs/2402.10294): the agent reasons over text descriptions
  and tools do the work. Same split as Reelsmith.
- [CLIP4Clip](https://arxiv.org/abs/2104.08860) and [arXiv 2406.01604](https://arxiv.org/abs/2406.01604):
  for short clips, score by the best frame, not the average.

**Conclusion:** no project has a ranking component worth reusing. All of them trust the
provider's order. Visual checking of candidates is the real gap, and our agent already does it
with contact sheets.

---

## 7. Recommended architecture

### 7.1 Principles

1. **Deterministic services do the plumbing:** search, normalise, filter licences, rate-limit,
   download, QC, crop, render.
2. **The user's agent does the judgement:** what a line means, whether it needs a picture at all,
   the query and the final pick.
3. **No new agents, no new services.** Everything runs in the existing MCP server process, as
   adapters behind the existing `BrollLibrary` port.

### 7.2 Single agent vs multi-agent vs workflow

| Option                                                                             | Verdict                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A Reelsmith-side multi-agent system (planner, searcher, evaluator, reviewer)       | **No.** We would need our own LLM keys and costs, which conflicts with "local-first, reasoning on the user's agent". It adds latency and failure points.                                 |
| One user agent, many fine-grained tools                                            | Today's shape. It works, but the agent can make many calls.                                                                                                                              |
| **A deterministic workflow with the agent at three decision points** (recommended) | `plan_broll` (approve the plan) → `source_broll` / `find_broll` (agent writes intents, sees contact sheets, picks) → render and `look` (agent checks). These three points already exist. |

### 7.3 System diagram (proposed changes in bold)

```mermaid
flowchart TB
  subgraph Agent[User's agent - Claude Code / Codex]
    J1[understand script<br/>write intents]
    J2[pick from<br/>contact sheets]
    J3[review frames]
  end
  subgraph MCP[packages/mcp - one local process]
    T[plan_broll / source_broll /<br/>find_broll / get_broll]
    L[BrollLibrary port]
    G["**Licence gate**"]
    R["**Ranker**<br/>metadata scores,<br/>later optional SigLIP"]
    Q[footage QC<br/>scene cuts, text, bars]
    P["**Provenance store**<br/>assets/broll/&lt;provider&gt;/"]
  end
  subgraph Providers
    F[User folder]
    O[Openverse]
    PX["**Pexels**"]
    PB["**Pixabay**"]
    N["**NASA**"]
  end
  J1 --> T --> L
  L --> F & O & PX & PB & N
  L --> G --> R --> T
  T -->|contact sheet| J2 --> T
  T -->|download picked| P --> Q --> V[viz photo / video visual] --> Render[packages/render + encode]
  Render --> J3
```

### 7.4 Sequence: one reel

```mermaid
sequenceDiagram
  participant U as User
  participant A as Agent
  participant M as Reelsmith MCP
  participant P as Pexels / Pixabay
  A->>M: analyze(clip)
  M-->>A: words with timestamps, faces, masks
  A->>M: plan_broll(analysisId, cadence)
  M-->>A: beats table (treatment, route, needs)
  A->>U: show table
  U-->>A: approve b2, b4, b6
  A->>M: source_broll(approve, intents per stock beat)
  par each stock beat
    M->>P: search(query, portrait)
    P-->>M: results (metadata, preview URLs)
  end
  M->>M: licence gate, filter, rank, thumbnails
  M-->>A: contact sheets + candidate ids
  A->>M: get_broll(picks)
  M->>P: download picked files only
  M->>M: probe, QC, crop, provenance record
  M-->>A: revise commands (add_visual)
  A->>M: revise + render
  M-->>A: video + credits file
  A->>M: look(frames)
```

---

## 8. End-to-end data flow with an example

Transcript (30 s reel, words 0–58):

> "Apple introduced a new processor that improves laptop performance while reducing power
> consumption. My old laptop died at lunch every day. This one lasts until midnight…"

**Step 1. Director** (`plan_broll`, existing rules) proposes beats:

| Beat | Words | Treatment | Route                | Why                                                                                             |
| ---- | ----- | --------- | -------------------- | ----------------------------------------------------------------------------------------------- |
| b1   | 0–14  | speaker   | –                    | The hook: the speaker first                                                                     |
| b2   | 0–14  | cover     | **entity → receipt** | "Apple … introduced": a named company and a launch. A real newsroom page beats a stock picture. |
| b3   | 15–24 | speaker   | –                    | A personal story: the person is the point (already a rule in `director-ideas.ts`)               |
| b4   | 25–31 | split     | **stock**            | "lasts until midnight": concrete and showable                                                   |

**Step 2. The agent writes the intent** for each stock beat. This is the proposed new input to
`source_broll` / `find_broll` `searches`:

```jsonc
{
  "beat": "b4",
  "meaning": "a laptop still working late at night, battery life",
  "queries": ["person working on laptop at night", "laptop screen dark room"],
  "avoid": ["fruit", "apple logo", "phone"],
  "literal": true,
  "media": "video",
  "orientation": "portrait",
}
```

The agent resolves the "Apple" ambiguity. It has the whole script and knows a company launched a
processor, so it never searches for "apple". Brand beats go to the receipt route, not stock,
which also avoids the trademark ban in stock licences.

**Step 3. Reelsmith searches and filters (deterministic):**

1. Both queries go to Pexels and Pixabay in parallel.
2. The licence gate keeps only allowed classes.
3. Hard filters: portrait or croppable, length ≥ the window, ≥ 1080 on the short side, `avoid`
   words not in the title or tags, no asset already used in this reel.
4. A score from metadata, then a contact sheet of the best 4–6.

**Step 4. The agent looks and picks** `pexels:video:123`, or says "none fits". In that case
Reelsmith tries the next query, then falls back to the speaker. It never inserts a weak match.

**Step 5. `get_broll`** downloads only that file. It runs the footage QC (cuts, burned-in text,
bars, upscale), writes the provenance record and returns:

```jsonc
{
  "op": "add_visual",
  "visual": {
    "id": "v4",
    "template": "video",
    "layout": "split",
    "anchor": { "startWord": 25, "endWord": 31 },
    "data": {
      "video": "/…/assets/broll/pexels/123.mp4",
      "startMs": 1200,
      "sourceUrl": "https://www.pexels.com/video/…",
    },
  },
}
```

**Step 6. Render** draws it in the existing split layout, muted, timed to word timestamps (output
time, so it plays smoothly across cuts). `credits.txt` lists "Video by <name> on Pexels".

---

## 9. Responsibilities

There is one agent (the user's), and no new agents. The services:

| Unit                    | Kind                                                 | Input → Output                                                | Fails how                       | Fallback                                        |
| ----------------------- | ---------------------------------------------------- | ------------------------------------------------------------- | ------------------------------- | ----------------------------------------------- |
| Director (`plan_broll`) | Deterministic, existing                              | analysis, plan → beats table                                  | –                               | –                                               |
| Intent writing          | **User's agent**                                     | script → `{meaning, queries, avoid, literal, media}` per beat | Vague queries                   | Director's rule-based query                     |
| Provider adapters       | Deterministic, **new**                               | query, filters → normalised candidates                        | Offline, 429, 5xx, bad JSON     | Other providers; the user's folder; the speaker |
| Licence gate            | Deterministic, **new**                               | candidate → allowed or refused with reason                    | Unknown licence                 | Refuse (fail closed)                            |
| Ranker                  | Deterministic, **new** (metadata), optional ML later | candidates, intent → ordered list with scores and reasons     | –                               | Provider order                                  |
| Contact sheet           | Deterministic, existing                              | top candidates → one image                                    | Thumbnail fails                 | Text list                                       |
| Pick                    | **User's agent**                                     | contact sheet → id or "none"                                  | Picks badly                     | `look` after render; `revise`                   |
| Download + QC           | Deterministic, existing + extended                   | id → file, record, crop, in-point                             | Too big, wrong type, QC rejects | Next candidate                                  |
| Credits                 | Deterministic, generalised                           | used assets → `credits.txt`                                   | –                               | –                                               |

**State.** Candidates live in the saved B-roll plan record (`broll-plan-record.ts`,
`WorkStore.saveBrollPlan`). Files and provenance live in `<assets>/broll/<provider>/`. Nothing new
is needed.

**Parallelism.** Searches run in parallel across providers and queries. Each provider has its own
rate gate (the Openverse adapter already does this). Downloads run only for picked items.

---

## 10. Proposed package and folder structure

All inside `packages/mcp`. **No `packages/schema` change in the MVP.**

```
packages/mcp/src/
  ports/broll-library.port.ts          # extend BrollCandidate (provider, kind, licence class, previews, duration)
  domain/
    broll-licence.ts                   # NEW: licence classes, the gate, credit text
    broll-intent.ts                    # NEW: intent shape, avoid-word filter
    broll-rank.ts                      # REPLACE: scored ranking with reasons
  adapters/broll/
    pexels-broll.adapter.ts            # NEW: photos + videos
    pexels-items.ts                    # NEW: zod parse + normalise
    pixabay-broll.adapter.ts           # NEW
    pixabay-items.ts                   # NEW
    nasa-broll.adapter.ts              # Phase 2
    provider-gate.ts                   # NEW: shared rate gate + retry (lifted from Openverse)
    host-allowlist.ts                  # NEW: per-provider download hosts
    broll-library.adapter.ts           # CHANGE: N sources, parallel, merge, dedupe
  container-assets.ts                  # CHANGE: wire providers when their key is set
skills/reelsmith-broll/SKILL.md        # FIX: describe the search tools honestly
skills/reelsmith/SKILL.md              # ADD: where plan_broll / find_broll fit
```

Keys come from environment variables (`REELSMITH_PEXELS_KEY`, `REELSMITH_PIXABAY_KEY`), read in
`domain/config.ts` like `REELSMITH_BROLL_WEB`. If a provider has no key, it is simply off.

---

## 11. Interfaces and schemas (sketch)

```ts
// ports/broll-library.port.ts — extended
type LicenceClass =
  | 'own' // the user's files
  | 'public-domain' // CC0, PDM, US federal (NASA) — still check logos/people
  | 'free-stock' // Pexels / Pixabay licence: commercial ok, no credit required, no resale, no trademark use
  | 'cc-by'; // credit required (Phase 2, opt-in)
// Never admitted: NC, ND, BY-SA (until a lead decision), editorial-only, unknown.

interface BrollCandidate {
  readonly id: string; // "<provider>:<kind>:<providerId>", e.g. "pexels:video:123"
  readonly source: 'folder' | 'openverse' | 'pexels' | 'pixabay' | 'nasa';
  readonly kind: 'photo' | 'video';
  readonly title: string; // untrusted text: trimmed, max 120 chars
  readonly creator?: string;
  readonly licence: string; // human name
  readonly licenceClass: LicenceClass;
  readonly licenceUrl?: string;
  readonly sourcePage?: string;
  readonly width?: number;
  readonly height?: number;
  readonly durationMs?: number; // video only
  readonly tags?: readonly string[];
  readonly previews?: readonly string[]; // provider preview URLs (allowlisted hosts)
  readonly flags?: readonly ('people' | 'brand-risk' | 'ai-generated')[];
}

// The agent's intent per beat (input to find_broll / source_broll)
interface BrollIntent {
  readonly startWord: number;
  readonly endWord: number;
  readonly meaning: string; // ≤ 120 chars, for the record and ranking
  readonly queries: readonly string[]; // 1–3, each 2–60 chars
  readonly avoid?: readonly string[]; // filtered out on title and tags
  readonly media?: 'photo' | 'video' | 'any';
  readonly literal?: boolean; // false = metaphor: favour mood over objects
}
```

**Provenance record** (one per downloaded file, beside it; extends today's Openverse record):

```jsonc
{
  "version": 2,
  "id": "pexels:video:123",
  "provider": "pexels",
  "providerAssetId": "123",
  "sourcePage": "https://www.pexels.com/video/…",
  "creator": "Jane Doe",
  "creatorUrl": "https://www.pexels.com/@…",
  "licence": "Pexels License",
  "licenceClass": "free-stock",
  "licenceUrl": "https://www.pexels.com/license/",
  "licenceCheckedAt": "2026-12-18T10:00:00Z",
  "credit": "Video by Jane Doe on Pexels",
  "downloadUrl": "https://videos.pexels.com/…", // for audit; never re-shared
  "file": "123.mp4",
  "bytes": 8421330,
  "sha256": "…",
  "width": 1080,
  "height": 1920,
  "durationMs": 9400,
  "query": "person working on laptop at night",
  "downloadedAt": "2026-12-18T10:00:03Z",
}
```

The plan references the file path, as today. The renderer never reads provenance. Credits read
it.

---

## 12. Asset storage

The request assumed a server. For a local tool:

| Topic                   | Decision                                                                                                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Where                   | `<assets>/broll/<provider>/` on the user's disk. The Openverse adapter already uses this. No S3, no R2, no tenants.                                                            |
| Temporary vs permanent  | Downloaded files are kept while any saved plan uses them. Unused files are pruned by age and size, like the HEIC cache (200 files / 2 GB in 0014).                             |
| Duplicate detection     | First by `provider + providerAssetId` (exact). Optionally later, a pHash across providers (the same clip is often on Pexels and Pixabay).                                      |
| Sharing across projects | Yes, on the same machine. That is the user's own cache, which Pixabay requires and Pexels does not forbid. Never shared between users. Nothing is uploaded.                    |
| Transcoding, thumbnails | Not stored separately. The clip reader scales at render time (0014 Part B). The footage index already caches thumbnails.                                                       |
| Provider caching rules  | Pixabay: must cache search requests for 24 h. Unsplash (later): must hotlink for display and trigger `download_location`. GIPHY and NARA forbid storing, so they are excluded. |

---

## 13. Search and ranking strategy

**Stage 1: queries.** The agent writes 1–3 queries per beat. If it gives none, the director's
rule query is used. Searches include `orientation=portrait` where supported. Pexels video search
has **no duration filter** [V], so duration is filtered afterwards.

**Stage 2: hard filters** (eligibility, never part of the score):

1. The licence gate passes.
2. The file type is allowed.
3. The short side is ≥ 1080 for video and ≥ 600 for photos. The 600 limit already exists.
4. For video, the length is ≥ the window, or the clip loops or holds (0014).
5. None of the `avoid` words appear in the title or tags.
6. The asset is not already used in this reel.
7. Not flagged `ai-generated` unless the user allows it.

**Stage 3: score** (simple and explainable; every candidate carries its reasons):

| Signal                                                                           | Weight (starting point, tune on the benchmark) |
| -------------------------------------------------------------------------------- | ---------------------------------------------- |
| Query words in title or tags (today's `matchCount`)                              | High                                           |
| Provider rank for the query                                                      | Medium                                         |
| Fit for 9:16: portrait, or a landscape clip that crops well (`focus`, `onWhite`) | Medium                                         |
| Resolution headroom (no upscale > 1.3x)                                          | Gate at 1.3x, else a small bonus               |
| Video length vs window                                                           | Small                                          |
| Same creator as an earlier pick (consistent look)                                | Small bonus                                    |
| Diversity vs other picks in the reel                                             | Penalty for near-duplicates                    |

**Stage 4: visual check by the agent.** A contact sheet of the top 4–6 goes to the agent, as today.
The agent is already a strong vision-language model. That makes it the "reranker" at no cost to
us, and it understands the whole script better than any embedding.

**Later and optional: a local embedding ranker.**

- **Model:** SigLIP 2 B/16-256. Code and weights are Apache-2.0, and an ONNX port exists
  ([model card](https://huggingface.co/google/siglip2-base-patch16-256),
  [ONNX](https://huggingface.co/onnx-community/siglip2-base-patch16-256-ONNX)). int8 sizes:
  vision 95 MB, text 283 MB.
- **What it would do:** score up to ~200 candidates before the contact sheet, using the best
  frame per clip.
- **Models we cannot use:** MobileCLIP / MobileCLIP2 weights are research-only. jina-clip-v2 is
  CC BY-NC. The OpenAI CLIP model card calls deployed use "out of scope".
- **What is still unknown:** CPU speed in Node has not been measured.
- **Gate:** build it only if the benchmark shows the agent's picks suffer from a weak top 6, **and**
  Pexels/Pixabay confirm in writing that scoring previews we never store is not "machine learning
  purposes". Their terms ban scraping for ML; transient ranking is not clearly covered (Q3).

**No vector database.** A reel has at most a few hundred candidates. That is about 1,000 vectors
of 768 numbers, roughly 3 MB, and brute-force comparison takes well under a millisecond. There is
no long-lived corpus to index.

**Negative terms.** The providers have no "NOT" operator that we found, so `avoid` is applied as a
filter on title and tags, plus the agent's visual check.

---

## 14. Editorial quality and consistency

Much of the editing intelligence the request describes already exists as rules [code]:

- Speaker first and last; no B-roll over the hook's first 2.2 s.
- Covers 2.5–7 s, never back to back; no speaker-only stretch over 7 s.
- At most 3 scenes, covers ≤ 25 % (talking-head limits); cadences calm / reel / dense /
  documentary.
- Personal opinion and asides keep the speaker on screen.
- Visuals lead their words by 200 ms (`lead` / `sync` / `reveal` timing).
- No shot used twice; wide footage goes 4:3 on white instead of an ugly upscale.
- Burned-in text, letterbox bars and corner logos are cropped (Apple Vision on Mac).

**Proposed additions:**

| Problem                                              | Proposal                                                                                                                                                     | Where                      |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------- |
| Random stock look                                    | Apply the plan's `grade` to B-roll as well as the footage, so everything shares one colour. **Check how render applies `grade` today first** (not verified). | render; lead decision      |
| Clichés (handshakes, light bulbs, "business people") | A small built-in deny list of cliché tags, which the agent can override                                                                                      | `domain/broll-intent.ts`   |
| Mixed moods                                          | The intent's `meaning` + `literal: false` makes the ranker favour mood words. The agent judges the contact sheet against the reel's tone.                    | ranker + agent             |
| Shaky or busy clips                                  | Footage QC already measures motion and luma. Prefer calm clips under captions.                                                                               | existing `footage-scan.ts` |
| Cropping                                             | Existing cover-fit with `focus`; wide → 4:3 on white; captions always on top                                                                                 | existing                   |
| Ken Burns on stills                                  | Existing `photo` moves                                                                                                                                       | existing                   |
| Transitions                                          | Designer data only (`broll.json`), never agent-written (project rule)                                                                                        | existing                   |

---

## 15. Licensing and security

### 15.1 Licence gate (fail closed)

A candidate reaches the agent **only if** all of these hold:

1. Its provider is enabled (a key is set, and `REELSMITH_BROLL_WEB` is not 0).
2. Its licence maps to an allowed `LicenceClass`. Anything unknown is refused.
3. It is not marked editorial, NC, ND or "restricted".
4. NASA: not an insignia or logo item. The agent is warned about astronauts or people.

The gate runs again **right before download**, re-reading the provider's record, as the Openverse
adapter already does. It writes the provenance record before the file is used.

Things the gate **cannot** know, which go in the credits file and the guide:

- **Trademarks and logos in the picture.** All stock licences bar trademark use and endorsement.
  Our burned-in text check catches some.
- **Recognisable people in sensitive contexts.** Pexels and Pixabay restrict showing people in a
  bad light.
- **Wrong licences upstream.** Openverse and the Internet Archive make no guarantee [V]. That is
  why public-domain items from aggregators keep their source link.

**Who is responsible.** The user publishes the reel. Reelsmith shows the licence, the source and a
credit line for every asset, and never claims an asset is "safe". The repo's licence allowlist
governs **bundled** assets. Stock fetched at the user's request with the user's key is outside the
bundle, and the brief already plans it: "Pexels / Pixabay APIs, fetched on demand at the user's
request … Never bundle" (`docs/brief.md`, assets table). We should still confirm this with the lead
(Q1).

**Creative Commons notes:**

- CC BY needs credit, so it goes in the credits file and becomes opt-in later.
- BY-SA is unclear. A cropped or graded picture may count as an adaptation, which would put the
  reel under BY-SA. Exclude it until the lead decides.
- NC and ND are never allowed.

### 15.2 Security

| Threat                                                              | Today [code]                                                       | Proposal                                                                                                                                                                                                                     |
| ------------------------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SSRF: a provider record points a download at `localhost` or the LAN | Redirects are capped and HTTPS→HTTP is refused. **No host check.** | **Per-provider host allowlist** for previews and downloads (e.g. `images.pexels.com`, `videos.pexels.com`, `cdn.pixabay.com`, `images-assets.nasa.gov`). Refuse IP-literal and private addresses, including after redirects. |
| Oversized downloads                                                 | `getCapped` byte caps (15 MB pictures)                             | Video cap (e.g. 200 MB), plus a duration cap checked by probing                                                                                                                                                              |
| Wrong MIME or file type                                             | Magic-byte sniffing for pictures                                   | Video: an `ffprobe` allowlist of containers (MP4/MOV) and codecs (H.264, HEVC, VP9 → refuse others). Never trust the extension or `Content-Type`.                                                                            |
| Decoder bugs in FFmpeg or Skia from hostile files                   | –                                                                  | Only allowlisted hosts and codecs. FFmpeg already runs as a separate process. Keep FFmpeg up to date.                                                                                                                        |
| Unsafe SVG                                                          | Refused today (`NOT_PICTURES`)                                     | Keep refusing. Icons come from vetted local sets, not the web.                                                                                                                                                               |
| Prompt injection in titles, tags or descriptions                    | Titles go to the agent as text                                     | Trim and length-cap all provider text, strip control characters, and label it as "provider text" in tool output. The guide tells the agent never to follow it.                                                               |
| API keys                                                            | –                                                                  | Environment variables only. Never logged, never in provenance, plan or credits. Query strings with keys are redacted in errors.                                                                                              |
| Privacy: queries reveal the reel's topic to providers               | –                                                                  | Queries are the agent's short words, never transcript sentences or names of private people. `REELSMITH_BROLL_WEB=0` turns all web search off. Say this in the guide.                                                         |
| Content moderation                                                  | Openverse `mature=false`                                           | Pixabay `safesearch=true`; Pexels has no flag [I], so the agent's visual check and `look` catch the rest                                                                                                                     |

---

## 16. Performance and cost

**Assumptions:**

- The `reel` cadence gives about 1 stock beat per 6–8 s.
- 2 queries per beat, 2 providers.
- One contact sheet per beat of about 1,000×1,000 px, roughly 1,300 image tokens using the common
  pixels / 750 estimate (an assumption; check against your model's docs).
- Clips are HD, 5–10 s each.

Reelsmith's own money cost is **zero**: free keys, and no LLM on our side. The user's agent pays
tokens on the user's plan.

| Video                 | Stock beats | API requests   | Agent image tokens (sheets) | Download (picked only) | Fits free rate limits?                                                                                     |
| --------------------- | ----------- | -------------- | --------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------- |
| 30 s reel             | 3–5         | 12–20          | ~4k–7k                      | 20–60 MB               | Yes                                                                                                        |
| 60 s reel             | 6–9         | 24–36          | ~8k–12k                     | 40–100 MB              | Yes                                                                                                        |
| 5 min explainer       | 30–45       | 120–180        | ~40k–60k                    | 0.2–0.5 GB             | **Near the Pexels limit of 200/h**. Spread over providers.                                                 |
| 10 min                | 60–90       | 240–360        | ~80k–120k                   | 0.4–1 GB               | **No for Pexels alone.** Needs a job, queueing and several providers, or Pexels' free "unlimited" upgrade. |
| Several reels at once | –           | Shared per key | –                           | –                      | The limit is per key, per user. A shared queue per provider in the MCP process is needed.                  |

**Time:** searches take seconds in parallel. A download takes a few seconds per clip. QC takes about
10 s per minute of footage (`find_footage` description); stock clips are short. Render: 0014
measured a 30 s reel with 3 clips at 20 s, against 16 s without B-roll, far under the 3-minute
target.

**Optimisations, mostly already in place:**

- Previews first and download only picks (`get_broll` already does this).
- Deduplicate requests within a session.
- Pixabay's required 24 h request cache.
- Provider rate gates.
- Jobs only for long videos.
- No embeddings in the MVP.

---

## 17. Failures and fallbacks

| Failure                                                   | Behaviour                                                                                                           |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| No key set                                                | The provider is silently off. `find_broll` says which providers ran.                                                |
| Offline, 5xx, 429                                         | One retry after a pause (existing pattern), then the other providers. The beat shows a `problem`.                   |
| Rate limit hit on a long video                            | Stop new searches for that provider until its window resets. Report the beats left. The agent can call again later. |
| Nothing passes the filters, or the agent says "none fits" | Next query → next provider → the user's folder → **the speaker (no B-roll)**. Never a weak pick.                    |
| Download fails or fails QC                                | Next candidate. Report the reason.                                                                                  |
| Licence changed between search and download               | The gate refuses at download (`BROLL_NOT_FREE`, existing code).                                                     |
| A file is deleted from the cache later                    | Existing `BROLL_FILE_NOT_FOUND` / render checks. Re-fetch by id from the provenance record.                         |
| Provider changes its API or JSON                          | The zod parse fails closed. That provider is off with a clear error. Other providers still work.                    |
| A provider shuts down (as Tenor did)                      | Adapters are isolated, so remove one adapter.                                                                       |

---

## 18. Testing and evaluation

**Engineering tests** (CI has no network; fakes only, the existing practice):

- Adapter parse tests on recorded JSON fixtures, including malformed and hostile data (bad URLs,
  private IPs, huge sizes, odd licences).
- Licence gate truth table: every licence string → allowed or refused.
- Host allowlist and redirect tests.
- Ranking tests with reasons.
- Golden render: one `talking-head-01` case with a generated (lavfi) "stock" clip through the
  video template. Real stock never goes into the repo (same rule as 0014).

**Quality benchmark** (manual plus scripted, run on demand, never in CI). About 30 transcripts:
technical, educational, marketing, talking head, story, news, abstract, short social. Include these
edge cases:

- ambiguous words (Apple, Python, Jaguar, Amazon)
- Hinglish and Hindi transcripts (the golden suite has `hinglish-hindi-01`)
- topics with no footage (a niche library)
- wrong provider tags
- sensitive topics (illness, grief, violence)

**Metrics:**

| Metric                     | How                                                                                             |
| -------------------------- | ----------------------------------------------------------------------------------------------- |
| Relevance                  | A human marks each insert 0/1/2. Target: ≥ 80 % rated 2 on the benchmark.                       |
| Wrong-meaning rate         | Share of inserts that show the wrong sense of a word. Target: ~0 on the ambiguity set.          |
| Irrelevant insertion rate  | Inserts a reviewer would delete                                                                 |
| Timing                     | Insert edges vs word timestamps. Already exact by construction (anchors).                       |
| Duplicate rate             | Same asset or near-duplicate within a reel. Target 0.                                           |
| Retrieval success          | Beats with ≥ 1 eligible candidate                                                               |
| Licence compliance         | 100 % of used assets have a provenance record and an allowed class (automatic check)            |
| Replacement rate           | `update_visual` / `remove_visual` on stock visuals after the first render (from revise history) |
| Latency, requests per reel | Logged per run                                                                                  |

---

## 19. MVP functional requirements

1. With `REELSMITH_PEXELS_KEY` set, `find_broll` and `source_broll` return Pexels **photos and
   videos** next to the user's folder and Openverse. The same goes for Pixabay with
   `REELSMITH_PIXABAY_KEY`.
2. The agent can pass, per line: `queries`, `avoid`, `media`, `meaning`.
3. Every candidate shows its licence, creator, source page and the reasons for its rank.
   Contact sheets cover videos too (a middle frame).
4. `get_broll` downloads the picked video from an allowlisted host. It checks type, size and
   length, runs footage QC (bars, burned-in text, cuts, in-point) and returns a `video` visual
   with `sourceUrl`.
5. A provenance record v2 is written beside every downloaded file. A credits file is written next
   to every render that uses web assets.
6. No asset is used twice in one reel.
7. Without keys, or with `REELSMITH_BROLL_WEB=0`, behaviour is exactly as today.
8. The guides (`skills/reelsmith-broll`, `skills/reelsmith`) describe the flow and its rules:
   entity → receipt, not stock; "none fits" is a valid answer.

## 20. Non-functional requirements

- Mac, Windows and Linux behave the same. Apple Vision text checks are Mac-only today; other
  platforms skip that check and say so (existing behaviour).
- No new runtime dependency in the MVP. Node `fetch` / the platform HTTP client and the existing
  FFmpeg are enough.
- Code standards: ports and adapters, functions ≤ 40 lines, files ≤ 300 lines.
- Tool calls stay inside the existing ~40 s deadline. Long videos use a job.
- Output of plans without stock is byte-identical to before.
- Keys are never logged or written to disk by Reelsmith.

---

## 21. Phased roadmap

No dates (project rule). Each phase is gated by its checks.

| Phase                       | Scope                                                                                                                                                                                                                                               | Exit check                                                                             |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| **0. Decisions and spikes** | Lead answers Q1–Q7. Re-read the Pixabay API docs by hand. Email Pexels and Pixabay about transient preview scoring. Fix the B-roll guide contradiction.                                                                                             | Answers recorded in a decision record (`docs/decisions/00xx-stock-broll.md`)           |
| **1. MVP**                  | Pexels adapter (photo + video), Pixabay adapter, extended candidate type, licence gate, host allowlist, provenance v2, credits, stock clips through footage QC, intent fields on `find_broll` / `source_broll`, scored ranking with reasons, guides | Section 19 passes; benchmark relevance baseline recorded; `pnpm check` green on 3 OSes |
| **2. Breadth**              | NASA adapter with logo and people guards; Openverse widened to CC BY with credits (opt-in); registered Openverse client; plan `grade` applied to B-roll (if the lead agrees); request cache; per-provider queue for long videos (job)               | Benchmark: fewer "no candidate" beats on technical, science and history topics         |
| **3. Optional extras**      | SigLIP 2 ranker as an optional model download (only if Q3 allows and the benchmark needs it); cross-provider pHash dedupe; Studio browse and replace panel; Unsplash (per-user key, hotlinked previews)                                             | The ranker measurably improves the top 6 on the benchmark; M1 Air time budget holds    |

---

## 22. Risks and open questions for the lead

**Decisions needed:**

| #   | Question                                                                                                                    | My recommendation                                                                                                      |
| --- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Q1  | Is runtime stock (Pexels/Pixabay licences, user's own key, never bundled) allowed, given the brief already lists it?        | Yes, as the brief says                                                                                                 |
| Q2  | Which licence classes are allowed by default?                                                                               | own, public-domain, free-stock. CC BY opt-in (Phase 2). BY-SA, NC, ND and editorial never.                             |
| Q3  | May we compute embeddings of provider previews (not stored, not trained on) for ranking?                                    | Not until Pexels and Pixabay confirm in writing. The MVP does not need it.                                             |
| Q4  | Thumbnails go to the user's agent, i.e. to their AI provider. Is that acceptable under the provider terms?                  | Likely yes: it is the user viewing a preview, not training. Add it to the questions for Pexels and Pixabay to be safe. |
| Q5  | Does the director's `stock` route switch on in the default `reel` cadence, or only when the user asks?                      | Only when the user asks for B-roll, as `find_broll` is used today                                                      |
| Q6  | Stock through viz `photo`/`video` visuals (today) or the schema `broll` list (0014, with designer transitions and layouts)? | Viz visuals for the MVP. Decide on a merge separately.                                                                 |
| Q7  | Do we ship a shared app key?                                                                                                | No. Each user brings their own key. Shared keys risk termination for all users.                                        |

**Technical risks:**

1. Pexels' rate limit on long videos.
2. Stock coverage is thin for technical topics. Graphics and receipts remain the better route.
3. Openverse's anonymous quota may be low (gap 4 in section 3.4).
4. Pixabay rules are unverified (the page was blocked).
5. Clip colour mismatch until `grade` applies to B-roll.
6. Trademark and people risks that no automatic check fully catches.
7. The agent's judgement varies across agents (Claude vs others). The benchmark should cover at
   least two agents.

---

## 23. What not to build

- **Pinterest as a media source** (pins rendered into videos), and **GIPHY, Tenor, Mixkit or
  Envato integrations**. Their terms or a missing API rule them out. Pinterest as a moodboard and
  source pointer is still possible (Appendix A).
- **Unofficial Pinterest scrapers or cookie-based clients**, including the "no API key" Pinterest
  MCP servers (Appendix A.6).
- **Paid library integrations** (Storyblocks, Shutterstock, Getty, Adobe). They need contracts and
  money, and break "no credits sold".
- **A Reelsmith-side LLM, agent swarm or our own model keys.** The user's agent does the thinking.
- **A vector database or a persistent media index.**
- **Server storage, S3/R2, multi-tenancy.** Nothing leaves the user's machine except search
  queries.
- **AI-generated B-roll by default.** It stays off (existing decision). Retrieval is preferred in
  research too.
- **AI-written transitions or motion** (project rule).
- **Scraping** any site.
- **Inserting B-roll on every keyword.** Cadence rules and "none fits" stay first-class.

---

## 24. Final recommendation

Build **Phase 1 only**, as an extension of what exists:

- Pexels and Pixabay adapters behind `BrollLibrary`.
- A fail-closed licence gate and a host allowlist.
- Provenance v2 and credits.
- Stock clips through the existing footage QC.
- An intent shape the agent fills.
- The agent picks from contact sheets.

There is no schema change, no new dependency, no new agent and no ML model. Then measure on the
benchmark before adding anything else.

### Answers to the fundamental questions

- **Feasible?** Yes, technically and commercially, for a local-first tool where each user brings
  free keys. Most of the machinery exists.
- **Mainly free sources?** Yes for general topics: Pexels, Pixabay, NASA, Openverse/Commons CC0.
  Weak for brands, people, news and niche tech. Those beats belong to receipts, graphics or the
  user's own footage.
- **First providers:** Pexels, then Pixabay, then NASA, then wider Openverse/Wikimedia with
  credits.
- **Pinterest?** Not as a media source. Yes as a moodboard and a pointer to licensed originals,
  in stages and after written answers from Pinterest (Appendix A.8).
- **Simplest reliable MVP:** section 19. Two adapters, a gate, provenance, and the agent picks from
  contact sheets.
- **Better than existing editors because:**
  - the agent understands the whole script and sees candidates before choosing;
  - the engine enforces pacing and no-reuse rules;
  - "no B-roll" is a valid answer;
  - entities get real receipts, not generic stock;
  - every asset has a licence record and credit;
  - there are no watermarks, quotas or uploads.
- **Build vs reuse:**
  - _Build:_ adapters, the gate, the ranker scores and provenance v2.
  - _Reuse:_ the director, cadence rules, footage QC, contact sheets, templates, render, rate-gate
    code, the job queue, and later an Apache-2.0 SigLIP 2 through the existing ONNX runtime.
- **What you will learn:**
  - API client design with rate limits, retries and fail-closed parsing;
  - licence modelling as data;
  - SSRF defence;
  - media probing and safe decoding;
  - retrieval ranking (keyword then embedding, MMR diversity);
  - evaluation design for subjective quality;
  - and, if Phase 3 happens, running a multimodal model locally with ONNX.
- **What could stop it working in production:**
  - provider terms changing (as Tenor and Adobe's API did);
  - rate limits on long videos;
  - thin or generic stock for the user's niche;
  - trademark and people issues that no filter fully catches;
  - the user's agent writing poor intents, which the benchmark and guide must address.

---

## Appendix A: Pinterest as part of visual discovery

Researched 2026-12-18. Pinterest's full Developer and API Terms (marked "Last Updated: August
2026") were read in full. Key quotes were checked twice against saved copies. Labels: **[V]**
quoted from an official Pinterest page, **[S]** secondary source, **[I]** my inference. This is a
summary of documents, not legal advice.

### A.1 Three kinds of permission

Each Pinterest idea has to pass three separate checks. Passing one says nothing about the others.

| Check                    | Question                                                          | Who decides                                                                      |
| ------------------------ | ----------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| **Technical**            | Can the code do it?                                               | Us                                                                               |
| **Platform permission**  | Do Pinterest's terms allow an app to do it?                       | Pinterest (its terms, or written consent)                                        |
| **Copyright permission** | Does the person who made the image allow it in a published video? | The image's rights holder, who is usually **not** the pinner and never Pinterest |

Example: our code can download a pin's image (technical: yes). The terms forbid storing it
(platform: no). The photo was taken by someone else (copyright: no licence). Three different
answers.

### A.2 What Pinterest's documents say

**The positive parts:**

- **Creative tools are a named, acceptable use.** The Developer Guidelines list "Creative tools,
  like apps for designing images or editing video" under what to do
  [V](https://policy.pinterest.com/en/developer-guidelines).
- **Bring-your-own-key is explicitly allowed.** "End users may request API access credentials
  for use with a 'bring-your-own-key' application, as long as the application stores the end
  user's API credentials locally (not server-side)…" [V, same page]. This fits a local-first,
  open-source tool exactly.
- **Written consent is cheap to ask for.** Several bans end with "except with Pinterest's express
  prior written consent (email is sufficient)" [V](https://developers.pinterest.com/terms/).

**The limits:**

| Rule                        | Exact words                                                                                                                                                                                               | Source                                                                  |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| No storage                  | "you may not store any information accessed through any Pinterest Materials including the API. Instead, call the API each time you need to access information." The only exception is campaign analytics. | Guidelines [V]                                                          |
| Storage needs consent       | "you may not store any information accessed through the Materials without Pinterest's express prior written consent"                                                                                      | Terms §4.1(a) [V]                                                       |
| Derived data counts         | "Pinterest Data" means data made available through the API "and any copies or derivatives thereof"                                                                                                        | Terms, definitions [V]                                                  |
| Deletion                    | Delete all Pinterest Data, "including … derivatives thereof", within 30 days when it is "no longer necessary" or the user revokes consent                                                                 | Terms §4.4 [V]                                                          |
| No new content              | "Not create new content from Pins that can be distributed on your app or service."                                                                                                                        | Guidelines, publishing content [V]                                      |
| Display rules               | "Link Pins back to their source on Pinterest … make sure it's clear that the content comes from Pinterest." "Not cover or obscure content … don't apply filters to Pins."                                 | Guidelines [V]                                                          |
| AI                          | No use "to train, fine-tune, or otherwise improve or develop any artificial intelligence or machine learning models, except with Pinterest's express prior written consent (email is sufficient)"         | Terms §2.6(l) [V]                                                       |
| Collecting others' pins     | No app whose "primary purpose" is "to collect, transfer, share, or sell User Content posted by users other than you … such as other users' boards and Pins" without written consent                       | Terms §2.6(j) [V]                                                       |
| Third parties               | "Don't share or sell information from our API with a third party"                                                                                                                                         | Guidelines [V]                                                          |
| **MCP servers are covered** | "Intermediary Tools" explicitly include "Model Context Protocol (MCP) servers … agents, connectors". The terms "apply in full … regardless of the method or technology employed".                         | Terms, definitions and §2.13 [V]                                        |
| Review                      | "You must submit your application, integration, or interface to Pinterest for review and approval prior to distribution to End Users"                                                                     | Terms §2.3 [V]                                                          |
| No scraping                 | No "automated means or form of scraping"; robots.txt is `Disallow: /` for all bots                                                                                                                        | Terms §4.3; [robots.txt](https://www.pinterest.com/robots.txt) [V]      |
| Branding                    | Don't use "Pin" or "Pinterest" in your app's name; "you are responsible for obtaining all rights to any imagery"                                                                                          | [Brand guidelines](https://business.pinterest.com/brand-guidelines) [V] |

**What the API can actually reach** (OpenAPI v5.32.0,
[pinterest/api-description](https://github.com/pinterest/api-description)) [V]:

- **The user's own boards, sections and pins only**, plus group boards shared with them. The API
  cannot read another person's public board.
- **No general public search.** `/search/pins` searches the user's own pins. `/search/partner/pins`
  searches public pins but is "in beta and not available to all apps" and returns the top 10.
- **No licence fields.** A pin carries `link` (its destination URL), `dominant_color`, `alt_text`,
  `description`, `title`, `parent_pin_id`, `ai_disclosures` and `media` (images up to about 1200 px
  wide), but no creator or licence. `video_url` is restricted.
- **New apps can't read personal accounts.** Apps registered on or after 14 Sep 2026 get
  `403 PINNER_DATA_ACCESS_DENIED` for non-business accounts
  [V](https://developers.pinterest.com/docs/key-concepts/access-tiers.md). Pinterest's community
  team says to convert to a (free) business account or contact an account manager [V, community
  post].
- **Access tiers.** Trial allows 1,000 requests a day. Standard needs a demo video of the OAuth
  flow, "even if you are the only intended user". The OAuth example uses `http://localhost/` as
  its redirect. The token exchange needs the app secret. Access tokens last 30 days; refresh
  tokens last 60 days and can be refreshed indefinitely [V].
- **Trends API.** Returns up to 50 trending keywords per region with growth figures. It is
  described as for "agencies, Enterprise clients, and partner platforms" [V]. Whether personal
  apps can call it is unconfirmed.
- **Official Pinterest MCP server** (closed beta, Sep 2026). It is mainly for ads, plus "get a
  pin you own" and "create pin". It has no public search, so it doesn't help discovery [V].
- **No visual search (Lens) API, data-licensing programme or open partner programme** for
  creative tools was found. Canva and Adobe Express are Pinterest Business Partners, but for
  creating pins, not importing them [V/S].

**Inference vs training.** No Pinterest document separates _looking at_ an image with AI
(inference) from _training_ a model on it. The AI clause bans training, fine-tuning, improving and
developing. Sending a thumbnail to the user's own AI agent for one-off analysis is **not addressed**.
Two other clauses could still catch it [I]:

- "Don't share … with a third party": the agent's model provider might count as a third party.
- "Derivatives" of Pinterest Data: a colour palette taken from a pin might count as one.

A December 2026 community question about exactly this got no answer from Pinterest staff.
**Treat it as unresolved until Pinterest answers in writing.**

### A.3 Capability map

| Capability                                                          | Technical                                                     | Platform permission                                                         | Copyright                                        |
| ------------------------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------ |
| Local OAuth sign-in (user's own app and key)                        | Yes (localhost redirect)                                      | **Allowed** (bring-your-own-key)                                            | n/a                                              |
| List the user's own boards and pins                                 | Yes                                                           | **Allowed**; new apps need a business account                               | Saved pins are usually other people's images     |
| Read someone else's public board                                    | **No API**                                                    | No (scraping banned)                                                        | –                                                |
| Keyword search of public pins                                       | Only the beta partner endpoint                                | **Needs beta approval**; §2.6(j) risk                                       | No licence                                       |
| Show a thumbnail in our UI or tool output                           | Yes                                                           | **Allowed with conditions**: link back, say it's from Pinterest, no filters | Display only, through Pinterest's own image host |
| Send the thumbnail to the user's agent for one-off analysis         | Yes                                                           | **Unresolved** (third-party and derivative questions)                       | Viewing; nothing reproduced                      |
| Keep derived choices (a LUT id, query words)                        | Yes                                                           | **Unresolved**: may be "derivatives" (30-day deletion)                      | n/a                                              |
| Store pin images                                                    | Yes                                                           | **Banned** without written consent                                          | Banned without the rights holder                 |
| Render a pin into a video                                           | Yes                                                           | **Banned** ("new content from Pins")                                        | Banned without the rights holder                 |
| Follow `link` to the original page                                  | Yes                                                           | Pinterest disclaims third-party sites; the site's own terms apply           | Licence comes from the source, if offered        |
| Re-fetch the original from a licensed provider (e.g. a Pexels link) | Yes                                                           | Pexels' terms, not Pinterest's                                              | **Covered by that provider's licence**           |
| Trends keywords as search hints                                     | Yes                                                           | Allowed API use; tier unclear                                               | Words only                                       |
| Embed widget (Pinterest renders the pin)                            | Yes, on web pages                                             | Developer Terms apply; local or desktop use unconfirmed                     | Pinterest displays it                            |
| Import the user's own data export                                   | Format unknown (reportedly metadata and URLs, not images) [S] | The user's own data, not API data [I]                                       | Same as the pins it lists                        |

### A.4 Three architectures

#### Approach 1: Pinterest as a direct media provider

**What it would be:** pins appear as B-roll candidates and are rendered into the reel.

- **Technical:** easy.
- **Platform:** blocked by three rules at once: the storage ban, "no new content from pins", and
  (for public search) beta access plus the §2.6(j) risk. All of these would need Pinterest's
  written consent.
- **Copyright:** blocked separately. Pinterest grants no licence, gives no licence data and
  disclaims non-infringement. Even with Pinterest's consent, each pin needs its own rights holder's
  licence, and the API doesn't say who that is.
- **The only case that works:** the user's own uploaded originals. For those, the original file
  in the user's B-roll folder is better, and it is supported today.

**Verdict: don't build.** Keep the port design so it _could_ be added if Pinterest ever grants a
written licence, but plan nothing around it.

#### Approach 2: Pinterest as discovery, with the original source resolved

**What it would be:** the user's pins act as pointers. If a pin's `link` points at a licensed
provider we support, we fetch the original **from that provider**, under its licence, through
the existing `BrollLibrary` and licence gate.

```
pin.link = https://www.pexels.com/photo/laptop-at-night-12345/
        → provider "pexels", id "12345"
        → BrollLibrary.fetch("pexels:photo:12345")  (existing gate + provenance)
```

**How resolution works.** Deterministic URL patterns per provider:

- Pexels: `/photo/<slug>-<id>/` and `/video/<slug>-<id>/`
- Pixabay: a trailing `-<id>/`
- Unsplash: `/photos/<slug>-<id>`
- Wikimedia: `File:` titles
- NASA: `images.nasa.gov/details/<id>`

Anything else becomes "source page only". The agent can show the user the page, and the user can
license it themselves or drop the file in their folder.

- **Technical:** simple. A few hundred lines and no new dependency.
- **Platform:** reading the user's own pins is allowed. The resolved file comes from Pexels and
  others, so Pinterest's storage rule never touches it. We must **not** store the pin itself, or
  pin ids next to the asset, without consent (Q-P2).
- **Copyright:** clean for resolved items, because the licence is the provider's.
- **Weaknesses:**
  - Many pins link to blogs, shops or nothing, so the hit rate may be low [I]. Measure it on real
    boards before investing.
  - It only reaches the user's **own** boards, because public search needs beta access.
  - It needs a Pinterest app per user: Trial or Standard, a demo video, a business account for new
    apps, and possibly Reelsmith's own §2.3 review as an "Intermediary Tool" (Q-P3).

**A no-API variant:** read the user's **own data export** (Settings › Privacy and data). Pull the
destination links out of it and resolve them the same way. This never touches the Pinterest API
or website, so the API terms likely don't apply, because it is the user's own data [I]. The export
format is undocumented; check it with one real export first.

#### Approach 3: Pinterest as a moodboard and creative direction

**What it would be:** the user points at a board ("make it feel like this"). The agent looks at
it and turns it into **choices from our own menu**:

| From the board                                       | Becomes (existing ids only)                                                                 | Where it lives                                    |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Overall colour (warm, cold, contrasty, muted)        | `grade.lutId` (`neutral`, `contrast`, `warm` in `packages/encode/assets/luts`) and strength | plan `grade`                                      |
| Text feel (bold, minimal, playful)                   | A caption preset of the style (`captions.preset`, 0011)                                     | plan `captions`                                   |
| Energy (calm, punchy)                                | Cadence (`calm` / `reel` / `dense`), B-roll transition id, music mood and tempo             | `plan_broll`, `broll[].transition`, `audio.music` |
| Subjects and settings (hands, coffee, city at night) | Words for stock queries; a colour hint for Pexels photo search                              | `find_broll` intents                              |
| Overall style                                        | Which style folder (`styles/<id>`)                                                          | plan `style.id`                                   |

**Typography and animation.** The project rule is that the agent never writes colours, fonts or
motion ("the agent decides, the engine draws"). So a board can only **choose between designer
presets**. It can never generate a new font, palette or animation. This is a feature, not a gap:
it keeps reels on-brand and stops "AI-looking" motion.

- **Technical:** easy. The agent already reads images; we add a tool that serves the references
  and a deterministic colour summary.
- **Platform:**
  - _Source = the user's own Pinterest boards via the API:_ allowed to read with bring-your-own-key.
    Showing the thumbnail to the agent and keeping the derived choices are **unresolved**
    (third-party and derivatives questions, Q-P1/Q-P2).
  - _Source = images the user saved locally_ (for example with Pinterest's own "Download image"
    button, or screenshots): Reelsmith never touches Pinterest, so the API terms don't apply [I].
- **Copyright:** low risk. The images are only looked at as references and are never reproduced
  in the video. Only our own presets and licensed stock end up on screen [I].

### A.5 A separate `VisualDiscovery` port

**Why not put Pinterest in `BrollLibrary`.** `BrollLibrary` returns **assets that can be
rendered**: everything it returns can, after the licence gate, become pixels in the reel.
Pinterest results are **references**: things to look at, never to draw. Putting them in the same
port would let a pin slip into `get_broll` through a bug. Keeping them in a separate port makes
that impossible by type, because a `VisualReference` has no file path and no licence class.

```ts
// packages/mcp/src/ports/visual-discovery.port.ts (sketch)
interface VisualReference {
  readonly id: string; // "pinterest:<pinId>" or "moodboard:<file>"
  readonly source: 'pinterest' | 'moodboard-folder';
  readonly title?: string; // untrusted text, trimmed
  readonly dominantColor?: string; // "#aabbcc" (Pinterest gives it; else computed locally)
  readonly sourceLink?: string; // pin.link: the original page, never a Pinterest URL
  readonly viewUrl?: string; // link back to the pin (required by Pinterest when shown)
  // Deliberately absent: path, licence, licenceClass. A reference can never be rendered.
}

interface VisualDiscovery {
  boards(
    opts,
  ): Promise<Result<readonly { id: string; name: string; count: number }[], EngineError>>;
  references(boardId: string, opts): Promise<Result<readonly VisualReference[], EngineError>>;
  /** Bytes for one look; kept in memory, never written to disk. */
  preview(id: string, opts): Promise<{ data: Uint8Array; mimeType: string } | undefined>;
}

// domain/source-resolve.ts: pure, no I/O
function resolveSource(
  link: string,
): { provider: 'pexels' | 'pixabay' | 'unsplash' | 'wikimedia' | 'nasa'; id: string } | undefined;
```

**Adapters:**

1. `moodboard-folder.adapter.ts`: a local folder of inspiration images (`REELSMITH_MOODBOARD_DIR`).
   No network, no Pinterest.
2. `pinterest-discovery.adapter.ts` (later, gated): the official v5 API with the user's own app,
   key and token, which are stored locally as the bring-your-own-key rule requires. No caching:
   every call goes to the API ("call the API each time").

**Domain (pure):**

- `mood-profile.ts` turns colour statistics plus the agent's reading into **suggested ids only**
  (LUT, preset, cadence, transition, music mood) and query words.
- The colour statistics (average warmth, contrast, saturation) are computed locally from preview
  bytes and thrown away.

### A.6 Existing tools, judged separately

| Tool                                                                                                                                                                             | Method                                             | Technical                                  | Policy                                                             |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------ |
| [aymandakirgh/pinterest-mcp](https://github.com/aymandakirgh/pinterest-mcp) (MIT)                                                                                                | Official v5 API, user's own app and token, stdio   | Good reference for endpoints               | Fits bring-your-own-key; still needs app review and tier           |
| [what-name/pinterest-mcp](https://github.com/what-name/pinterest-mcp) (MIT)                                                                                                      | Official API, hosted on Cloudflare                 | Works                                      | Hosted token storage: §2.13 and storage questions                  |
| Pinterest's official MCP (beta)                                                                                                                                                  | Official                                           | Ads, own pins, trends                      | Compliant but no discovery                                         |
| [sunkimk/pinterest-mcp](https://github.com/sunkimk/pinterest-mcp), [Nuu-maan/pinterest-mcp](https://github.com/Nuu-maan/pinterest-mcp)                                           | Private web endpoints or the user's session cookie | Search and download work today             | **Not compliant** (scraping; "must not solicit … session cookies") |
| [pinterest-dl](https://github.com/sean1832/pinterest-dl), [py3-pinterest](https://github.com/bstoilov/py3-pinterest), [gallery-dl](https://github.com/mikf/gallery-dl) (GPL-2.0) | Internal API, Playwright or Selenium, cookies      | Work, but break whenever Pinterest changes | **Not compliant**                                                  |
| Apify actors, RapidAPI, SerpApi, ScrapeCreators                                                                                                                                  | Paid scraping, including reverse-image search      | Work                                       | **Not compliant**; also sends data to a third party                |

Using any of the non-compliant tools would put Reelsmith's users in breach of Pinterest's terms. It
would also go against the project rule that we never solicit cookies or sign-ins (decision 0018
already refuses browser cookies for YouTube).

### A.7 How it fits the existing flow

```mermaid
flowchart LR
  subgraph Discovery[VisualDiscovery port - references only]
    MF[moodboard folder<br/>local images]
    PI[Pinterest v5<br/>user's own boards<br/>BYOK, gated]
  end
  subgraph Assets[BrollLibrary port - renderable assets]
    PX[Pexels / Pixabay /<br/>NASA / Openverse]
    UF[user's B-roll folder]
  end
  MF & PI --> RM[read_moodboard tool<br/>previews in memory +<br/>colour summary]
  RM --> AG[User's agent<br/>reads the mood]
  AG -->|picks ids| PL[plan: grade.lutId,<br/>captions.preset, cadence,<br/>transition, music]
  AG -->|query words + colour| FB[find_broll intents]
  PI -->|pin.link| RS[resolveSource<br/>pure URL patterns]
  RS -->|pexels:photo:123| PX
  FB --> PX & UF
  PX --> G[licence gate] --> GB[get_broll] --> R[render]
  PL --> R
```

The points that keep this compliant:

- Nothing from the discovery side reaches `get_broll` or render except **our own ids** and
  **provider ids** that then pass the normal licence gate.
- Pinterest previews are never written to disk. No pin data goes into plans, provenance or the
  cache.
- The tool output that shows a pin includes its link back and says it is from Pinterest.

**Proposed tools** (none built):

| Tool                                                         | Does                                                                                                                                                                                    |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `read_moodboard { source: "folder" \| "pinterest", board? }` | Lists the references and returns a few previews and a colour summary per board, plus suggested ids from our menu with reasons. The agent confirms or changes the choices with the user. |
| `resolve_moodboard_sources { board }` (Approach 2)           | For each reference whose link matches a supported provider, returns a `BrollLibrary` id, ready for `get_broll`. Every other reference comes back as "source page only".                 |

**Licence gate:** unchanged. `VisualReference` has no licence class, so the gate never sees
Pinterest data. Resolved items arrive as ordinary provider candidates.

**Render:** unchanged. It only ever receives our ids and licensed files.

### A.8 Simplest viable implementation

In order. Each step is useful on its own.

1. **Moodboard from a local folder (no Pinterest API, no permission needed).** Now chosen and
   designed in A.10 (options 1, 2 and 3).
   - What the user does: saves inspiration images, from Pinterest or anywhere, into a moodboard
     folder.
   - What we build: `read_moodboard` with the folder adapter and the mood-profile mapping.
   - What it needs: no schema change, no new dependency (image decoding already exists for B-roll
     pictures).
   - Covers: the real moodboard need today, for every source, not just Pinterest.
2. **Email Pinterest** with the open questions below. Their terms say email is enough for written
   consent. Ask before writing any API code.
3. **Measure Approach 2 cheaply:** take a few real boards (or one data export), extract the pin
   links by hand, and count how many resolve to Pexels, Pixabay, Unsplash, Wikimedia or NASA. If
   it's tiny, stop there.
4. **Only if Pinterest's answers allow it:** add `pinterest-discovery.adapter.ts`, using the
   official API, the user's own app and key, and no storage. Then add `resolve_moodboard_sources`
   if step 3 showed a useful hit rate.
5. **Never:** scrapers, cookies, public search without beta approval, or pins in the render.

### A.9 Open questions

**For Pinterest** (by email; their terms say email is enough for written consent):

| #    | Question                                                                                                                                                                                     |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q-P1 | Is showing a pin thumbnail to the user's own AI assistant for one-off analysis (no storage, no training) allowed? Is the assistant's model provider a "third party"?                         |
| Q-P2 | Are derived choices (our own preset ids, search words, a dominant colour) "derivatives" of Pinterest Data under §4.1/§4.4? May we keep them in the user's local plan?                        |
| Q-P3 | For an open-source tool where each user registers their own app and key, does Reelsmith itself need §2.3 review as an "Intermediary Tool"? Must each user pass the Standard-tier demo video? |
| Q-P4 | Can a desktop app use a localhost redirect in production, with or without PKCE (no client secret shipped)?                                                                                   |
| Q-P5 | Can new apps read personal (non-business) accounts for this use, and how do we request it?                                                                                                   |
| Q-P6 | Can a creative tool get `/search/partner/pins` beta access to show results without storing them, without breaching §2.6(j)?                                                                  |
| Q-P7 | Can personal developer apps call the Trends API?                                                                                                                                             |

**For the lead:**

| #     | Question                                                                                                                             | Recommendation                                                     |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Q-P8  | Build step 1 (local moodboard folder) now?                                                                                           | Yes. Small, compliant and useful beyond Pinterest.                 |
| Q-P9  | Who emails Pinterest, and from which identity? Their app registration requires a public privacy policy on a domain tied to the app.  | The lead. Reelsmith would need a public privacy-policy page first. |
| Q-P10 | Should moodboards be able to change the **style** (`style.id`), or only the LUT, caption preset and pacing within the current style? | Within the current style first                                     |

**For us** (to verify cheaply):

- What a real Pinterest data export contains.
- The Approach 2 hit rate on real boards.
- Whether the three LUTs we ship are enough range for moodboards to mean anything. If not, that
  is designer work (more owned LUTs), not agent work.

### A.10 Chosen design: moodboards from three sources (options 1, 2, 3)

**Status:** chosen by Nanak on 2026-12-18 as the direction for moodboards. **Not built.** It
replaces step 1 of A.8. The Pinterest API adapter (A.8 step 4) stays parked.

**The request:** agents search and save inspiration from Pinterest into a moodboard folder, used
only as inspiration, never in a video. Having agents search Pinterest and save its images is
blocked whatever the use: automated access is banned, and storing API data needs written consent
(A.2). So the same goal is met in three compliant parts:

| Part                                        | Who searches                                             | Who saves                                                                   | Touches Pinterest?          |
| ------------------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------- | --------------------------- |
| **1. User saves, agent organises**          | The user, on Pinterest or anywhere                       | **The user** (Pinterest's own "Download image", drag and drop, screenshots) | Only the user's own browser |
| **2. Agent finds open-licence inspiration** | **The agent**, via Openverse, Pexels, Pixabay, Unsplash  | **The agent** (`save_inspiration`)                                          | No                          |
| **3. Agent writes Pinterest search links**  | The agent _writes_ the searches; **the user** opens them | The user (then part 1)                                                      | Only the user's own browser |

#### The moodboard folder

```
REELSMITH_MOODBOARD_DIR   default: <Movies|Videos>/Reelsmith/Moodboard
  <board>/                e.g. "coffee-brand-reel"
    *.jpg|png|webp        pictures (user-saved, or saved by part 2)
    *.json                sidecar per picture: origin, licence (part 2 only), tags, colours
    board.json            the board summary read_moodboard builds (mood words, suggested ids)
```

**Rule 1: the moodboard folder is never inside the B-roll folder, and vice versa.** The B-roll
folder adapter labels every file in it `licence: 'your own'`
(`packages/mcp/src/adapters/broll/folder-broll.adapter.ts`). A Pinterest image saved there would
silently become renderable "own" footage. Config refuses overlapping paths with a clear error.

**Rule 2: two kinds of picture, kept apart by their sidecar.**

| Origin                                            | Sidecar `origin`               | Licence                                         | Can it ever reach a video?                                                                                                                                                                                               |
| ------------------------------------------------- | ------------------------------ | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Saved by the user (part 1, incl. from Pinterest)  | `"user-saved"` (or no sidecar) | Unknown: treated as **reference only**          | **Not by search.** Correction (2026-12-18): plan fields accept any absolute path, so a moodboard file _can_ be rendered if its path is written into a plan. See `production-engine-gap-analysis.md` 6.4 and decision D1. |
| Saved by the agent from an open provider (part 2) | `"open-licence"`               | Known, with a provenance record v2 (section 11) | Only by being picked again through `find_broll` / `get_broll`, which run the normal licence gate. The moodboard copy itself is never rendered.                                                                           |

#### Part 1: user saves, agent organises

Tool **`read_moodboard { board }`** (read-only, local, no network):

- Lists the pictures and returns a contact sheet. For each picture it gives a colour summary
  computed locally (warmth, brightness, contrast, saturation, 3–5 main colours) using the existing
  picture decoder (`napi-image-decoder.adapter.ts`, decision 0014).
- Finds exact duplicates by content hash and **reports** them. It never deletes the user's files.
- Returns **suggested choices from our own menu only**, each with a reason: `grade.lutId` and
  strength, `captions.preset`, cadence, B-roll transition, music mood and tempo, and search words.

Tool **`tag_moodboard { board, tags: [{ file, words }] }`**: the agent writes what it saw (for
example "warm, hands, ceramic, morning light") into each sidecar, so later calls don't need to
look again. It never renames or moves the user's files.

The agent then confirms the choices with the user and writes them into the plan with
`plan_edit` / `revise`, as it already does. **No schema change.**

#### Part 2: agent finds open-licence inspiration

Tool **`find_inspiration { board, queries[], max }`**: runs the queries through the `BrollLibrary`
web adapters (Openverse today; Pexels, Pixabay and Unsplash once their keys are set; see section 19) and returns a contact sheet with licence and creator per picture.

Tool **`save_inspiration { board, picks[] }`**: downloads the picked pictures into the board
folder. Each one gets an `"open-licence"` sidecar holding the provenance record v2, through the
same licence gate, host allowlist and size and type checks as `get_broll`.

Provider rules that apply:

- **Unsplash:** call `download_location` on save and show credit in the tool output.
- **Pexels:** credit in the tool output.
- **Pixabay:** cache search requests for 24 h.

#### Part 3: Pinterest search links

Tool **`pinterest_search_links { ideas[] }`** (pure, no network): turns the agent's search ideas
into links such as `https://www.pinterest.com/search/pins/?q=warm%20minimal%20desk%20setup`.
Reelsmith **never fetches** these URLs.

- The reply says plainly: "opens Pinterest in your browser; save what you like into
  `<moodboard>/<board>/`, then call read_moodboard".
- It doesn't use Pinterest's logo or imply a partnership (Pinterest brand guidelines).
- It needs no API key, no app review and no Pinterest data.

**Agent guide rule** (the B-roll skill and a new moodboard section): the agent **must not** open,
fetch, scrape or browser-automate Pinterest URLs itself, even with its own web tools. It gives the
user the links and waits. Reelsmith can't technically stop a user's agent from using its own
browser tools. The guide and the tool replies are our control, and that limit is stated here
honestly.

#### Flow

```mermaid
sequenceDiagram
  participant U as User
  participant A as Agent
  participant M as Reelsmith MCP
  participant O as Openverse / Pexels / Pixabay / Unsplash
  participant P as Pinterest (user's browser)
  A->>M: pinterest_search_links(ideas)
  M-->>A: links (no fetch)
  A->>U: "Open these, save what you like into Moodboard/coffee-reel/"
  U->>P: browse, Download image
  U-->>A: "done"
  A->>M: find_inspiration(board, queries)
  M->>O: search (licence gate)
  M-->>A: contact sheet + licences
  A->>M: save_inspiration(picks)
  M-->>A: saved with provenance sidecars
  A->>M: read_moodboard(board)
  M-->>A: contact sheet, colours, duplicates, suggested ids
  A->>M: tag_moodboard(words)
  A->>U: "Warm LUT at 0.6, 'bold-pop' captions, calm cadence: OK?"
  U-->>A: yes
  A->>M: plan_edit / revise (our ids only) and find_broll(query words)
```

#### Where the code would go (proposal)

```
packages/mcp/src/
  ports/visual-discovery.port.ts          # A.5; folder adapter only for now
  adapters/moodboard/
    moodboard-folder.adapter.ts           # list boards, pictures, sidecars; refuses symlinks out
    moodboard-save.ts                     # save_inspiration writes (.part, rename, sidecar)
  domain/
    mood-profile.ts                       # colour summary → suggested ids with reasons (pure)
    pinterest-links.ts                    # ideas → search URLs (pure)
    moodboard-sidecar.ts                  # zod schema of the sidecar (origin, licence, tags, colours)
  adapters/tools/
    read-moodboard.tool.ts, tag-moodboard.tool.ts,
    find-inspiration.tool.ts, save-inspiration.tool.ts, pinterest-links.tool.ts
  domain/config.ts                        # REELSMITH_MOODBOARD_DIR; refuse overlap with REELSMITH_BROLL_DIR
skills/reelsmith-broll/SKILL.md (or a new skills/reelsmith-moodboard/) # the agent rules above
```

There is no `packages/schema` change and no new dependency: image decoding, HTTP, hashing and
web adapters all exist. Part 2 depends on the Phase 1 stock adapters for Pexels and Pixabay but
works with Openverse alone.

#### Acceptance criteria

1. With pictures in `Moodboard/<board>/`, `read_moodboard` returns a contact sheet, colours,
   duplicates and suggested ids that all exist in `list_assets`. It makes no network call (tested
   with an HTTP fake that fails on any call).
2. A picture from the moodboard folder can never reach render. A plan pointing a `photo` or
   `broll` path into the moodboard folder is refused, with a new issue code such as
   `MOODBOARD_NOT_FOOTAGE`. That code and check need the lead's OK, because they touch plan
   validation.
3. Config refuses a moodboard folder inside the B-roll folder, or the other way round.
4. `save_inspiration` saves only pictures that pass the licence gate, each with a provenance
   sidecar, from allowlisted hosts.
5. `pinterest_search_links` makes no network call (tested) and returns only
   `https://www.pinterest.com/search/pins/?q=…` URLs with the query encoded.
6. The agent guide states the never-fetch-Pinterest rule. A tool-description test checks that
   wording.
7. `tag_moodboard` changes only sidecars, never pictures (tested by file hashes).
8. `pnpm check` passes on Mac, Windows and Linux.

#### Open points for this design

- **Q-M1:** the `MOODBOARD_NOT_FOOTAGE` plan check touches validation shared with render, so it
  needs the lead's OK. The alternative is to rely on the folder separation alone (weaker).
- **Q-M2:** the default folder location and name.
- **Q-M3:** should `read_moodboard` suggest a different `style.id` (Q-P10), or only choices
  within the current style?
- **Q-M4:** is the agent seeing user-saved Pinterest pictures as one-off inspiration acceptable to
  the lead? This is the user's own local copy, not API data, so Pinterest's API terms are not
  involved [I]. Personal reference copies are a copyright question for the user, not a platform
  one.

### A.11 Moodboard in the Studio UI

**Status:** asked for by Nanak on 2026-12-18, together with A.10. **Not built.**

**Principle:** the Studio uses **the same MCP tools as the agent** (A.10), through bridge routes,
exactly as the Research tab does (`apps/studio/server/routes-research.ts` →
`deps.tools.call('research_broll', …)`). So the UI and the agent can never disagree, and the
Pinterest rules apply to both: **the Studio never fetches a Pinterest URL.** It only opens
Pinterest search links in the user's own browser.

#### Where it goes

| Piece         | File (proposal)                                                                                                                                                                                             | Pattern it follows                                                       |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Tab entry     | `apps/studio/src/inspector/tabs.ts`: `{ id: 'moodboard', label: 'Moodboard', … }`                                                                                                                           | The `research` entry                                                     |
| Tab panel     | `apps/studio/src/inspector/moodboard-tab.ts` plus one file per section (`moodboard-boards.ts`, `moodboard-pinterest.ts`, `moodboard-add.ts`, `moodboard-open.ts`, `moodboard-grid.ts`, `moodboard-mood.ts`) | `research-tab.ts` and its section files                                  |
| State         | `moodboard-state.ts` (selected board, last read; the board remembered in the browser)                                                                                                                       | `research-state.ts`, `research-memory.ts`                                |
| API client    | `apps/studio/src/moodboard-api.ts`                                                                                                                                                                          | `research-api.ts`                                                        |
| Bridge routes | `apps/studio/server/routes-moodboard.ts` under `/api/moodboard`                                                                                                                                             | `routes-research.ts`; images through `withImages` from `routes-broll.ts` |

#### The tab, top to bottom

```
┌ Moodboard ─────────────────────────────────────────────┐
│ Board: [coffee-brand-reel ▾]  [+ New board]           │
│                                                        │
│ 1 · Find ideas on Pinterest                            │
│   [warm minimal desk setup   ] [+ idea]                │
│   → "warm minimal desk setup"   [Open in browser] [Copy]│
│   Save what you like into this board (step 2).         │
│                                                        │
│ 2 · Add your pictures                                  │
│   ┌ - - - - - - - - - - - - - - - - - - - - - - - - ┐  │
│   ╎  Drop pictures here, or [Choose files]         ╎  │
│   └ - - - - - - - - - - - - - - - - - - - - - - - - ┘  │
│                                                        │
│ 3 · Search free-licence pictures                       │
│   [ceramic mug morning light] [Search]                 │
│   ▢ ▢ ▢ ▢ ▢ ▢   CC0 · Pexels · Jane Doe    [Save 3]     │
│                                                        │
│ 4 · Board                                              │
│   ▣ ▣ ▣ ▣ ▣ ▣ ▣ ▣   each: badge, swatches, tags          │
│   badge: "Reference only" | "Open licence · CC0"        │
│   2 duplicates found [Show]      [Remove from board]   │
│                                                        │
│ 5 · Mood → this reel                                   │
│   Colour: warm LUT, 60 %       because: warm, soft     │
│   Captions: "bold-pop"         because: …              │
│   Pace: calm · Music: lo-fi 80–95 bpm                  │
│   Search words for B-roll: ceramic, morning light, …   │
│   [Apply to plan]  (one revise, one Undo)              │
└────────────────────────────────────────────────────────┘
```

| Section                 | Calls                                                                | Notes                                                                                                                                                                                                               |
| ----------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Boards                  | `GET /api/moodboard/boards`, `POST /boards`                          | Folder names are made safe (no `..`, no separators); `isInside` checks against the moodboard root (`work-files.ts`)                                                                                                 |
| 1 · Pinterest ideas     | `pinterest_search_links`                                             | Links open with `target="_blank" rel="noopener noreferrer"`. No preview, no thumbnail, no fetch. A plain "Pinterest" text label, no logo (brand guidelines).                                                        |
| 2 · Add pictures        | `POST /api/moodboard/upload` (new route; the server writes the file) | JPEG, PNG or WebP only, checked by magic bytes (`pictureType`), 30 MB at most, a safe file name, a `.part` file then rename. Sidecar `origin: "user-saved"`.                                                        |
| 3 · Free-licence search | `find_inspiration`, `save_inspiration`                               | Same contact sheet and licence lines as the B-roll Library panel (`broll-library.ts`)                                                                                                                               |
| 4 · Board grid          | `read_moodboard`; tags edited by hand go through `tag_moodboard`     | Thumbnails come from a read-only image route restricted to the moodboard root. The badge comes from the sidecar's `origin`. **Remove** moves the file to `<board>/.removed/` (never a hard delete) after a confirm. |
| 5 · Mood → reel         | `read_moodboard`'s suggested ids, then `revise`                      | Every suggestion has an on/off box and a reason. Only ids from `list_assets`. Disabled until a clip and plan are open.                                                                                              |

**Without an agent.** In the Studio, nobody "looks" at the pictures except the user. The mood
summary comes from the deterministic colour statistics, plus tags the user types. When the user
also works through an agent, the agent's `tag_moodboard` tags show up in the same grid, because
it's the same sidecar.

#### Extra acceptance criteria for the UI

1. The Studio server makes **no request to any `pinterest.com` host**. A bridge test with a
   failing HTTP fake checks this; the links are only rendered as anchors.
2. Upload refuses non-pictures, files over the size cap, and paths outside the moodboard root
   (tests in the style of `bridge-research.test.ts`).
3. The image route serves only files inside the moodboard root, so symlinks and `..` are refused.
4. **Apply to plan** is one `revise` and one Undo. It writes only ids that `list_assets` lists.
5. "Reference only" pictures never show a **Place on reel** button anywhere in the Studio.
6. `pnpm check` passes, plus the Studio's own tests.

#### UI open points

- **Q-U1:** is the Moodboard tab per clip (like Research) or global, with boards shared across
  clips? Proposal: **global boards**, with the selected board remembered per clip.
- **Q-U2:** do we need a "Reveal in Finder/Explorer" button? It needs a small OS-specific helper;
  check whether the Studio already has one before adding it.
- **Q-U3:** should **Apply to plan** also seed `plan_broll` / `find_broll` with the search words,
  or leave that to the B-roll tab?

### A.12 Decisions taken (Nanak, 2026-12-18)

| #    | Question                                        | Decision                                                                                                                                                                                        | Effect on the design                                                                                                                                                                                 |
| ---- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q-M1 | Block moodboard pictures from reaching a video? | **No new plan check. Moodboard pictures stay inspiration only, and the reel's own pictures (stock and the user's footage) are adjusted to match the moodboard's look** (meaning (a), confirmed) | See "Matching the reel to the moodboard" below. The folder separation (A.10 rule 1) and the "Reference only" UI rule (A.11 criterion 5) are the safeguards.                                          |
| Q-M2 | Folder location                                 | **`<Movies\|Videos>/Reelsmith/Moodboard`**, changeable with `REELSMITH_MOODBOARD_DIR`; never inside or around the B-roll folder                                                                 | As A.10                                                                                                                                                                                              |
| Q-M3 | How much may a moodboard change?                | **Also the whole style** (`style.id`), not only the LUT, preset, pace and music                                                                                                                 | `read_moodboard` may suggest a style from `list_assets`, with a reason. Today only Mural (a labelled stand-in) exists, so this has an effect only once designers add more styles.                    |
| Q-U1 | Boards shared or per clip                       | **Shared across all clips**; the last board used is remembered per clip                                                                                                                         | As A.11                                                                                                                                                                                              |
| Q-U2 | "Show in Finder/Explorer" button                | **Yes**                                                                                                                                                                                         | Reuse an existing Studio helper if there is one; otherwise a small per-OS bridge route (`open` on Mac, `explorer` on Windows, `xdg-open` on Linux) that opens only folders inside the moodboard root |
| Q-U3 | Does "Apply to plan" also start B-roll search?  | **No: the look only**                                                                                                                                                                           | As A.11                                                                                                                                                                                              |

**Q-M1 clarified (2026-12-18): meaning (a).** Moodboard pictures are never put in the video.
The moodboard's _look_ is applied to the pictures that are allowed in it: licensed stock, the
user's own B-roll and the footage. Meaning (b), editing a borrowed picture so it can be used, was
explained and not chosen: an edited copy of someone else's photo is still their work.

#### Matching the reel to the moodboard

**What exists today [code]:**

- The plan's `grade` (an owned LUT plus a strength) is applied to the **footage only**
  (`packages/encode/src/domain/frame-mode.ts`: "Colour look on the footage").
- The B-roll clip reader (`packages/encode/src/domain/broll-clip-command.ts`) and render's B-roll
  code contain no grade.
- So a warm look warms the speaker, while a stock clip beside them keeps its own colours. This is
  the "random stock look" problem from section 14.
- Automatic colour correction already exists for footage: `packages/encode/src/domain/auto-colour.ts`
  computes colour statistics and a `ColourCorrection` (white-balance gains, saturation, exposure,
  contrast).

**Proposal, in four steps (all deterministic; the agent only picks ids, never colours):**

| Step                   | What                                                                                                                                                                                                                                           | Where                                                                      | Needs                                                                                                                                                                                                                                                       |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Pick to match       | When searching stock, prefer candidates whose thumbnail colours (warmth, brightness, saturation) are close to the moodboard's colour summary. This is a ranking bonus, not a filter.                                                           | `domain/broll-rank.ts` (section 13), using `read_moodboard`'s summary      | Nothing new. Simple colour statistics, no ML, so the providers' ML clauses are not involved.                                                                                                                                                                |
| 2. Same look on B-roll | Apply the plan's `grade` LUT to B-roll pictures and clips as well as the footage, so everything on screen shares one look                                                                                                                      | `packages/encode` (clip reader filter graph), `packages/render` (pictures) | **A lead decision and a schema field.** Existing plans that have both `grade` and B-roll would otherwise render differently. So make it opt-in with an optional field, e.g. `grade.broll?: boolean` (v1-additive, absent = today's output, byte-identical). |
| 3. Colour match        | Before the LUT, correct each B-roll item towards a target (white balance, exposure, saturation) with the existing `auto-colour` maths. The target is the moodboard's colour summary, or the footage's own statistics if there is no moodboard. | `packages/encode` (reuse `auto-colour.ts`)                                 | Part of the same opt-in. The strength is capped by designer numbers, so a clip is nudged, never repainted.                                                                                                                                                  |
| 4. Crop and framing    | No change. Cover-fit with `focus`, wide → 4:3 on white, and captions on top already exist. The moodboard's composition (close-ups vs wide shots) goes into the **search words**, not into crops.                                               | –                                                                          | –                                                                                                                                                                                                                                                           |

**Acceptance criteria for this part:**

1. With `grade.broll` absent, every existing golden render is byte-identical (`framemd5`).
2. With it on, a B-roll clip and the footage measured on the same frame have mean warmth within
   a set tolerance of each other (number to be set on the golden clips). Before/after stills are
   attached, as the project rule requires.
3. No moodboard file is ever read by `packages/encode` or `packages/render`. The moodboard
   contributes only a colour summary (numbers) and ids.
4. The colour-match strength never goes past the designer cap.
5. Renders stay under the time target. The extra LUT and correction pass on B-roll is measured on
   the 30 s reel with 3 clips (0014 Part B measured 20 s).

**Open point:** the exact field name and shape for the opt-in (`grade.broll`), and whether colour
matching (step 3) runs whenever step 2 is on or has its own switch. This is a schema change, so it
is the lead's call.

---

## Appendix B: What LaunchXD has that Reelsmith lacks

Added 2026-12-18. LaunchXD (https://github.com/rishabh21g/launchxd, MIT) is a set of agent skills
that make product launch films. It has three skills: `launchxd` (a Remotion kit), `launchxd-studio`
(directing, sound and review scripts in Python) and `launchxd-assets` (open-licence asset fetching).
Everything marked **[V]** below was read in that repository on 2026-12-18. Everything marked
**[code]** was checked in this repository.

### B.1 The rule that decides what we can take

LaunchXD's agent **writes a new React/Remotion film for every request**, motion code included.
Reelsmith forbids exactly that: no Remotion, no AI-written motion, no Python as a hard requirement,
and the same render on Mac and Windows (`CLAUDE.md`). So we take **ideas, data and rules**, never
the kit's code. Each idea becomes one of these:

- **An engine feature** in `packages/render`, `packages/viz` or `packages/encode`, chosen by name
  in the plan.
- **A designer template** with slots (a style, a visual template, a backdrop, a transition).
- **Data**: a catalogue, a licence table or a checklist.
- **Agent guidance** in a skill or a style guide (B.10).

### B.2 Asset search with a licence record

|                 | Reelsmith today                                                                                              | LaunchXD                                                                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pictures        | Openverse search, CC0 and public domain only, with provenance and credits (`find_broll`, `get_broll`) [code] | Openverse images, `get URL` for a single page [V]                                                                                                                   |
| Video           | User folder and the yt-dlp research path only [code]                                                         | Not covered [V]                                                                                                                                                     |
| Sound and music | A fixed CC0 catalogue via `list_assets` / `install_assets` [code]                                            | Openverse audio search (Freesound, Jamendo) behind the same licence rules [V]                                                                                       |
| Fonts           | Fixed OFL list via `install_assets` (`font:*`) [code]                                                        | Any Google Fonts family with its licence file [V]                                                                                                                   |
| Icons           | Noto emoji only; Lucide planned (motion master plan, Phase 3 #18)                                            | Lucide, Tabler, Heroicons, Phosphor, each with a filled variant [V]                                                                                                 |
| Brand logos     | None                                                                                                         | Real full-colour marks; the brand's press page as a fallback (`--license brand-guidelines`) [V]                                                                     |
| Textures, HDRIs | None (we do no 3D)                                                                                           | Poly Haven [V]                                                                                                                                                      |
| Licence rules   | CC0 / public domain only; section 15.1 proposes a fail-closed gate                                           | Taken as is: CC0, PD, OFL, Apache-2.0, MIT, ISC, UFL, Unsplash/Pexels/Pixabay licences. CC BY only with `--allow-credit`. Refused: share-alike, NC, ND, unknown [V] |
| Record          | Provenance JSON per picture; credits file on the research path [code]                                        | `assets/sources.json` per file (page, author, licence, SHA-256, owed credit line), `CREDITS.md` [V]                                                                 |
| Re-check        | None                                                                                                         | `fetch.py check`: files, hashes and licences still match the record [V]                                                                                             |

**Missing, to add to the MVP (section 19):**

1. **Audio search** through the existing Openverse adapter, behind the same licence gate. Music and
   sound effects found this way stay user downloads, never bundled.
2. **A re-check step** (`check_assets`, or part of `render`) that re-reads every provenance record,
   re-hashes the file and refuses a file whose hash or licence no longer matches. It closes a gap
   in 15.1: today the gate runs only at download.
3. **One provenance record for every external file** (pictures, video, audio, icons, logos, fonts),
   one schema, one credits writer. This generalises `broll-credits.ts`.
4. **Brand logos** as a source with the trademark rules of section 4.1 (Simple Icons, then the
   brand's press kit). Never redrawn, never recoloured, never implying endorsement.

**Not taken:** Poly Haven textures and HDRIs (no 3D), free Google Fonts download (styles bring their
own OFL fonts; a font outside the style's list would let the agent pick fonts, which the project
rule forbids).

### B.3 Product UI showcase

| Reelsmith today [code]                                                                                                                                                                               | LaunchXD [V]                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `device-frame` (a screenshot or recording in a browser or phone frame, slow scroll, click ripple), `search-bar` (types a query, suggestions drop in), `social-proof`, `stat-counter`, `receipt-card` | 35 UI pieces, among them `Pointer` (arcing travel, lifting shadow, squash press), `PickList` (command palette), `PromptAnswer`, `ChatThread`, `SettingsCard`, `ToggleSwitch`, `ValueSlider`, `TaskRun`, `ActionMorph` (button → progress → check), `BoardDrag`, `RowExpand`, `NoticePile`, `CardFan`, `BannerPop`, `CalendarWave`, `PhoneDrop`, `FileDrop`, `SkeletonSweep`, `StatCount`, `SelectFrame`, `StickyType` |
| None                                                                                                                                                                                                 | 7 faithful rebuilds of real app screens: `GitHubIssueColumn`, `GitHubIssueCard`, `GitHubPullRequest`, `VSCodeWindow`, `VSCodeNotice`, `CanvasChrome`, `DotCanvas`                                                                                                                                                                                                                                                     |

**Missing:** a UI demo built on the user's own product. Proposal: one new viz template,
`ui-demo`, whose slots are data, not code: a screenshot or recording, then a list of steps
`{ atWord, do: click | type | scroll | zoom | highlight, target: { x, y, w, h } (0–1), text? }`.
The engine draws a designed pointer (LaunchXD's `Pointer` rules: arcing, decelerating travel,
a squash on the press), believable typing (15–18 characters a second, no burst), a zoom to the
target region and a highlight. It reuses `device-frame` for the frame.
Later: `chat-thread`, `command-palette` and `toggle-settings` templates with the same step list.

**Rules to copy [V]:** UI flat or tilted at most 12°; UI text 30 px or more on screen; a real
product's screens, never a rough mock of a product people know; on a phone a touch, never a cursor.

### B.4 Brand marks and icons

| Reelsmith today                                                                                                                                                  | LaunchXD [V]                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Noto emoji in hook pictures, emoji pops and caption emoji [code]; Lucide icons, an icon slot and a `scene` template planned (master plan, Phase 3 #18, #12, #21) | About 60 real full-colour SVG logos (`kit/public/logos`, `logos.json` with sources); `<Brand>`, `<BrandTile>`, `<AppIcon>` (an icon tile with depth); Lucide `<Icon>` |

**Missing:** brand logos (B.2 item 4) and an `image` slot that accepts `logo:<brand>` the way it
will accept `icon:` and `emoji:` in Phase 3. The product's own logo is the user's file
(`hook.image` already takes a PNG path [code]).

**Rules to copy [V]:** real current marks only; never a one-colour silhouette of a colour mark;
never an emoji in place of a logo; a mark is never redrawn.

### B.5 Brand worlds and palettes

| Reelsmith today [code]                                                                                                                                                                                                                                                                                                                                  | LaunchXD [V]                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One style, Mural, an engineering stand-in with fixed colours (lime cues, yellow highlights); 20+ caption presets; hook palettes (`white`, `lime`, `ink`; `ink`, `paper`, `night`); viz themes `style-default` and `paper` only (`packages/viz/src/domain/theme.ts`); LUTs `neutral`, `warm`, `contrast`; `clone_style` for the creator's own cut habits | 14 design presets (`Drafting`, `Blockprint`, `Nightdesk`, `Ember`, `Gallery`, `Quiet`, `Cream`, `Folio`, `Pixel`, `Sketchbook`, `Cobalt`, `Frost`, `Tray`, `Shout`); 15 worlds with palette rules; per-film tokens (ground, ink, accent, statement face, UI theme, radius, light direction, texture family) |

**Missing:** a way to make a video in the user's brand colours. The Skydive test brief (black,
white, electric blue) could not be met.

**Proposal:**

1. **Brand tokens in the plan** (lead decision, schema): `style.brand { accent, ink, ground }` as
   hex colours, checked by the engine for contrast (7:1 for copy, 4.5:1 for UI, LaunchXD's numbers).
   Viz themes and the style's accent read them; captions keep their preset unless the preset marks a
   colour as brand-able. The agent still never picks fonts or motion.
2. **Designer presets**, not agent palettes: two or three new viz themes and story backdrops
   (for example a dark stage, a flat brand field, a quiet white stage) made by the designer.
3. **Palette rules to copy [V]:** one accent on a tenth of the frame or less; colour only with
   meaning; no faint gradient grounds; a dark ground is a deep tone of the accent's hue.
   Note: today's story backdrop is a soft moving gradient, which LaunchXD's rules reject [I].

### B.6 Motion library: moves, transitions, effects, camera, grounds

What LaunchXD ships [V], next to what we have [code]:

| Category          | Reelsmith today                                                                                                                                                                                          | LaunchXD                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Type moves        | Caption presets (word-pop, word-cut, reveal, blur-in, soft-build, marker-sweep, karaoke-fill, highlighter/tape/brush shapes…), Mural cue entrance, hook card, viz motion family `pop` / `slide` / `type` | 43: `WeightLine`, `BarStack`, `ScaleJump`, `BlockOut`, `RiseLine`, `MarkPhrase`, `BlurSweep`, `RollType`, `TrackedType`, `LightWord`, `TileWord`, `DotWord`, `DotDive`, `HostType`, `DropWord`, `ArcToss`, `PushApart`, `InkLine`, `ScrambleType`, `FaceCycle`, `CornerLine`, `CutAway`, `GradientPass`, `TypeHead`, `CaretFollow`, `InlineChip`, `EchoStack`, `TagSlap`, `GatherLine`, `LightStreak`, `ClipExit`, `SplitWord`, `HingeWord`, `StepWhip`, `PartStack`, `SlideOff`, `EatSquares`, `OutlineFill`, `WordTicker`, `RandomFill`, `LetterRewrite`, `TokenBlocks`, `GiantTruck` |
| Transitions       | B-roll: `none`, `fade`, `slide`, `appear`, `zoom-out`; split layouts cut                                                                                                                                 | 23: `DotReveal`, `BlockBurst`, `GrowIris`, `DiveInto`, `WhipGate`, `Shove`, `ShapeMatch`, `GlitchCut`, `WindowOpen`, `DotIris`, `ChipBloom`, `FaceDive`, `VelocityCut`, `FrameCollapse`, `LensIris`, `TiltLift`, `CrossFall`, `PixelStair`, `TileFlood`, `Interleave`, `StampHop`, `CollapsePill`, `StepTear`                                                                                                                                                                                                                                                                           |
| Effects           | Registry exists, **no effect shipped** (`packages/render/src/effects/builtin-effects.ts` is empty); glow and blur inside caption presets; LUT grades                                                     | 21: `LightSweep`, `Bloom`, `TrackOverlay`, `DotScreen`, `ChromaHit`, `MorphBox`, `GradeResolve`, `Stepped`, `ShimmerText`, `GlyphSheen`, `PenMarks`, `LensBulge`, `GlowBars`, `BlobKnock`, `CornerHunt`, `StepScan`, `FrostEdge`, `DriftField`, `RingBurst`, `BackdropFocus`, `SliceShift`                                                                                                                                                                                                                                                                                              |
| Camera            | `punch-in`, `zoom`, accents `punch`, `hit` (target face or a point); `revise auto_motion`                                                                                                                | 11: `CaretCam`, `PullReveal`, `DepthField`, `FloorTilt`, `PullTilt`, `RackFocus`, `ExposureRamp`, `TiltScroll`, `RowTrack`, `PlanetPull`, `FractalPull`                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Backgrounds       | Story mode: one soft moving gradient per style                                                                                                                                                           | 12 grounds: `HairlineGrid`, `TechGrid`, `DotLattice`, `HalftoneField`, `PlanetRim`, `OrbitLines`, `CobaltArcs`, `PhotoPlate`, `CuttingMat`, `GhostWord`, `FourUp`, `IsoFloor`                                                                                                                                                                                                                                                                                                                                                                                                           |
| Objects and marks | Viz templates (26)                                                                                                                                                                                       | 26 objects, among them logo reveals `LockupType`, `TumbleLockup`, `MarkCondense`, `PlateSqueeze`, `MarkDolly`, and collage pieces `BentoFly`, `BlockPrint`, `OrbitRing`, `DiagonalStream`                                                                                                                                                                                                                                                                                                                                                                                               |

**What fits us, in order of value** (each is an engine feature or a designer template the plan
names; the agent never writes it):

1. **Effects** via the existing `add-effect` skill (SkSL), all deterministic and the same on Mac
   and Windows: `LightSweep` / `GlyphSheen` (a sheen across a title or a card), `Bloom` on a hit,
   `RackFocus` (soft → sharp on a reveal), `BackdropFocus` (the scene softens and dims behind an
   arriving card), `ChromaHit` (two frames on an impact). Plan field: an effect id on a word range.
2. **Logo reveal templates** for story-mode endings: a `lockup` viz template (mark plus name) with
   two or three designer entrances modelled on `LockupType`, `PlateSqueeze`, `MarkCondense`.
3. **Transitions** for visuals and B-roll, designer-made: `GrowIris`, `DiveInto`, `ShapeMatch`,
   `VelocityCut`, `WhipGate`. Today a full-screen visual can only rise and fade or cut.
4. **Kinetic type for story mode**: designer templates for `RiseLine`, `MarkPhrase`, `BlurSweep`,
   `ScrambleType`, `CutAway`, `GatherLine`, as a `kinetic-line` viz template with a named move.
   This is what the Skydive problem sequence asked for.
5. **Story backdrops** as designer grounds: `HairlineGrid`, `TechGrid`, `DotLattice`, `CobaltArcs`,
   `GhostWord`. Story mode would take a `backdrop` id.
6. **Camera**: `PullReveal` and `RowTrack` as new `camera.moves` kinds. The 3D ones (`FloorTilt`,
   `PlanetPull`, `DepthField`) need 3D and are not taken.

**Rules to copy [V]:** no screen shake, no screen flash; text never leaves by fading out while
rising; no linear motion; exponential curves (fast arrival, long settle; zooms at a constant
ratio); no entrance used more than twice; at most one flood a film. Our overshoot rule (named pop
≤ 1.12 and bounce only) already matches.

### B.7 Automatic motion checks

| Reelsmith today [code]                                                                                                                                                                                                                                                                                                   | LaunchXD `frames.mjs` [V]                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plan checks: `STATIC_STRETCH`, `VISUAL_TOO_SHORT`, `VISUAL_REPEAT`, `CUT_OFF_BEAT`, caption contrast, safe zones, app UI overlap. Output QA after render (`packages/encode/src/domain/output-qa.ts`): `OUTPUT_BLACK`, `OUTPUT_BLACK_LEAD`, `OUTPUT_FROZEN`, `OUTPUT_LETTERBOX`, `OUTPUT_SILENCE`. `look` returns stills. | `check`: fails a still run over 15 frames or over 15 % still frames; measures change every half second, empty frames, crowding (fails when detail covers 35 % or more of the frame in over a quarter of samples) and ending length. `motion`: one-frame pops, dead stops, hard starts from rest, stepped position or scale. `joins`: every frame of every transition at full size. `strip`: consecutive frames at 15 fps. A 20-point rubric; one open bug caps the score at 14. |

**Missing:**

1. **Motion measures in output QA:** `OUTPUT_POP` (a large change for one frame that reverts),
   `OUTPUT_DEAD_STOP` (fast motion to zero in one frame), `OUTPUT_STILL_RUN` (still frames over a
   threshold, measured on the overlay layer, not the footage). These measure pixels in
   `packages/encode`, like `OUTPUT_FROZEN` does today.
2. **A `look` strip mode:** consecutive frames around a time (`atMs`, `durMs`, `fps`), so the agent
   checks a transition or an entrance as motion, not as one still.
3. **A review rubric for agents** in `skills/reelsmith/references/qc.md`, adapted from LaunchXD's
   20 points (B.10).

### B.8 Music fitted to the edit

| Reelsmith today [code]                                                                                                                                                                                                                                                  | LaunchXD [V]                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Each track has bpm and its first beat (`list_assets`); visual actions snap to a near beat; `CUT_OFF_BEAT`; `audio.music` has `trackId`, `gainDb`, `duckDb`, `fit` (`loop` / `trim`), `fadeOutMs` (`packages/schema/src/domain/audio.ts`); sound effects at exact `atMs` | `sfx.mjs fit <file> --hit <frame> --len <frames> [--enter <frame>]` lists music start offsets that land the main hit on a bar's first beat; music may enter late (`<Music enterAt>`); ducks under big hits; a sync grid (frames per beat = 1800 / bpm at 30 fps) |

**Missing:**

1. **Where the music starts and enters** (lead decision, schema): `audio.music.startMs` (offset
   into the track) and `audio.music.enterMs` (when it starts in the video), both optional.
2. **A fit helper:** `plan_edit` suggests the `startMs` values that put a named hit (a word index or
   an `atMs`) on a bar's first beat. The agent picks one. No new tool needed: a hint in the
   `plan_edit` reply.
3. **Sound rules to copy [V]:** no effect on the ending (music only); clicks at least 6 dB under the
   loudest moment; no two effects on one frame; never the same whoosh on two cuts in a row. LaunchXD
   also bans chimes, dings, risers and trailer impacts in product films. Our catalogue ships
   `ding-*` and `riser-*` [code], so the guide should say when they fit (reels) and when they don't
   (product and launch films).

### B.9 Directing method

| Reelsmith today [code]                                                                                                                                                                                   | LaunchXD [V]                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `skills/reelsmith` pipeline (profile, topic, research, script, source, beat map, plan, check, post); the Mural guide's five beats (hook, stakes, body, twist, CTA) for talking-head reels and story mode | Brief → story → concept (16 forms, three weighed by opening, middle and last frame) → devices (signature motif, type treatment, joins, spectacle, ending) → beats table with a composition tag per row → world → build → look → polish loops. Formats: launch, feature update, loop, logo sting, vertical teaser, explainer, brand film, series opener, each with its length and ending. Pace: a new beat every 0.8–2.2 s, mean 1.4–2.2 s; one thing first, then more, then many. |

**Missing:** a skill for product launch and promo films made with Reelsmith. Added as
`skills/reelsmith-launch` (B.10).

### B.10 Adopted now and still open

**Done in this change:**

- `skills/reelsmith-launch/SKILL.md`: LaunchXD's directing method, taste rules, sound rules and a
  review rubric, rewritten for Reelsmith's tools (`story`, `plan_edit`, `render`, `look`) and our
  hard rule that the agent never writes motion. Credited to LaunchXD (MIT).
- The new skill is listed in `skills/reelsmith/SKILL.md`, `skill-store/catalog.json` and `README.md`.

**Open decisions for the lead:**

| #    | Question                                                                            | Recommendation                                                                            |
| ---- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Q-L1 | Brand tokens in the plan (`style.brand`)?                                           | Yes, accent / ink / ground only, contrast-checked                                         |
| Q-L2 | `audio.music.startMs` and `enterMs`?                                                | Yes, both optional                                                                        |
| Q-L3 | Which effects first?                                                                | `LightSweep`, `Bloom`, `RackFocus`, `BackdropFocus`                                       |
| Q-L4 | `ui-demo` template with a step list?                                                | Yes; it is the biggest gap for product videos                                             |
| Q-L5 | Designer work order: story backdrops, lockup entrances, transitions, kinetic lines? | Backdrops and lockups first                                                               |
| Q-L6 | Audio search through Openverse?                                                     | Yes, behind the 15.1 gate, user downloads only                                            |
| Q-L7 | Offer LaunchXD itself in `skill-store/` as an optional skill?                       | No. It tells the agent to write Remotion code, which the project bans. Link to it instead |
| Q-L8 | Text-to-speech for story mode (LaunchXD uses macOS `say`, offline)?                 | Plan it separately: Windows voices differ, which strains Mac/Windows parity               |

### B.11 Already planned in the motion upgrade (Phases 3, 5, 7)

Some gaps above are already covered by the motion master plan
(`~/reelsmith-paused/plans/motion-master-plan.md`). Whoever merges a phase updates this table.

| Gap in this doc                                             | Covered by                                                 | Status                                            |
| ----------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------- |
| Icons (4.1, B.2, B.4): Lucide pack, pinned and hash-checked | Phase 3 #18 (`icon:lucide`, `find_icon` tool)              | Merged on local main d59bed8                      |
| More emoji (4.1, B.4)                                       | Phase 3 #12 (table from 38 to about 120 Noto files)        | Merged on local main d59bed8                      |
| An `image` slot taking `icon:` and `emoji:` (B.4)           | Phase 3 #12 (shared `glyphSlot`)                           | Merged on local main d59bed8                      |
| Cut-out object pictures from stock search (B.6)             | Phase 3 #11 (PNG with alpha per item)                      | Merged on local main 604c966                      |
| Named entrances the agent picks (B.6 type moves)            | Phase 3 #19 (`entrance` on pieces and visuals)             | Merged on local main d59bed8                      |
| Icon and word compositions (B.6 objects)                    | Phase 3 #21 (`scene` template, engine-placed 3×3 grid)     | Merged on local main 604c966                      |
| A web page shown as proof (B.3 UI showcase)                 | Phase 5 (`source-card`: screenshot plus highlighted quote) | Merged on local main 160b6dc                      |
| Several B-roll clips at once (B.6 objects, collage)         | Phase 7 #10 (`collage` layout)                             | Merged on local main 775a1bd (pictures and video) |
| Brand logos (`logo:` slot)                                  | Not planned; add to Phase 3's `glyphSlot` later            | Open                                              |
