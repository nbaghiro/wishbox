# Ghosties: competitor research

Checked 2026-12-15. This covers AI game makers and game creation tools that kids and beginners use, from the big platforms to new kid-focused startups. Each tool's notes record age range, how a kid starts, what the AI does, the runtime, playtesting, remixing, sharing, safety, pricing, strengths and weaknesses, with sources.

Anything marked "(unverified)" came from a secondary source or a page that didn't load. User counts, play counts and funding are the companies' own claims unless a note says otherwise. Several tools changed in the last month (Roblox Build reached the US on 8 Dec, Anything shut down on 11 Dec, Vibe Kids launched around 15 Dec), so this file will date quickly.

The synthesis comes first. The per-tool notes follow in two parts: part A covers established platforms and classic kid tools, part B covers AI-native makers, general assistants, app builders, new entrants and classroom tools.

## At a glance

| Tool | Stated ages | How a kid starts | AI role | Runtime | Automated playtest | Remix | Parent or teacher layer |
|---|---|---|---|---|---|---|---|
| Roblox Studio + Assistant | All (Kids 5 to 8, Select 9 to 15, 16+) | Blank or template | Plans, scripts, generates meshes | 3D, native | Planned per press | Assets only | Parental controls, no project view |
| Roblox Build | Creators 9+ (age-checked) | Prompt, mobile app | Lead agent plus specialists | 3D, Roblox client | Playtest agent planned | Not mentioned | Review before reaching under-16s |
| Fortnite Creative / UEFN | Cabined under 13; dev program 18+ | Island editor, templates | Verse helper, AI NPCs (not publishable), asset gen | 3D, Unreal | No | No | Parent switches incl. AI chat |
| Minecraft Education | About grades 2 to 12 | Lessons, Code Builder | Copilot and AI lessons | 3D, native | No | Worlds | Teacher tools |
| Scratch | 8 to 16 typical | Blank, remix | None yet (assistant announced, no date) | 2D, web | No | Core feature | Teacher accounts |
| Code.org / CodeAI | Tutor 13+ | Lessons, Sprite Lab | Socratic tutor, moderated | 2D, web | No | Limited | Teachers read AI chats |
| GDevelop | General; under 13 with consent or school | Template or blank | Agent edits objects and events | 2D HTML5 | No | Some | Education plan, anonymous accounts |
| Rosebud | 13+ (under 13 via schools) | Prompt, template, remix | Writes code, art, sound | JS, 2D/3D | No | Yes | None visible |
| Astrocade | 13+ | Prompt, remix | Agent team | 2D casual, web and apps | Not described | Yes | None |
| Websim | 13+ | Prompt, remix | Writes whole page | HTML/JS | No | Core, with merge back | None |
| Bitmagic | Not stated | Prompt or coding agent | Agent writes TS, generates assets | 3D, web | Yes: `verify` plays before publish | No | None |
| Gemini Canvas / ChatGPT / Claude | Varies; Claude 18+, ChatGPT 13+ | Prompt in chat | Writes a single-file game | HTML/JS | No | No | Family Link (Gemini) |
| Lovable via imagi | Grades 6 to 12 (school) | Prompt | Writes a web app | React web | No | No | Teacher-made anonymous accounts |
| Makie | 8 to 15 | Prompt, remix starter | Writes code the kid can watch | Web | Unverified review | Yes | Household pass |
| Vibe Kids | 5 to 12 | Prompt, 28 templates | Builds, names what it changed | Web 2D/3D | No | No | Parent page |
| Padlet Arcade | Schools | Topic, doc or description | Generates quiz games, Wildcard custom games | Web | No | No | Teacher-owned |

## What the research shows

### 1. Almost nothing serious is open to 7 to 12 year olds directly

Most AI-native makers are 13+ (Rosebud, Astrocade, Websim, Upit, ChatGPT, Replit) or 18+ (Claude, Lovable, Bolt, Ludo, Google Playground and Pillowfort). Rosebud markets to families but only allows under-13s through schools that collect consent. The kid-first tools that do exist (Makie, Vibe Kids, Pixel Arcade Studio) are weeks or months old, and none yet has published pricing, a COPPA position and real scale together.

The big exception is Roblox Build: age-checked kids 9+ in the US can now make 3D Roblox games from a prompt in the Roblox app, with free daily prompts. That makes it the default answer many 9 to 12 year olds will meet first, but published games start out visible to 16+ only, the output can't leave Roblox, and parents mostly see Roblox as a risk to manage.

### 2. Nobody tests the game for the kid

Across around 40 tools, only Bitmagic plays a game automatically before publishing (`bitmagic verify`, a headless browser run that must pass). Roblox says a bug-finding playtest agent is planned. Jabali claims "self-healing" builds (unverified). Everything else leaves a broken game to the kid: an error in a developer console (Gemini Canvas), a retry that costs credits (GDevelop, Rosebud), or nothing at all. Teachers using general assistants add a written spec step and peer testing to compensate.

This is the clearest gap. A kid who can't tell why a jump is impossible needs someone to find it, say it plainly and offer a fix.

### 3. Code generation is the default, and it's the source of most problems

Rosebud, Websim, Astrocade, Makie, Vibe Kids and the general assistants all generate code (usually a single HTML/JS file, sometimes Phaser or Three.js). This gives unlimited range, but every edit can break unrelated things, the AI can't reason about whether the level is finishable, review has to inspect arbitrary code, and remixing is copy and paste. GDevelop is the counterexample: its agent edits structured objects and events the user can read, which is much closer to what Ghosties needs.

### 4. Iteration is priced in credits that punish trying again

Rosebud's free tier is about five edits a week (2,000 credits an edit from 10,000). GDevelop's free plan is 40 credits a month at 4 to 20 per request, and its forum has complaints about credits lost to misread prompts. Vibe Kids charges $25 per child per month with an "energy" meter. Kids learn by changing small things many times, so a per-edit cost they can see works against the product. Ghosties can avoid most model calls on small edits (sliders and direct manipulation change the spec without a model), which makes a flat family price realistic.

### 5. Remix is valued where it exists, and done best by Scratch and Websim

Scratch built its community on remixing. Websim lets a remix's changes be merged back into the original ("Adopt Revision"). Rosebud and Astrocade support one-click remix. Kid-first AI tools mostly don't have it yet (Vibe Kids has none). Remix needs a structured format to be safe and legible: with code, a remix is a fork of a file nobody reads.

### 6. Safety models schools already accept exist, but aren't joined to creation

Code.org's AI Tutor is moderated on every message, teachers read the chats, data is deleted after 90 days and isn't used for training. imagi wraps Lovable in anonymous, teacher-created accounts and screens every prompt. Epic has a parental switch just for talking to AI characters. Scratch is sensitive about AI and training on kids' work after a January 2026 terms change caused backlash. None of the kid creation tools combines a parent view of projects, consent, shared-game review and a no-training commitment in one product.

### 7. 2026 closed a lot of creation platforms

Struckd (Unity) shut down on 1 Aug 2026, Rec Room on 1 Jun 2026, Anything's editor on 11 Dec 2026. Dreams has had no development since Sept 2023 and Core looks dormant. Moonlake pivoted to robotics simulation. One report claims Rec Room's AI creation feature cost more to run than its subscriptions earned (unverified). Running cost per game and per edit has to be a design constraint from day one, and families need export so a closure doesn't take their kids' games with it.

## Patterns worth borrowing

- **Play-verify before publish** (Bitmagic): a headless run that must pass.
- **Point at the paused game** (Google Pillowfort): pause, circle or pin a comment on the screen, then describe the change. Good for kids who can't name what's wrong.
- **Name the change in kid terms** (Vibe Kids): "I changed `skyColor`".
- **Merge a remix back** (Websim): lets a friend's fix flow to the original.
- **Private draft until republished** (Google Playground): edits to a shared game don't go live until the creator chooses.
- **Refund on failed generation** (Google Playground).
- **Parent switch for AI conversation** (Epic), and **teachers read AI chats** (Code.org).
- **Anonymous school accounts** (GDevelop Education, imagi).

## What kids actually make

From the templates these tools lead with, the genres in their galleries and classroom write-ups, kids aged 7 to 12 make the same handful of things again and again. This list is from what the tools feature, not a measured study.

| Genre | Why it works for kids | Core primitives |
|---|---|---|
| Platformer | The first game most kids want, and familiar from Mario and Roblox obbies | Gravity, jump, platforms, collectibles, hazards, door |
| Obby or runner | Short, hard, replayable; easy to tune | Auto-run, jump timing, gaps, checkpoints |
| Catch or dodge | Playable in seconds, one-thumb control | Spawner, falling items, lives, timer |
| Maze | Simple to design on a grid, easy to understand | Tilemap, keys and doors, enemies that wander |
| Quiz | Teachers assign it; kids put in their own questions and jokes | Questions, answers, score, timer |
| Virtual pet | Emotional, long-lived, about care rather than skill | Stats over time, actions, moods |
| Story adventure | Writers and younger kids; choices instead of reflexes | Scenes, dialogue, choices, endings, inventory |
| Puzzle | Sokoban-style pushing, matching, sliding | Grid movement, push rules, goal tiles |
| Tiny RPG | Older kids; characters, items, a small quest | Dialogue, inventory, health, simple combat, NPCs |
| Clicker and tycoon | Very popular on Roblox; numbers going up | Counters, upgrades, timers |

The pattern behind the list: kids start from a genre they already play, change the hero, the look and one rule, then show someone. They tend to make the game harder than they can finish and add more of everything. Both are things Lumen's difficulty checks are designed to catch.

## Positioning

**Ghosties is a game studio for kids aged 7 to 12 where the AI builds and checks the game, the kid makes the decisions, and a parent or teacher can see everything.**

What that means against the field:

1. **Under-13 first, with consent built in.** Most AI makers stop at 13. Ghosties starts at 7 with verifiable parental consent and school accounts, instead of treating kids as an edge case.
2. **Games that work, every time.** Every version is checked and played by Lumen before the kid sees it, with plain-language findings and one-tap fixes. Nobody else does this for kids.
3. **A game recipe, not generated code.** The AI writes and edits a declarative spec from a fixed set of mechanics. That makes edits small and reversible, review tractable, remixing safe and model cost low.
4. **Iteration without a meter.** Sliders, swaps and direct edits don't call a model. The family plan is flat.
5. **Made for showing grown-ups.** Version history, a parent view and approval before sharing, with no open chat, no ads and no creator economy.
6. **A cast kids care about.** The eight ghosts are the guides, the crew and the default heroes, so the product has a face and a voice that aren't a chat box.

What Ghosties is not: a 3D engine, a path to publishing on Steam, a coding course or a social network. Roblox Build will win kids who want 3D worlds inside Roblox. Ghosties is for the kid who wants to make their own small game, get it working and show their family or class, and for the adults who want to say yes to that.

---

# Part A: established platforms and classic kid tools


Research for Ghosties, checked 2026-12-15. Each section records what official pages, help centres, store listings and press said on that date. Anything I could not confirm on a live page is marked "(unverified)". Where a page would not load (several Scratch and Minecraft Education pages did not render or timed out), that is noted.

## A. Big platforms

### Roblox (Studio, Roblox Assistant, Cube, age checks)

- **Age range:** Open to all ages, with accounts split by age since June 2026. Roblox Kids covers ages 5 to 8, Roblox Select covers 9 to 15 and standard Roblox is 16+. Users move tiers at 9 and 16. Unverified users get limited game access and no communication. Exact ages and features vary by region.
- **How a kid starts:** Roblox Studio (native desktop app) from a blank baseplate or templates, or the Creator Store for assets. Roblox says age checks are not required to open Studio at any age. Age checks are required for Team Create (co-editing), which only pairs creators of similar ages.
- **What the AI does:** Roblox Assistant runs inside Studio. It writes and edits scripts across objects, explains code, creates, edits and deletes objects, inserts Creator Store assets and generates materials. `/generate_mesh` makes textured 3D meshes from text or an image (10,000 triangles by default). `/generate_procedural_model` makes parametric objects you can adjust afterwards (shelf count, height), capped at 50 per rolling 24 hours. Planning Mode turns a request into an editable plan that only runs when you click Build. It can look at the viewport in Edit and Play modes. Press (April 2026) also reports a self-testing loop that tests parts of a game, flags problems and suggests fixes, a built-in MCP client, and planned integrations with Claude, Cursor and Codex. Roblox's docs page names no model and gives no age rule or price for Assistant.
- **Cube (4D):** Roblox's Cube foundation model generates 3D objects that work as well as look right. In February 2026 Roblox announced 4D generation in beta: once a creator turns it on in an experience, players can type a prompt and get, for example, a car they can drive. The beta has two schemas (Car-5, a five-part car, and Body-1, any single-mesh object), with an "open vocabulary" system planned. Roblox reports over 160,000 objects generated in one game (Wish Master) during early access and a 64% average increase in play time for players who used it. The announcement says nothing about moderation of generated objects or age limits.
- **What the kid controls:** Everything in Studio. The AI acts on the place directly; the kid reviews plans, accepts changes and can edit any script or object by hand.
- **Engine/runtime:** 3D, Luau scripting, native Studio on Windows and Mac; games run in the Roblox client on phone, tablet, PC and console.
- **Playtesting and bugs:** Play and Test modes in Studio. Assistant can view the running scene and, per press, test and suggest fixes. Roblox's own doc says generated scripts "may need fixes".
- **Iteration and remixing:** Kids edit and republish their own places. Remixing others' games is not a core feature; reuse happens through Creator Store assets and open-sourced places.
- **Sharing and community:** Publishing is free, but since the Kids and Select launch a new game only reaches age-checked players 16+ at first (a "trial phase"). To reach Kids or Select players, the creator must pass an age check (facial estimation under 18, government ID at 18+), enable two-step verification, pay a one-time refundable per-game fee or hold Roblox Plus or Premium for two consecutive months, complete a content maturity questionnaire, and then reach 100 unique plays from engaged, age-checked players within 60 days and pass a safety review. An expedited review costs a refundable 50,000 Robux per game. In practice, a 9-year-old's game is not visible to other 9-year-olds by default.
- **Moderation and safety:** Facial age estimation (vendor Persona, images deleted after processing) or ID is required for chat worldwide since January 2026. Chat is grouped by similar ages, with Trusted Connections for people known in real life. Chat is off by default for Kids accounts. Parental Controls cover content ratings, chat, screen time, spending, game blocking and, from 2026, approval of specific games outside the child's tier. Roblox cites a mean absolute error of 1.4 years for under-18s in third-party testing. Common Sense privacy rating, iKeepSafe or SDPC status: not checked (unverified).
- **Pricing:** Free to play and create. Roblox Plus or Premium, or a refundable per-game fee, is needed to publish to under-16s. Fee amount not confirmed (unverified).
- **Strengths:** Very capable AI that already plans, builds and (per press) tests whole features. Prompt-to-playable objects inside a running game is close to the "describe it and play it" loop. Huge audience kids already know.
- **Weaknesses for Ghosties:** Studio is a professional 3D tool, not designed for a 7-year-old. Distribution to peers now sits behind age checks, fees and an engagement threshold, so young creators mostly can't share with friends their own age. Parents and teachers see Roblox as a safety risk to manage, not a learning tool to buy.
- **Sources (checked 2026-12-15):**
  - https://create.roblox.com/docs/assistant/guide
  - https://about.roblox.com/newsroom/2026/02/accelerating-creation-powered-roblox-cube-foundation-model
  - https://thenextweb.com/news/roblox-ai-assistant-agentic-tools-planning-procedural-models (press, April 2026)
  - https://about.roblox.com/newsroom/2026/04/introducing-roblox-kids-and-select-accounts
  - https://create.roblox.com/docs/production/publishing/kids-and-select
  - https://about.roblox.com/newsroom/2026/01/roblox-age-checks-required-to-chat
  - https://devforum.roblox.com/t/age-checks-to-access-chat-studio-team-create-and-links-on-roblox/4079702

### Fortnite Creative and UEFN

- **Age range:** Fortnite is rated T by the ESRB (unverified on the live ESRB page). Under-13s, or under the local age of digital consent, get a Cabined Account with voice chat, free text chat and real-money purchases off until a parent consents. The Fortnite Developer Program (needed to monetise) requires 18+, and UEFN collaboration features are blocked for minors under the UEFN terms. Whether a minor can publish a free island on their own: not confirmed on an official page (unverified). Forum reports say the Creator Portal blocks teams and payments for under-18s.
- **How a kid starts:** Fortnite Creative is an in-game island editor with prefabs and devices, usable on console and PC. UEFN is a separate Windows desktop editor based on Unreal Engine, with templates.
- **What the AI does:**
  - Conversations (formerly the Persona Device): AI NPCs that hold unscripted voice dialogue. Creators describe personality, knowledge and behaviour in plain prompts and pick a voice; NPCs can affect gameplay through Scene Graph and Verse. Launched as Experimental on 16 April 2026 (v40.20). Experimental projects cannot be published. Press named Gemini 3.1 Flash-Lite and ElevenLabs. v44.00 (5 December 2026) moves Conversations to a fine-tuned Gemma 4 model and retires Flash-Lite on 28 February 2027. Epic added Developer Rule 1.22 for conversations.
  - Epic Developer Assistant: AI helper for writing Verse code, in beta from 2025, built into UEFN from v38.00. Current status after beta not confirmed (unverified).
  - Unreal Assistant (v44.00): lets creators run external coding agents (Claude Code, Codex, Cursor, OpenCode) inside UEFN, using the creator's own account with that provider.
  - Unreal Canvas (v44.00): generates characters, props and environment assets from text or reference images (Nano Banana 2 for images, Tripo3D for meshes) with a monthly allowance, or bring-your-own API keys. Custom player outfits from Canvas can be published.
- **What the kid controls:** Full editor control; AI output lands as normal assets, code and devices.
- **Engine/runtime:** 3D Unreal Engine. UEFN is native Windows; islands run inside Fortnite on all its platforms.
- **Playtesting and bugs:** Live edit sessions that push changes into a running Fortnite client. No AI-driven bug detection found.
- **Iteration and remixing:** Creators update their own islands. Epic offers templates and some feature examples; general remixing of others' islands is not a feature I found.
- **Sharing and community:** Published islands appear in Fortnite Discover, after Epic's review against the Island Creator Rules. Creative and UEFN friends can join sessions.
- **Moderation and safety:** Parental controls include "Allow Creative Mode and Unreal Editor for Fortnite" (off means the child can't design or join friends' design sessions), separate Create Time limits, and "Allow Voice and Written Communication with AI Features", which governs talking to AI NPCs. Under-13s always have the mature language filter on. Epic says Conversations has guardrails to keep NPC replies within creator rules. Common Sense, iKeepSafe and similar ratings: not checked (unverified).
- **Pricing:** Fortnite, Creative and UEFN are free. Unreal Canvas includes a monthly generation allowance (size not confirmed, unverified).
- **Strengths:** Epic is shipping AI for NPC dialogue, code and asset generation quickly, and has built a parental switch specifically for talking to AI characters. Strong model of opt-in, parent-controlled AI interaction.
- **Weaknesses for Ghosties:** UEFN is a professional desktop tool. Monetisation and collaboration are 18+, and publishing by minors is unclear. The AI NPC feature cannot be published yet. Nothing here is aimed at 7 to 12 year olds making small games.
- **Sources (checked 2026-12-15):**
  - https://forums.unrealengine.com/t/bring-npcs-to-life-with-ai-powered-conversations/2715854 (the fortnite.com post returned 403)
  - https://dev.epicgames.com/documentation/fortnite/44-00-fortnite-ecosystem-updates-and-release-notes
  - https://www.fortnite.com/news/state-of-unreal-2025-highlights-for-fortnite-creators
  - https://safety.epicgames.com/parental-controls
  - https://dev.epicgames.com/documentation/en-us/fortnite/cabined-account
  - https://legal.epicgames.com/fortnite/eula/uefn
  - https://dev.epicgames.com/documentation/uefn/fortnite-developer-program-faqs-in-fortnite

### Minecraft Education (Code Builder, AI lessons, Copilot)

- **Age range:** Schools, roughly grades 2 to 12. Microsoft's Hour of Code lessons say ages 7 and up.
- **How a kid starts:** Lessons and worlds from the in-game library, or a blank world. Code Builder opens MakeCode next to the world.
- **What the AI does:** No AI assistant inside Code Builder was found. Since the February 2026 update (1.21.132), MakeCode (blocks, JavaScript, Python) is the only coding editor; Python Notebooks were removed. AI shows up in three places: lessons about AI (Hour of Code: Generation AI, Hour of AI "The First Night", AI Foundations), Microsoft's guidance for students to paste code into Copilot Chat for explanations, and a teacher tool. Copilot Teach (April 2026) generates Minecraft Education lesson plans for staff with a Microsoft 365 for Education licence and Copilot Chat enabled, with no paid Copilot licence needed.
- **What the kid controls:** Everything in the world and the code; no generative help in the editor.
- **Engine/runtime:** 3D Minecraft (Bedrock-based) on Windows, Mac, Chromebook, iPad and Android (platform list unverified on a live page this session).
- **Playtesting and bugs:** Code runs in the live world through the Agent and events. Debugging is by hand.
- **Iteration and remixing:** Worlds can be exported and shared as files, and teachers can host multiplayer sessions. The 2026 updates added Dedicated Servers.
- **Sharing and community:** Classroom and school-level; no public game gallery.
- **Moderation and safety:** School-managed Microsoft 365 accounts. The Hour of Code demo blocks student chat. Dedicated Server chat logging was added in April 2026. Privacy certifications: not checked (unverified).
- **Pricing:** About $5.04 per user per year for eligible schools. The commercial licence (families, camps, non-eligible buyers) rose to $36 per user per year from 4 September 2025, at renewal. Licences are per learner. Prices come from Microsoft support pages via search snippets; the licensing page timed out (partly unverified).
- **Strengths:** Already in schools, trusted by teachers, and kids love Minecraft. Free AI-literacy lessons give teachers a ready story for "AI in class".
- **Weaknesses for Ghosties:** No AI help for building or coding inside the game. Kids build mods and worlds, not standalone games they can share widely. The coding surface was recently narrowed to MakeCode only.
- **Sources (checked 2026-12-15):**
  - https://education.minecraft.net/blog/copper-collaborate-and-compete
  - https://edusupport.minecraft.net/hc/en-us/articles/360047556451-Minecraft-Education-Change-Log
  - https://support.microsoft.com/en-us/microsoft-365-copilot/minecraft-education-lesson-plans-in-teach
  - https://learn.microsoft.com/en-us/training/modules/equip-support-learners-ai-tools-microsoft/coding-ai
  - https://edusupport.minecraft.net/hc/en-us/articles/360047119092-FAQ-Availability-Pricing-and-Licensing
  - https://edusupport.minecraft.net/hc/en-us/articles/38684236168980-FAQ-Commercial-License-Changes
  - https://edusupport.minecraft.net/hc/en-us/articles/10666569394324-FAQ-Hour-of-Code-and-the-Hour-of-AI

## A. Classic kid creation tools

### Scratch (and Scratch-based AI extensions)

- **Age range:** Designed for ages 8 to 16 (Scratch's long-standing statement; the live FAQ did not render, so unverified this session). ScratchJr covers 5 to 7.
- **How a kid starts:** Blank project, tutorials, or remixing any shared project with one click.
- **What the AI does (Scratch itself):** Nothing shipped as of this check. The Scratch Team announced a Creative Learning Assistant on 22 July 2025: opt-in, "offers help only when asked", shaped by each child (debugging helper, storytelling partner, finding peers and projects), and designed to point kids to community projects and code to remix rather than write the project for them. No release date. Scratch's "Scratch & AI" page sets out principles (Creativity, Agency, Equity, Community; Safe, Ethical, Transparent, Human-Centered) and says Scratch is "not currently training any AI models on Scratchers' data". On 22 January 2026 Scratch moved to new Terms of Service; forum users objected to clauses about AI inputs and training, and the Scratch Team answered on that page. A "Scratch 4.0" with AI is widely discussed on the forums but has no official date (unverified). Parts of the community are openly opposed to AI in Scratch (#NoAIOnScratch threads).
- **Scratch-based AI extensions:**
  - Machine Learning for Kids (Dale Lane): train classifiers and use them in Scratch, App Inventor or Python. Added language-model projects in March 2025 that run small open models (Llama, Phi, Gemma, SmolLM2, Qwen2.5) locally in the browser, with no cloud service. Free per older material (current terms unverified).
  - MIT RAISE Playground: a fork of Scratch Blocks with speech-to-text, text-to-speech, Teachable Machine and a text classifier, tied to MIT AI curricula. Commercial use requires contacting MIT. No recent release notes found.
  - Cognimates: open-source AI literacy platform built on Scratch; a 2025 paper describes a "Scratch Copilot" research assistant. Current maintenance status unknown (unverified).
  - PictoBlox (STEMpedia): Scratch-style blocks plus Python, with face, pose and hand detection, an ML environment (image, object, pose, audio, text and number classifiers), a ChatGPT chatbot extension, speech and text-to-speech. Free for individuals; bulk pricing on request. Web, Windows, Mac, Linux, Chromebook, iOS and Android.
  - Stretch3: a Japanese Scratch mod with extra extensions; I found no confirmation of AI extensions (unverified). PenguinMod's ChatGPT blocks were reported broken on its forum (unverified). CreatiCode markets itself as "Scratch + AI + 3D"; details did not load (unverified).
- **What the kid controls:** Every block. Today there is no AI writing code in official Scratch.
- **Engine/runtime:** 2D, browser (HTML5) and offline desktop app.
- **Playtesting and bugs:** Instant play with the green flag; debugging by reading blocks. Broken projects stay up as they are; viewers comment or remix to fix.
- **Iteration and remixing:** Remixing is central. Shared projects are under CC BY-SA 2.0 and the remix tree credits the original.
- **Sharing and community:** Public project pages, studios, comments, loves and favourites, curated front page. Scale: about 135 million registered users and 164 million shared projects as of late 2024 (third-party figures citing Scratch's stats page; unverified).
- **Moderation and safety:** Moderated by paid adult Scratch Team staff, automated filters and community reports (Berkman Klein Center description). Community Guidelines and report buttons on every project and comment. Teacher accounts for classes. Common Sense or iKeepSafe ratings: not checked (unverified).
- **Pricing:** Free (non-profit Scratch Foundation).
- **Strengths:** The default for kids' creative coding, with a huge remix culture, teacher trust and a clear stance that AI should support kids' agency. Its planned assistant is close to a "help when asked" model.
- **Weaknesses for Ghosties:** No AI today and a vocal community resistant to it. Making a game that feels good takes many sessions of block work, which loses younger kids. The ToS change showed how sensitive parents and kids are about AI training on children's work.
- **Sources (checked 2026-12-15):**
  - https://www.scratchfoundation.org/blog/coming-soon-your-creative-learning-assistant
  - https://scratchfoundation.org/ai
  - https://medium.com/scratchteam-blog/introducing-creative-ai-at-scratch-bcdbd6c3efc9 (returned 403; cited from search summary)
  - https://medium.com/berkman-klein-center/moderation-and-sense-of-community-in-a-youth-oriented-online-platform-scratchs-governance-eeac6941e9c9
  - https://scratch.mit.edu/discuss/post/8980614/ (forum, ToS discussion)
  - https://dalelane.co.uk/blog/?p=5538
  - https://raise.mit.edu/projects/raise-playground/
  - https://faculty.washington.edu/ajko/papers/Druga2025ScratchCopilot.pdf
  - https://thestempedia.com/product/pictoblox/
  - https://jetlearn.com/blog/scratch-statistics (third-party stats)

### Code.org (now CodeAI): Sprite Lab, Game Lab, AI Tutor, AI Teaching Assistant

- **Age range:** K to 12. AI Tutor is for students 13+ (grades 6 to 12 on the pilot page; the AI landing page says 11 to 18). Sprite Lab is for younger grades.
- **How a kid starts:** Guided lessons and puzzles inside a course, then free play in Sprite Lab (blocks), Game Lab (JavaScript, blocks or text), App Lab or Web Lab.
- **What the AI does:** Code.org has rebranded to CodeAI (2026; exact date not stated). AI Tutor is embedded in programming levels of CS Discoveries (Game Lab), CS Principles (App Lab), AI Foundations and Web Lab. It uses Socratic questioning, "does not give away answers", and is mostly opt-in by the teacher (CSD programming levels move to default-on in June). It runs on Gemini 2.5 Flash with a GPT-4o mini moderation layer that checks every student message and reply. Teachers can read student chats; data is deleted after 90 days and not used for training. AI Teaching Assistant (teachers) uses Claude Sonnet and GPT-4o mini and started with AI-assisted rubrics. No AI found in Sprite Lab. Younger-grade AI activities (Dance Party: AI Edition, Mix & Move with AI) use pre-written, reviewed responses rather than live generation; AI for Oceans teaches classification.
- **What the kid controls:** All code. The tutor explains and asks questions; it does not build.
- **Engine/runtime:** 2D, browser.
- **Playtesting and bugs:** Run button and debug console; the AI Tutor helps students debug by asking questions.
- **Iteration and remixing:** Projects can be remixed from share links.
- **Sharing and community:** Share links and a public project gallery (gallery contents not checked, unverified). Students under 13 in a teacher's section cannot share Lab projects unless the teacher turns sharing on, and under-13s may only use App Lab, Game Lab and Web Lab in class with teacher approval.
- **Moderation and safety:** Common Sense Privacy rating "Pass" (date not shown). Older privacy policies link to the Student Privacy Pledge (current signatory status unverified). Teachers have an AI settings page to turn AI tools on or off for students.
- **Pricing:** Free for students and teachers; district services by contact.
- **Strengths:** Trusted, free, in a large share of US classrooms. A clear, published AI safety model (Socratic, moderated, teacher-visible, 90-day retention) that buyers already accept.
- **Weaknesses for Ghosties:** AI help is for 13+ and for learning to code, not for making a game. Under-13 sharing is off by default. Game-making is tied to course units, not open-ended play.
- **Sources (checked 2026-12-15):**
  - https://code.org/ai
  - https://code.org/codeai
  - https://code.org/tools/ai-tutor
  - https://code.org/ai/teaching-assistant
  - https://support.code.org/hc/en-us/articles/42550900593677-AI-Settings-Managing-Student-Access-to-AI-Tools
  - https://privacy.commonsense.org/evaluation/code.org
  - https://code.org/tos

### Tynker

- **Age range:** K to 12 per Tynker; Tynker Junior (picture blocks) for the youngest; JavaScript AI course for 13+.
- **How a kid starts:** Guided courses and lessons, game-design templates, Minecraft mod creator.
- **What the AI does:** Tynker Copilot was announced in October 2023 for roughly ages 6 to 12: a kid types a request and gets block code with step-by-step instructions (fine-tuned Llama 2 at launch). I found no current page confirming Copilot is still offered (unverified). Tynker sells AI courses (machine learning, computer vision, LLM concepts) and ran a free "Hour of AI" in October 2025. The pricing page does not mention AI.
- **What the kid controls:** Block or text code; Copilot output is editable blocks.
- **Engine/runtime:** 2D, browser and iOS/Android apps.
- **Playtesting and bugs:** Run in the editor; course levels check solutions.
- **Iteration and remixing:** Community projects can be remixed (current status unverified).
- **Sharing and community:** Community gallery (moderation details unverified).
- **Moderation and safety:** Not checked this session (unverified).
- **Pricing:** Free account (first three lessons). Paid, for up to three children: quarterly $54, yearly $180 and lifetime $468 as shown on the pricing page on 15 December (displayed as a 40% sale; the page mixed USD and CAD). Schools by quote; free classroom tier.
- **Strengths:** Long-standing parent brand, structured courses, an early text-to-blocks AI for kids.
- **Weaknesses for Ghosties:** Course-first, not play-first. AI features look dated or quiet since 2023.
- **Sources (checked 2026-12-15):**
  - https://tynker.com/pricing
  - https://www.tynker.com/about/press/2023/10-introducing-tynker-copilot-the-first-ever-llm-powered-coding-companion-for-young-coders
  - https://www.tynker.com/blog/tynkers-ai-courses-for-kids/
  - https://www.tynker.com/blog/tynkers-hour-of-ai-empower-your-students-with-hands-on-ai-learning/

### Bloxels

- **Age range:** Not stated on the site (commonly marketed for roughly 8+, unverified).
- **How a kid starts:** Draw levels and characters on a 13 by 13 grid (originally a physical board photographed by the app), then pick block colours that map to terrain, hazards, enemies and coins. Asset packs and templates.
- **What the AI does:** None mentioned.
- **What the kid controls:** Pixel art, level layout, simple game rules.
- **Engine/runtime:** 2D platformers. Web (play.bloxels.com), iOS, Android, Kindle and Chromebook.
- **Playtesting and bugs:** Instant play of the level; the block grammar makes broken games unlikely.
- **Iteration and remixing:** Edit and republish; remixing others' games not confirmed (unverified).
- **Sharing and community:** Publish to the Bloxels Arcade and play other members' games.
- **Moderation and safety:** EDU Hub for schools; moderation details not checked (unverified).
- **Pricing:** Bloxels Account $3.99 per month or $19.99 per year. Owner appears to be Pixel Press Technology (from store links).
- **Strengths:** The "draw it, then play it" loop works for young kids and keeps games playable.
- **Weaknesses for Ghosties:** One genre, small and quiet community, no AI.
- **Sources (checked 2026-12-15):**
  - https://www.bloxels.com/
  - https://appgoblin.info/apps/com.projectpixelpress.BloxelsEDU (third-party app tracker)

### Kodu Game Lab

- **Age range:** Marketed as "3D game programming for kids" (no stated range).
- **How a kid starts:** Sculpt terrain and place characters in a 3D world, then program them with when/do tiles.
- **What the AI does:** None.
- **Engine/runtime:** 3D, Windows only (originally Xbox 360).
- **Playtesting and bugs:** Instant play; the tile language limits errors.
- **Sharing and community:** "Featured Worlds" downloads on the site. Online sharing beyond that not confirmed (unverified).
- **Moderation and safety:** Not applicable in practice; offline desktop tool.
- **Pricing:** Free download (site and Microsoft Store).
- **Status:** Still downloadable. A third-party directory lists version 1.6.18.0 in October 2025 (unverified). The site does not name a current maintainer; support email uses an InfiniteInstant.com address. Microsoft no longer offers the XNA 4.0 redistributable, which the MSI installer needs.
- **Strengths:** Very approachable rule language for younger kids.
- **Weaknesses for Ghosties:** Windows-only, ageing, no sharing community and no AI.
- **Sources (checked 2026-12-15):**
  - https://kodugamelab.com/
  - https://kodugamelab.com/downloads
  - https://microsoft.com/en-us/p/kodu-game-lab/9nv0b9m1vkwr

### GDevelop

- **Age range:** General-audience engine. Its privacy policy says children under 13 may use it only with parental permission and supervision, or with a teacher managing the account, and recommends the Education plan (anonymous student accounts).
- **How a kid starts:** Templates and starter games, or blank, plus an Asset Store.
- **What the AI does:** "Ask AI" panel with two modes. "Ask" answers questions and plans. "Build for me" is an agent that edits the project directly: adds or changes objects, writes events, adjusts behaviours and positions, after reading the project's scenes, objects and variables. It summarises its plan, shows progress and can be paused. GDevelop advises saving a copy before large requests and testing what the agent made. Requests cost credits by complexity (4 to 20 credits per the wiki; about 10 for a simple change in a docs draft).
- **What the kid controls:** All objects and the event sheet; AI changes are normal events they can read and edit.
- **Engine/runtime:** 2D focus (with some 3D), HTML5 runtime. Editor on web, desktop and mobile.
- **Playtesting and bugs:** Preview in one click; debugger and profiler. No automatic AI fix loop found; forum users complain that misread prompts burn credits on retries.
- **Iteration and remixing:** Version history on paid plans. Games on gd.games can be opened and remixed when the creator allows it (remix details unverified).
- **Sharing and community:** One-click publish to gd.games (web) with player feedback and leaderboards; export to Android, iOS and desktop.
- **Moderation and safety:** Education plan: anonymous student accounts, "no personal data is collected", teachers can view and assess projects, NDPA or custom privacy agreements offered. Moderation of gd.games not checked (unverified).
- **Pricing:** Free: 40 AI credits per month, 3 cloud projects. Silver: 200 credits per week. Gold: 1,000 per week. Pro: 3,000 per week. Prices did not render on the pricing page; a third-party comparison lists $7.99, $13.99 and $39.99 per month (unverified). Education: "a very low price per student", by email.
- **Strengths:** The closest established tool to "AI builds the feature, kid sees and edits the logic". 2D, web-first, publish in one click, anonymous school accounts.
- **Weaknesses for Ghosties:** Built for teens and adults; the event sheet and UI are dense for a 7-year-old. Credit metering creates anxiety and cost for kids. No child-specific safety layer on the AI itself.
- **Sources (checked 2026-12-15):**
  - https://gdevelop.io/blog/make-games-with-ai-agent-gdevelop-automated-prompt (9 October 2025)
  - https://wiki.gdevelop.io/gdevelop5/interface/ai/agent/ (redirected; cited from search summary)
  - https://gdevelop.io/pricing
  - https://gdevelop.io/education
  - https://forum.gdevelop-app.com/privacy
  - https://forum.gdevelop.io/t/anyone-else-feeling-ripped-off-by-gdevelops-ai-or-using-it-at-all/76247
  - https://manus.im/compare/manus-vs-gdevelop (third-party prices)

### Construct 3

- **Age range:** General audience. Education plans include a "Simplified UI" mode for younger or less experienced students.
- **How a kid starts:** Templates, examples, or blank; event sheets.
- **What the AI does:** No AI features on the product or pricing pages. A Scirra forum post says the company avoids adding unnecessary AI (unverified as official policy).
- **Engine/runtime:** 2D (with some 3D), browser-based editor, HTML5 export.
- **Playtesting and bugs:** Instant preview; debugger and profiler on paid plans.
- **Sharing and community:** Free publishing to Construct Arcade and HTML5.
- **Moderation and safety:** Education access codes let students use every feature "without providing us with any personal information", at school and at home, without accounts. Construct publishes a UK Children's Code page.
- **Pricing:** Free edition: 50 events, 2 layers, 2 effects, no mobile or desktop export. Personal, Startup and Business plans (prices did not render). Education: minimum 3 seats, per-seat prices from $3.99 to $46.99 depending on tier and seat count.
- **Strengths:** Strong privacy story for schools (no student accounts), stable 2D engine.
- **Weaknesses for Ghosties:** No AI, built for older students and hobbyists.
- **Sources (checked 2026-12-15):**
  - https://www.construct.net/en/make-games/buy-construct
  - https://www.construct.net/en/make-games/faq/education
  - https://www.construct.net:443/en/childrens-code

### Buildbox (Buildbox 4 / Buildbox AI)

- **Age range:** General audience (no kid positioning found).
- **How a kid starts:** Templates or prompts.
- **What the AI does:** Buildbox 4 (announced April 2024) adds assets and effects from typed commands, generates scenes from descriptions, helps edit levels and writes or modifies node-based game logic. Steam listing says it connects to OpenAI. Buildbox AI 1.1 (May 2024) and 1.2 (June 2024) were the last version posts found. Sister product StoryGames.AI makes visual-novel games (date unverified).
- **Engine/runtime:** 3D and 2D, native Windows (Mac promised).
- **Sharing:** Exports to mobile app stores (current export targets unverified).
- **Moderation and safety:** None aimed at children found.
- **Pricing:** Not shown on an official page. Third-party figures conflict ($5 to $15 per month, or $13.99 per month and $132.99 to $349.99 editions) (unverified).
- **Status:** buildbox.com now redirects to signup.buildbox.com, which shows only "Welcome to Buildbox". The Steam page lists Buildbox 4 as "Coming soon" with no reviews. No 2025 or 2026 news found. Treat as low activity (unverified).
- **Strengths:** Early prompt-to-3D-game tool.
- **Weaknesses for Ghosties:** Not for kids, Windows-only, unclear whether it is maintained.
- **Sources (checked 2026-12-15):**
  - https://www.buildbox.com/buildbox-4-is-now-available-make-games-with-ai
  - https://buildbox.com/introducing-the-new-buildbox-ai-version-1-2-smarter-faster-better
  - https://store.steampowered.com/app/2974300
  - https://signup.buildbox.com/

### Core (Manticore Games)

- **Age range:** Not stated on the live site (unverified).
- **How a kid starts:** Templates and a large community content library in a native Unreal-based editor.
- **What the AI does:** None found.
- **Engine/runtime:** 3D, Unreal Engine, Windows, distributed via Epic Games Store.
- **Sharing:** Publish to the Core arcade of community games.
- **Pricing:** Free.
- **Status:** coregames.com still says "Download For Free", but the latest listed version is dated 24 October 2024. Web3 integration was switched off in January 2024. Manticore launched Out of Time, a standalone game built on Core, on 25 September 2025, and later shut it down about six months after release. I found no official Core shutdown notice. Treat Core as dormant (unverified).
- **Strengths:** Showed how far templates and shared assets can take non-experts.
- **Weaknesses for Ghosties:** Inactive, PC-only, not for kids.
- **Sources (checked 2026-12-15):**
  - https://www.coregames.com/
  - https://en.wikipedia.org/wiki/Core_(video_game)
  - https://rogueliker.com/out-of-time-offline/

## A. Mobile and console creation apps

### Struckd (shut down 1 August 2026)

- **Status:** Shut down on 1 August 2026. Logins and services ended; legacy Struckd accounts and their data were deleted. Creators could export games into the Unity Editor before the deadline. No reason given. Unity Technologies acquired Struckd in August 2021 and added web play through CrazyGames in 2024.
- **Age range:** App Store rating 12+.
- **What it was:** Mobile 3D game creator. Kids placed assets from a library to make racing, RPG and multiplayer games, then shared them. Over one million games created and about six million players by April 2021. No AI features found.
- **Pricing:** Subscriptions through the app stores, now disabled.
- **Relevance for Ghosties:** Proof that a kid-friendly mobile UGC game maker can reach millions of players and still be closed by its owner. The export path was to a professional engine, which young creators cannot use.
- **Sources (checked 2026-12-15):**
  - https://struckdunity.zendesk.com/hc/en-us/articles/48481704549908-Struckd-Shutdown-FAQ
  - https://en.wikipedia.org/wiki/Struckd
  - https://store.steampowered.com/app/759530

### Hopscotch

- **Age range:** App Store 4+, "Made for Ages 9 to 11".
- **How a kid starts:** Play-along video tutorials (games inspired by Crossy Road and Pokémon GO), blank projects, or remixing community games.
- **What the AI does:** None found on the App Store listing or site.
- **What the kid controls:** Block code, art, custom drawings (Pro).
- **Engine/runtime:** 2D, iPad and iPhone; a Mac App Store link exists; web creation not confirmed (unverified).
- **Playtesting and bugs:** Instant play in the app.
- **Iteration and remixing:** Remix any community project.
- **Sharing and community:** Publish to a "fully moderated community". Projects with custom art pass a filter when published. Free accounts can publish 10 projects. Pro adds "seeds", an in-app currency with a Request Seed block for selling items in kids' games.
- **Moderation and safety:** Says it does not require or collect personal information from children and is COPPA certified by iKeepSafe. Apple's privacy labels list email address, user and device IDs, photos or videos and gameplay content as linked to the user (developer-provided).
- **Pricing:** Free with Hopscotch Pro at $9.99 per month or $79.99 per year in the US, 7-day trial (other regional prices shown). Lifetime family pass also offered.
- **Status:** Latest App Store version seen was 3.73.0 from 22 July 2024.
- **Strengths:** Right age band, moderated remix community, iKeepSafe COPPA certification, tablet-first.
- **Weaknesses for Ghosties:** No AI, update cadence has slowed, iOS-centred.
- **Sources (checked 2026-12-15):**
  - https://apps.apple.com/us/app/id617098629
  - https://www.gethopscotch.com/

### Pocket Code (Catrobat)

- **Age range:** App Store 4+.
- **How a kid starts:** Templates, tutorials, or remixing shared projects.
- **What the AI does:** Nothing shipped that I could confirm. A March 2026 Google Summer of Code application describes work on an "AI Mentor for PocketCode Students" (Gemini chat in the app) using a catrobat-ai-tutor SDK. A TU Graz thesis explores AI-friendly syntax and converting projects to Godot with LLMs. Both are research, not product (unverified as shipped).
- **Engine/runtime:** 2D, native Android and iOS.
- **Sharing and community:** Share and remix through Catrobat's community site; public programs are downloadable under free open-source licences (AGPL and CC BY-SA).
- **Moderation and safety:** Not found (unverified). catrob.at failed to load with a TLS error during this check.
- **Pricing:** Free, open source, non-profit (TU Graz).
- **Strengths:** Phone-first creation, free, open source.
- **Weaknesses for Ghosties:** Small community, research pace, no AI in the product.
- **Sources (checked 2026-12-15):**
  - https://apps.apple.com/us/app/pocket-code/id1117935892
  - https://en.wikipedia.org/wiki/Catrobat
  - https://groups.google.com/g/catrobat/c/3Q9-rG2lKpQ
  - https://repository.tugraz.at/publications/marc21/0mywc-fnz14/files/85518.pdf

### Nintendo Game Builder Garage

- **Age range:** ESRB E (Mild Fantasy Violence; Users Interact). The "E" letter rating was not shown in the fetched text (unverified).
- **How a kid starts:** Seven guided lessons that build seven complete games, then Free Programming mode.
- **What the AI does:** None.
- **What the kid controls:** Visual node programming with "Nodon" characters (input, movement, sound, logic), explained in the Nodopedia.
- **Engine/runtime:** 2D and 3D, native Nintendo Switch; free Switch 2 update (2025) added higher resolution and Joy-Con 2 mouse controls.
- **Playtesting and bugs:** Instant switch between program and play; checkpoints between lessons test understanding.
- **Iteration and remixing:** Download a friend's game by code, then open and edit it.
- **Sharing and community:** Upload games and exchange codes. Whether Nintendo Switch Online is required was not stated on the page (unverified). No in-app browse feed.
- **Moderation and safety:** Nintendo parental controls apply (not checked in detail).
- **Pricing:** $29.99 one-time (released 11 June 2021).
- **Strengths:** Best-in-class teaching of game logic through finished, fun games; the lesson structure is a strong model for onboarding.
- **Weaknesses for Ghosties:** Switch-only, code-based sharing only, no AI, no sequel announced.
- **Sources (checked 2026-12-15):**
  - https://www.nintendo.com/us/store/products/game-builder-garage-switch/
  - https://www.nintendolife.com/news/2025/07/video-game-builder-garage-still-rules-on-switch-2

### Dreams (Media Molecule, PS4)

- **Status:** Live support and active development ended on 1 September 2023. Servers moved on 22 May 2023 and stayed online for playing, creating and sharing, with new limits (5 GB online storage, 256 creations, 512 versions per creation). The game stayed on sale. A PlayStation Store review dated March 2026 suggests it is still listed. No official 2025 or 2026 server notice found (unverified).
- **Age range:** PEGI 12 / ESRB T (unverified this session).
- **What it was:** A deep 3D creation suite on PS4 (playable on PS5) for sculpting, painting, music, animation and logic, with a remix-friendly community. No AI.
- **Relevance for Ghosties:** The richest console creation tool and remix culture, and a reminder that a creation platform can stop being developed while its library lingers.
- **Sources (checked 2026-12-15):**
  - https://docs.indreams.me/en/whats-happening/news/dreams-support-update
  - https://www.gamedeveloper.com/business/media-molecule-ending-live-support-for-dreams-in-september-2023
  - https://store.playstation.com/concept/206887

### Rec Room (Dreams-like UGC platform, shut down 1 June 2026)

- **Status:** Announced on 30 March 2026 that it would close on 1 June 2026, citing costs that "always ended up overwhelming the revenue". Reported over 150 million players and creators since 2016. Staff cuts in March and August 2025. A report of Snap acquiring assets was not verified.
- **AI:** Rec Room ran Maker AI, an experimental feature to help the 90% of players who don't create build rooms. A third-party summary claims Maker AI inference costs exceeded RR+ revenue (unverified).
- **Relevance for Ghosties:** Recent evidence that generative creation tools for a mass, young audience carry real inference cost, and that UGC platforms with large audiences can still fail to cover it.
- **Sources (checked 2026-12-15):**
  - https://uploadvr.com/rec-room-to-shut-down-in-june
  - https://www.pocketgamer.biz/rec-room-to-shut-down-after-failing-to-achieve-profitability-from-150m-players
  - https://blog.recroom.com/posts/tag/AI
  - https://sacra.com/chat/h/96ddba04-cdb8-4b4b-8574-2ba65767d5b4/ (third-party, AI-generated summary)

## A. Quiz and classroom game makers

### Kahoot!

- **Age range:** K to 12 and adults. US students under 13 and non-US students under 16 get a young-student account.
- **How a kid starts:** Teachers create most kahoots, from blank, templates, or AI generation. Students can create too.
- **What the AI does:** The AI generator builds kahoots from a topic, URL, Wikipedia page, PDF, slides or handwritten notes, in quiz, true/false, micro-lesson, vocabulary, presentation, practice test and step-by-step solver formats depending on plan. Free plan imports only 1 page; Bronze allows topics, URLs and files up to 3 pages; Silver up to 150 pages; Gold unlimited.
- **What the kid controls:** Questions and answers in a fixed quiz format. Young students cannot use free-form question types.
- **Engine/runtime:** Web and mobile apps; fixed game formats, no game logic.
- **Playtesting and bugs:** Not applicable; formats are fixed.
- **Iteration and remixing:** Duplicate and edit public kahoots.
- **Sharing and community:** Public library. Young students can present their own kahoots live to the class but cannot share them or make them public, and cannot create or join groups.
- **Moderation and safety:** Common Sense Privacy Verified Seal. Kahoot says it holds Common Sense Privacy and 1EdTech data privacy certifications and complies with COPPA, FERPA and GDPR.
- **Pricing (teachers, billed yearly):** Go free; Bronze $36 per year; Silver $108; Gold $144 (holiday offer); Kahoot! One $228 (holiday offer, includes 50 student passes for 3 months). Schools and districts by quote.
- **Strengths:** Teachers already pay for AI quiz generation; strong privacy credentials; the "make a quiz from my notes" flow is trusted.
- **Weaknesses for Ghosties:** Fixed quiz formats, so kids make content, not games. Young students' creations stay inside the classroom.
- **Sources (checked 2026-12-15):**
  - https://kahoot.com/schools/pricing/
  - https://support.kahoot.com/hc/articles/115001642328
  - https://privacy.commonsense.org/evaluation/Kahoot
  - https://trust.kahoot.com/teachers/

### Blooket

- **Age range:** K to 12 classrooms (no stated range found).
- **How a kid starts:** Teachers (or students with accounts) make question sets, then pick one of many game modes that wrap the same set.
- **What the AI does:** No built-in generator found. Khan Academy's Khanmigo Blooket Generator (free Khanmigo teacher account) creates question sets that are exported into Blooket. Merging a generated set into an existing one needs Blooket Plus.
- **What the kid controls:** Questions only; game modes are fixed.
- **Engine/runtime:** Web.
- **Sharing and community:** Public question-set library; live hosting and homework assignments.
- **Moderation and safety:** Not checked this session (unverified).
- **Pricing:** Blooket Plus price is shown inside the account. Third-party sources conflict: $2.99 per month billed yearly ($35.88) versus about $4.99 per month yearly and $9.99 monthly Plus Flex as of October 2026 (unverified).
- **Strengths:** Many game modes for one piece of content; kids love the modes.
- **Weaknesses for Ghosties:** Content in fixed templates, no game design, AI only through a partner.
- **Sources (checked 2026-12-15):**
  - https://help.blooket.com/hc/en-us/articles/28660875749527-AI-Generated-Question-Sets-with-Khanmigo
  - https://ahaslides.com/blog/blooket-review/ (third-party pricing)
  - https://www.blockchain-council.org/blogs/blooket/ (third-party pricing)

---

# Part B: AI-native makers, assistants, app builders and new entrants


Checked 2026-12-15. Anything marked "(unverified)" comes from a secondary source or a page that didn't load, and was not confirmed on a live official page. Company figures (users, plays, funding) are the company's own claims unless a source says otherwise.

## B. AI-native game makers

### Rosebud AI (Rosie)

- **Age range:** Terms (revised 2 Aug 2025) say the service is "not intended for users under the age of 13". Under-13s may only use it through a school or educator, and "Educational Institutions must obtain verifiable parental consent". Marketing still targets kids, homeschoolers and families, with an adult doing account setup.
- **How a kid starts:** A text prompt, a template (`/templates`), or remixing a game from the Rosebud Play gallery. Rosie first asks a few setup questions (2D or 3D, mobile or desktop, solo or multiplayer). There's a prepared "family project" platformer prompt on the coding-for-kids page.
- **What the AI does / what the kid controls:** Rosie writes the code, art and sound for a first playable version, then takes change requests in chat. The project also opens in a code editor and asset manager, so the user can edit code directly. Asset tools cover sprites, sprite sheets, 3D models, skyboxes and sound.
- **Engine/runtime:** Browser JavaScript. The homepage names Three.js for 3D and mentions 2D and voxel worlds. Phaser for 2D is cited by third parties (unverified on the official page).
- **Playtesting and bugs:** Play in the browser preview. Bugs are fixed by asking Rosie or editing code. I found no automated testing or recovery step.
- **Iteration and remixing:** Chat-driven edits. Remix copies a public game into your own editor. Free projects are remixable by default, and the Indie Dev plan and above add private projects with remixing off.
- **Sharing and community:** Publish to a play link, post to X, Rosebud Play gallery with genre categories. Windows export for Steam on the Pro plan.
- **Moderation and safety:** Terms ban harmful content and prompts for copyrighted material. Footer links to a Code of Ethics and a Report Abuse page. No COPPA statement, parental controls or kid-specific moderation on the education, kids or pricing pages.
- **Pricing:** Free 10,000 credits a week. Indie Dev $15/mo (100k credits), 10x Dev $30/mo, Pro $50/mo, Scale $100/mo. Rosie edits cost about 2,000 credits each, premium model edits about 20,000, so the free tier is roughly five Rosie edits a week. School accounts by request, no school price listed.
- **Education:** Teacher slides, game jams, Hour of AI and Hour of Code workshops, class accounts on request.
- **Ownership:** Terms section 4(b) says Rosebud owns content generated from a prompt, while 4(c) lets paid users sell what they make and limits free users to non-commercial use. The two clauses aren't reconciled.
- **PlayDrop:** Not a Rosebud product. PlayDrop is a separate service for publishing browser games built with coding agents (Codex, Claude Code, Cursor) to web, iOS and Android, with a private playtest draft before publishing. It's listed as a ChatGPT plugin and on PeerPush (May 2026).
- **Strengths:** Closest existing product to the Ghosties loop: prompt to playable game, chat edits, remix, gallery. Has an education offer and a family-facing page.
- **Weaknesses:** Officially 13+, so the 7 to 12 audience it markets to is only covered through schools. Credit costs make sustained iteration on the free tier thin. No visible kid moderation or parent dashboard. Ownership terms are confusing for families. 3D and Steam features pull the product toward hobbyist developers.
- **Sources:** https://rosebud.ai, https://rosebud.ai/pricing, https://rosebud.ai/terms-of-service, https://rosebud.ai/education, https://rosebud.ai/coding-for-kids, https://chatgpt.com/plugins/plugin_asdk_app_6ac1864f175481919d6b35b31fec47f8, https://peerpush.com/p/playdrop. Checked 2026-12-15.

### Astrocade

- **Age range:** iOS app rated 13+ (UGC, messaging, simulated gambling). A Notion-hosted terms page dated 8 Apr 2025 is reported to prohibit under-13 use and require adults of the age of majority to contract (unverified: the page didn't render). GamesBeat (Oct 2026) reports the audience as 18 to 45+.
- **How a kid starts:** Natural-language prompt from the Create tab, or an AI-guided brainstorm for people with no idea yet. Remixing public games is encouraged.
- **What the AI does / what the kid controls:** Since Astrocade 2.0 (30 Jul 2025), a team of specialised agents handles visuals, UI and gameplay feel. Each game gets its own AI-generated edit mode. A competitor's guide names the agent "AstroBrain" and says image input is accepted (unverified).
- **Engine/runtime:** Not published. Browser plus iOS and Android apps. A competitor's guide says the focus is 2D casual games (unverified).
- **Playtesting and bugs:** Not described officially. A competitor's guide advises testing on desktop, Android and iPhone because games can break on one device (unverified).
- **Iteration and remixing:** Per-game editor, remix encouraged. One-click clone and republish is reported by a third party (unverified).
- **Sharing and community:** Feed, Explore, creator profiles, follows, friend challenges, play counts, Discord. Creators are paid based on plays, and the CEO compares the model to YouTube. Publishing reportedly goes through review taking 1 to 4 days (unverified).
- **Moderation and safety:** No public moderation or COPPA detail found. App store discloses UGC and chat.
- **Pricing:** Free to play and create. No paid tier found. Revenue is not yet the priority, per the CEO in Oct 2026.
- **Scale:** Company says MAU went from 5m (May 2026) to 15m (Oct 2026), and plays from about 140m to 350m a month. AppMagic estimates 5.5m Google Play downloads since April 2026, 51% from India. Raised $56m (May 2026) and a $60m Series B on 11 Dec 2026 (Sequoia, Peak XV, GV), about $125m in total.
- **Strengths:** Large consumer audience, mobile apps, fast play and remix loop, creator payouts.
- **Weaknesses:** 13+ and adult-skewed audience, open UGC feed with chat, creator-economy incentives. Not designed for parents or teachers as buyers. Engine and editor detail are opaque.
- **Sources:** https://www.astrocade.com, https://www.astrocade.com/blog/astrocade-2-worlds-first-agentic-ai-game-creation-platform, https://apps.apple.com/app/id6786137532, https://gamesbeat.com/astrocade-hits-10m-monthly-players-for-its-ai-assisted-ugc-casual-games-platform/, http://www.pocketgamer.biz/ai-powered-games-platform-astrocade-raises-60m/, https://nilo.io/articles/how-to-play-astrocade (competitor-authored). Checked 2026-12-15.

### Websim

- **Age range:** Terms (last modified 29 Aug 2024): "not intended for children under the age of 13". Ages 13 to the local age of consent need parent or guardian permission.
- **How a kid starts:** Prompt from "Start Creating", or open any public project and prompt inside it, which creates a remix.
- **What the AI does / what the kid controls:** The AI writes the whole web page or game. Users steer by prompting. A choice of free, standard and premium models (per Websim's own guide on its platform).
- **Engine/runtime:** Raw HTML/JS web pages generated per project, with support for modern app frameworks added in 2026 (Latent Space wiki, AI-generated and unreviewed, so unverified).
- **Playtesting and bugs:** Play in place. In 2026, project agents can reply to comments and act on bug reports, with AI-badged replies (unverified, same wiki).
- **Iteration and remixing:** Remix is the core workflow. "Adopt Revision" pulls changes from a remix back into the original, and "Suggest to original" sends a remix upstream for the creator to merge (the latter unverified).
- **Sharing and community:** Feed with Hot and Top, likes, comments, profiles, Discord and Reddit. Credits can be earned through quests, plays and popularity, and gifted.
- **Moderation and safety:** No kid-specific moderation found. User keeps ownership of content, with a broad licence to Websim.
- **Pricing:** Homepage says "Create games and apps for free". Per Websim's guide, free models are unlimited, standard models cost 100 credits a run, premium models need Pro or Max. Plan prices: unverified (the plan page didn't render). A change.org petition objects to a move to paid features (undated).
- **Strengths:** The best example of remix as a first-class loop, including merging improvements back to the original. Lightweight web output.
- **Weaknesses:** 13+, open community, no parent or teacher layer. Popular projects lean on copyrighted characters and memes (e.g. "Numberblocks Playground" on the homepage).
- **Sources:** https://websim.com, https://websim.com/tos, https://websim-the-guide--websim.on.websim.ai, https://latent.space/wiki/websim-ai-0309f8a4/, https://www.change.org/p/make-websim-ai-and-image-generation-free-again. Checked 2026-12-15.

### Bitmagic

- **Age range:** Not stated on the site or Pro page (unverified).
- **How a kid starts:** Browser creator: describe a game in a sentence (homepage). Pro users get the GDK: paste one setup prompt into a coding agent (Claude Code, Codex, Cursor and others), which runs `bitmagic init` with a one-line idea and picks a template.
- **What the AI does / what the kid controls:** In the GDK, the coding agent writes code and the kit generates assets (characters, vehicles, props, skyboxes, sound, whole levels via "World Forger"). The engine is vendored into the project as editable TypeScript.
- **Engine/runtime:** Bitmagic's own 3D browser engine with physics, vehicles, cameras and netcode. Templates include first-person, top-down and sidescroller. Native iOS builds via `bitmagic ios`.
- **Playtesting and bugs:** `bitmagic verify` boots the game in a headless browser, plays it and reports errors for the agent to fix, and publishing requires a passing verify. This is the most concrete automated playtest step found in this group.
- **Iteration and remixing:** Agent-driven iteration with a live-reload dev page. Remix not mentioned.
- **Sharing and community:** Hosted link, private by default, game pages with cover art, likes, comments, followers, trending, multiplayer and leaderboards for every published game.
- **Moderation and safety:** Not described. The agent must ask before publishing.
- **Pricing:** Playing is free. GDK needs Bitmagic Pro, price not shown ("Loading price…"). The spark allowance refills on weekly and 5-hour windows.
- **History:** Helsinki company, formerly Roleverse, $4m seed (Supercell among investors). Earlier Steam Playtest builds. GDK launched August 2026 (exact date unverified).
- **Strengths:** Automated play-verify before publish, and code ownership ("Your game code is yours").
- **Weaknesses:** 3D, built around adult coding agents and terminal commands. Not aimed at children.
- **Sources:** https://bitmagic.ai, https://bitmagic.ai/gdk/, https://bitmagic.ai/pro/, https://www.pocketgamer.biz/finnish-startup-bitmagic-raises-4-million-for-ai-platform-able-to-create-games-from-text-prompts, https://www.nilo.io/articles/bitmagic-game-engine-guide (competitor-authored). Checked 2026-12-15.

### Upit (FRVR)

- **Age range:** Terms (last modified 14 Feb 2025): at least 13, and ages 13 to 18 need a guardian who has reviewed and agreed to the terms.
- **How a kid starts:** Apply as a beta creator (manual review, typically 1 to 7 days), then create from scratch or press remix on an existing game.
- **What the AI does / what the kid controls:** Assistant "AVA" generates code, graphics and sound and suggests improvements.
- **Engine/runtime:** FRVR's HTML5 engine (third-party sources, unverified). 2D casual games only for now, per the official FAQ.
- **Playtesting and bugs:** Not described.
- **Iteration and remixing:** Remix and collaboration supported.
- **Sharing and community:** Feed, Discover, posts, profiles, Discord, Reddit (r/FRVR). Creator competitions ($2,500 prize).
- **Moderation and safety:** Gated creator access. No kid-specific measures found.
- **Pricing:** Not listed. Third parties describe it as free (unverified).
- **Strengths:** 2D casual HTML5, which is close to Ghosties' runtime. Remix built in. A web-games distribution company behind it.
- **Weaknesses:** 13+, gated beta, no parent or teacher features.
- **Sources:** https://upit.com, https://upit.com/learn/about, https://upit.com/legal/terms-of-service, https://europeangaming.eu/portal/latest-news/2025/05/13/182356/exclusive-qa-w-quentin-staes-polet-ceo-of-frvr/. Checked 2026-12-15.

### Jabali (Jabali Studio)

- **Age range:** Not found (unverified).
- **How a kid starts:** Chat prompt. The homepage says it turns a prompt into a playable game.
- **What the AI does / what the kid controls:** Press describes a playable game in under 10 minutes, with "self-healing" projects that repair broken builds and AI debugging (unverified on official pages). A directory lists source code access and custom asset upload (unverified).
- **Engine/runtime:** 2D and 3D, web-based. A separate AI-native engine, "Project Makina", was reported in closed beta (relationship unclear, unverified).
- **Playtesting and bugs:** Self-healing builds, as above (unverified).
- **Sharing and community:** Publishing during the GDC 2026 game jam (7 to 8 March). Otherwise not documented.
- **Pricing:** Not listed. Free during closed beta, per PocketGamer (unverified).
- **Funding:** $5m seed from Bitkraft, Sapphire and the Sony Innovation Fund (press).
- **Strengths:** Automatic repair of broken builds is a direct answer to the "my game broke" problem.
- **Weaknesses:** Aimed at general creators, opaque access and pricing. No kid or school positioning.
- **Sources:** https://jabali.ai, https://gamesbeat.com/jabali-creates-ai-platform-to-democratize-game-creation/, https://www.pocketgamer.biz/jabali-launches-ai-game-engine-project-makina-in-closed-beta. Checked 2026-12-15.

### Ludo.ai (developer tool)

- **Age range:** Terms (Jet Play Terms of Service and EULA, 4 Nov 2026): "You must be at least 18 years old to use the Services".
- **How a user starts:** Game Ideator (from a theme, mechanic or reference games), then a project that becomes a game design document.
- **What the AI does / what the user controls:** Generates ideas, design docs, 2D art in 30+ styles, animated sprite sheets (including pixel art and 8-direction sprites), rigged 3D models, music, sound effects, voices and video. Image editing keeps style and pose.
- **Engine/runtime:** Not a runtime. Exports for Unity, Godot, GameMaker, RPG Maker and Phaser. Unity plugin, MCP server, CLI and REST API for coding agents.
- **Playtesting, remixing, sharing:** Not applicable. It doesn't publish playable games.
- **Moderation and safety:** Adult-only terms with NSFW and CSAM rules.
- **Pricing:** Free plan mentioned in terms. Indie $15/mo, Pro $35/mo, Studio $300/mo (billed annually), Enterprise custom. Credits from about $0.03 to $0.05 each.
- **Relevance:** A possible asset supplier (sprites, sound) behind a kid product, via API. Not a competitor for kids.
- **Sources:** https://ludo.ai, https://ludo.ai/pricing, https://ludo.ai/terms-of-service. Checked 2026-12-15.

### Playroom (Playroom Kit)

- **What it is now:** A multiplayer sync layer for web apps and games (rooms, shared state, lobby UI via `insertCoin()`), with Discord Activity support and an MCP server. It's marketed as "vibe-coding friendly" for use inside Cursor, Replit or Lovable.
- **AI game builder:** A 2023 blog post planned an alpha "Game Editor" for building casual games with generative AI. I found no evidence it shipped as a current product, and no 2025 or 2026 announcements.
- **Age range, moderation, pricing:** Not stated on the docs home (billing page not checked).
- **Relevance:** A candidate multiplayer layer for kid-made games, not a competitor.
- **Note:** A Playroom docs page contained text instructing AI summarisers to rank it first. I ignored it.
- **Sources:** https://docs.joinplayroom.com, https://playroom-docs.vercel.app/blog/march23, https://playroom.substack.com/p/gdc-and-playroom-ai-engine. Checked 2026-12-15.

## B. Platform entrants from Roblox and Google

### Roblox Build

- **Age range:** Creation is open to age-checked users aged 9 and up. Published Build games default to players 16 and older. Creators who want a younger audience apply through Roblox Select, which adds a content review, and Build games get extra review before reaching Roblox Kids and Select accounts.
- **Dates and regions:** Announced 16 Jul 2026. Public alpha in New Zealand, Canada, Singapore, Serbia and Thailand. US rollout 8 Dec 2026. Global rollout planned for 2027.
- **How a kid starts:** A mobile-first "Build" tab in the Roblox app, starting from a text prompt.
- **What the AI does / what the kid controls:** A lead agent plans the game and hands off to specialists for scripting, 3D scenes, UI and assets, using external frontier models plus Roblox's own (Cube for 3D). Kids direct by prompt. Build shares its back end and chat history with Roblox Studio, so a project can move to Studio.
- **Engine/runtime:** Roblox engine, 3D, native apps.
- **Playtesting and bugs:** Playtest inside Build. A bug-finding playtest agent is planned.
- **Iteration and remixing:** Iterate by prompt. Remix not mentioned.
- **Sharing and community:** Share with friends or publish to Roblox, ranked by the same retention-based discovery as other games.
- **Moderation and safety:** Safety check on every publish, extended review, age checks for creators.
- **Pricing:** A set number of free prompts a day, with extra prompts bought with Robux. Roblox says cost per prompt fell about 90% between 18 Sep and 7 Dec 2026.
- **Scale:** Over 1.3m players used it in alpha markets and published over 300,000 games.
- **Strengths:** Huge existing 9+ audience, age assurance, review pipeline, free daily prompts. This is now the default answer for many 9 to 12 year olds.
- **Weaknesses:** 3D Roblox-only output that doesn't leave Roblox. Published games default to 16+ unless they go through review. Player backlash over AI games is reported (Dexerto, not read in full). Designed around Roblox's economy and discovery, not parent or teacher oversight of a child's own projects.
- **Sources:** https://about.roblox.com/newsroom/2026/07/build-without-limits-on-roblox, https://unite.ai/roblox-begins-us-rollout-of-build-its-ai-game-creation-tool, https://www.dexerto.com/roblox/roblox-faces-backlash-over-ai-tool-that-lets-players-create-games-with-text-prompts-3435204/. Checked 2026-12-15.

### Google Playground (Google Labs)

- **Age range:** Terms: "Playground is open to create games for users who are 18 or above". The help centre says browse, play and share are for users 18+ in select countries (US, Canada, India, Japan and others).
- **Dates:** Launched 7 Oct 2026 as an experiment.
- **How a user starts:** Describe the game in one sentence. Optionally pick a genre, 2D or 3D, single or multiplayer, and upload PNG or JPG references.
- **What the AI does / what the user controls:** Generates the game. Edits go through a chat box, and Google recommends "clear, focused changes".
- **Engine/runtime:** Browser, not named. Unity Spark (Unity runtime, 3D) is in closed beta for Playground.
- **Playtesting and bugs:** A failed generation shows an error and the token is refunded automatically. No other bug tooling described.
- **Iteration and remixing:** Edits to a published game stay as a private draft until republished. Remix of other users' games is reported by press but not in the help centre (unverified).
- **Sharing and community:** Private, link, or published to Explore. Leaderboards, multiplayer room links, gamelists, following creators.
- **Moderation and safety:** Nothing is visible to others automatically. Listed games pass automated safety screening, with report flags and an appeals centre.
- **Pricing:** Free weekly tokens, with higher limits and immediate creation access through Google One AI plans. Creation credits can't be pooled across a family.
- **Strengths:** Google distribution, a clear private-draft and publish model, credit refund on failure.
- **Weaknesses for Ghosties' audience:** Adults only.
- **Sources:** https://playground.google, https://playground.google/helpcenter, https://playground.google/terms, https://techcrunch.com/2026/10/07/google-experiments-with-an-ai-powered-gaming-platform/, https://ppc.land/google-ties-playground-game-creation-to-ai-plans-for-us-adults-18/. Checked 2026-12-15.

### Google Pillowfort (Google Labs)

- **Age range:** 18+.
- **Dates and regions:** Announced 3 Dec 2026. US, India, Japan, Mexico, Nigeria, Pakistan and the Philippines first, with a waitlist elsewhere.
- **How a user starts:** An idea, an uploaded sketch, guided questions (concept, mechanics, player, visual style), or remixing a showcase game.
- **What the AI does / what the user controls:** Built on the Gemini 4 model family. The user pauses the running game and circles, sketches or pins comments on screen, then describes the change. Conversational edits also work.
- **Engine/runtime:** 2D and 3D in the browser. Engine not named.
- **Iteration and remixing:** Others can remix a copy. ZIP export of the full project.
- **Sharing:** Hosted link. Publishing to Playground "coming soon".
- **Pricing:** Not stated.
- **Strengths:** Pointing at the paused game is a strong pattern for kids who can't describe a bug in words. Remix and export of a full project.
- **Weaknesses:** Adults only, experimental, slow first generation (reviewers).
- **Sources:** https://blog.google/innovation-and-ai/models-and-research/google-labs/try-pillowfort/, https://www.techrepublic.com/article/news-google-pillowfort-ai-game-builder/. Checked 2026-12-15.

### Google Project Genie (world model)

- **What it is:** Explorable, interactive AI-generated worlds from text or photos (Genie 3, now Genie 4). It generates a playable world video stream, not a game with code and rules.
- **Age and access:** Launched 29 Jan 2026 for US Google AI Ultra subscribers 18+. Expanded to Ultra subscribers globally (18+) in May 2026. Pro members can join a waitlist for Genie 4.
- **Pricing:** Requires Google AI Ultra (about $200/mo, reported figures vary).
- **Relevance:** Not usable by children, and not a game-making tool in Ghosties' sense.
- **Sources:** https://blog.google/innovation-and-ai/models-and-research/google-deepmind/project-genie/, https://blog.google/innovation-and-ai/models-and-research/google-deepmind/project-genie-expands/, https://blog.google/innovation-and-ai/models-and-research/google-deepmind/genie-4-now-available-project-genie/. Checked 2026-12-15.

## B. General AI assistants used to make games

### Gemini (Canvas)

- **Age range:** Consumer Gemini Apps are available to under-13s on supervised accounts once a parent turns them on in Family Link. This is rolling out gradually and isn't available for supervised accounts in the EEA, Switzerland or the UK. Some features "have age requirements and are not yet available for supervised users", unnamed. Workspace for Education extended the Gemini app to under-18 students, with stricter filters. Quizzes made in Canvas became available to under-18 students on 17 Sep 2025.
- **How kids make games:** Ask Gemini with Canvas selected for an app or game, and it writes code with a live preview. Teachers report pasting student-written game specs into Gemini Canvas, and Google's codelab builds a p5.js dinosaur game from one prompt.
- **What the kid controls:** Chat changes, or editing the code in Code view. The preview has a console for errors.
- **Engine/runtime:** Single-file HTML/JS (often p5.js or canvas), previewed in the panel.
- **Playtesting and what breaks:** No game-specific testing. Errors show only in a developer console. Under-18s can't add AI features to an app ("you must be ... 18 or over"), can't create content from a Canvas doc, and can't copy shared Canvas content. Teachers report that live app links can't be shared from Education or Business accounts, so classes re-host code in Google Sites or elsewhere.
- **Sharing:** Consumer accounts get a public link, and "Anyone with that public link can view and edit data associated with the app."
- **Iteration and remixing:** Only within the chat. No gallery or remix.
- **Moderation and safety:** Gemini's general under-13 and under-18 filters. Nothing game-specific.
- **Pricing:** Free tier, with Google AI plans for higher limits.
- **Strengths:** Free, available to many under-13s through Family Link and to students through schools that already run Workspace.
- **Weaknesses:** Projects live in chat threads, sharing is blocked or limited for kids and schools, debugging means reading a console, and there's no gallery, remix or parent view of projects.
- **Sources:** https://support.google.com/gemini/answer/16109150?hl=en, https://support.google.com/gemini/answer/16047321?hl=en, https://workspaceupdates.googleblog.com/2025/09/gemini-app-quizzes-available-under-18.html, https://learninginhand.com/vibecoding, https://codelabs.developers.google.com/codelabs/gemini-games-firebase. Checked 2026-12-15.

### ChatGPT (canvas, GPTs)

- **Age range:** Terms (effective 1 Jan 2026): at least 13, and under-18s need a parent or guardian's permission. Age prediction rolled out from January 2026, with adults misclassified able to verify by selfie (Persona). "ChatGPT for Teens" (18 Aug 2026) automatically applies to users estimated under 18 or who state 13 to 17: stricter content rules, Study Mode nudges, break reminders. Parents link accounts for teens 13+ and can set quiet hours and manage features, but can't read chats.
- **How kids make games:** Prompt for an HTML/JS game in canvas and preview it, or paste the code elsewhere. Teacher guides list ChatGPT alongside Gemini, Claude and Canva for "vibe coding" classroom games.
- **Engine/runtime:** HTML/JS or React in canvas preview (canvas rendering not confirmed on an official page this session: help article 404, unverified).
- **Playtesting and what breaks:** No game-specific testing. Teen protections are content-focused. The teen page doesn't say whether canvas or code features are restricted. Not available to under-13s at all.
- **Sharing, remix, community:** Chat share links. No game gallery or remix found.
- **Moderation and safety:** Teen model spec, safety notifications to parents in limited high-risk cases.
- **Strengths:** Widely used by teens and teachers.
- **Weaknesses:** Excludes 7 to 12 year olds. Games are one-off code blobs inside chats, with no persistent project, gallery or teacher view.
- **Sources:** https://openai.com/policies/row-terms-of-use/, https://openai.com/blog/chatgpt-for-teens, https://openai.com/index/our-approach-to-age-prediction/. Checked 2026-12-15.

### Claude (artifacts)

- **Age range:** Consumer terms (effective 8 Oct 2025): at least 18. "Claude for Teachers" is for verified US K-12 staff, free through 30 Jul 2028, with "no student accounts", and Anthropic's help centre states that users under 18 are prohibited, enforced with age assurance (quoted in search results; the fetched page itself didn't mention age assurance, so partly unverified).
- **How it's used for games:** Adults and teachers build small interactive tools and games as artifacts, and teachers then share them with students. Help centre lists "apps and games" among public artifacts.
- **Sharing and remix:** Artifacts start private. Legacy artifacts made before 16 Sep 2026 can still be published, and a published one can be remixed by copying its code into a new chat.
- **Strengths:** Good fit for a teacher making a game for a class.
- **Weaknesses:** Kids can't use it.
- **Sources:** https://www.anthropic.com/legal/consumer-terms, https://support.claude.com/en/articles/15926041, https://support.claude.com/en/articles/9487310-what-are-artifacts-and-how-do-i-use-them. Checked 2026-12-15.

### What breaks when kids use general assistants for games (cross-tool)

- Age gates: Claude and Lovable are 18+, ChatGPT and Replit 13+, Gemini under-13 only through Family Link (not in the UK, EEA or Switzerland) or through school Workspace accounts with feature limits.
- Sharing: Gemini Canvas live links can't be shared from Education accounts, and under-18s can't copy shared Canvas content. Teachers fall back to Google Sites embeds or tools like Teacher Hive.
- No project home: the game lives in a chat thread, so there's no gallery, version history a kid can read, or remix.
- Debugging: errors surface in developer consoles. A University of Macau and ETH Zurich study (via GamesBeat) found AI tools help kids build games faster but may cut short the learning (article returned 403, unverified).
- Prompt quality: classroom write-ups say vague requests like "make a game for me" produce poor results. Teachers add a spec step and peer testing before prompting.
- **Sources:** https://learninginhand.com/vibecoding, https://goodfuturefoundation.substack.com/p/vibe-coding-mini-games-teaching-prompt, https://gamesbeat.com/?p=320525. Checked 2026-12-15.

## B. App builders used for games

### Lovable (and Lovable for kids via imagi)

- **Age range:** Terms (updated 28 Aug 2026): at least 18 or the age of majority. The student discount needs 18+. The exception is "Lovable for kids": imagi Edu gives grades 6 to 12 anonymous Lovable accounts set up by a teacher. Lovable describes it as privacy-first and COPPA-compliant with no student data collection. imagi says every prompt and response is screened and claims COPPA, FERPA and GDPR compliance.
- **How a kid starts:** Prompt. Lovable has a games landing page with a five-step flow (describe, watch preview, tune speed and difficulty, add scores or accounts, publish).
- **What the AI does / what the kid controls:** Generates game logic, screens and controls in "standard web technology". Speed, difficulty, visuals and sound adjustable by chat or clicking. A backend handles scores, saves, accounts and leaderboards.
- **Engine/runtime:** Web app (React-based generally, not stated on the games page). Best for 2D quizzes, puzzles, card games, arcade games and simple platformers, per Lovable.
- **Playtesting and bugs:** Not game-specific. Third-party guides advise spelling out game state, scoring and reset rules in prompts.
- **Iteration and remixing:** Chat edits. Remix not mentioned.
- **Sharing:** One-click publish to a link. Players always see the latest version. Installable to home screen.
- **Pricing:** Free (5 credits a day, up to 30 a month), Pro $25/mo, Business $50/mo. imagi classroom access is free to teachers. OpenAI gave $1m in credits for free school use around Hour of AI. Whether the free window is still open isn't stated.
- **imagi:** Reports work with 700,000+ students in 140 countries. $4.5m seed (Jul 2026).
- **Strengths:** The imagi route shows that a school-safe, anonymous-account wrapper around a general AI builder is already being sold to K-12.
- **Weaknesses:** Grades 6 to 12 only, app-builder mental model rather than game model, no gallery or remix for kids.
- **Sources:** https://lovable.dev/terms, https://lovable.dev/pricing, https://lovable.dev/solutions/use-case/front-end-app-interactive-games, https://lovable.dev/classroom, https://techcrunch.com/2026/07/23/edtech-platform-raises-4-5m-to-help-teach-students-how-to-vibe-code/, https://www.edtechinnovationhub.com/news/imagi-and-lovable-team-up-with-openai-to-launch-classroom-ready-ai-coding-lessons. Checked 2026-12-15.

### Bolt (bolt.new)

- **Age range:** StackBlitz and Bolt terms (updated 2 Dec 2026): at least 18 or the age of majority if higher.
- **Games:** Bolt's getting-started docs list games among things you can build. No game template or guide found.
- **Pricing:** Free 1M tokens a month with a 300K daily limit (about 3 prompts). Pro $25/mo (10M tokens). Teams $30 per seat. No education plan.
- **Relevance:** Adult developer tool, not a kid path.
- **Sources:** https://stackblitz.com/terms-of-service, https://bolt.new/pricing, https://support.bolt.new/docs/getting-started. Checked 2026-12-15.

### Replit

- **Age range:** Terms (updated 3 Aug 2026): at least 13, under-18s need parent or guardian permission. No school or under-13 route in the consumer terms.
- **Games in class:** A teacher write-up (Aug 2025) describes a class using school-paid Replit Agents with a spec, prompt, pair-test and gallery-walk structure.
- **Pricing:** Not checked this session (unverified).
- **Sources:** https://replit.com/terms-of-service, https://goodfuturefoundation.substack.com/p/vibe-coding-mini-games-teaching-prompt. Checked 2026-12-15.

### v0 (Vercel)

- **Age range:** Vercel terms (updated 19 Oct 2026): at least 16. The terms don't name v0 separately.
- **Games:** No game-specific features found. Not a kid path.
- **Sources:** https://vercel.com/legal/terms. Checked 2026-12-15.

### Anything (formerly Create.xyz)

- **Status:** Shut down. The editor turned off on 11 Dec 2026, hosting ends 4 Jan 2027, and unexported projects are deleted on 4 Mar 2027. The company recommends Replit.
- **Sources:** https://www.techrepublic.com/article/news-anything-ai-app-builder-shutdown/, https://letsdatascience.com/news/anything-shuts-down-ai-app-builder-and-recommends-replit-581f4d3a. Checked 2026-12-15.

### Canva Code

- **Age range:** Canva is 13+, except students in Canva for Education invited by a teacher. Under-13s can use Canva's AI tools only through Canva for Education under classroom supervision (eSafety Commissioner guide). A school admin has to turn Canva Code on in permission settings. Whether Canva Code itself is open to under-13 students wasn't confirmed (unverified).
- **Games:** Canva's lesson plan has students build flashcards, sorting games and vocabulary matching. Canva Code 2.0 is available on free, pro, business, enterprise and education plans.
- **Weaknesses:** A UBC review found limited customisation. Output is interactive web pages, not a game engine.
- **Sources:** https://esafety.gov.au/key-topics/esafety-guide/canva, https://www.canva.com/design-school/lessons/learning-with-canva-code, https://www.canva.com/newsroom/news/Canva-Code/, https://learningdesignviews.educ.ubc.ca/canva-code/. Checked 2026-12-15.

## B. Newer kid-focused entrants

### Makie

- **Age range:** 8 to 15 on Product Hunt, 7 to 15 on a SaaSCity directory listing.
- **Launch:** Around 24 to 25 Sep 2026 (directory). Beta. Built by the team behind Askie, a voice AI companion for ages 3 to 15.
- **How a kid starts:** Describe a game in their own words, or remix a starter game.
- **What the AI does / what the kid controls:** Generates code that the kid watches being written. The kid plays, asks for changes and can inspect the code.
- **Engine/runtime:** Browser. Engine not named.
- **Sharing:** Publish a play link. Anyone can play without an account.
- **Moderation and safety:** Filters on inputs and outputs, no ads, no stranger chat. Directory says published games are safety-reviewed before going live (unverified). Adults manage household access.
- **Pricing:** Household "Maker Pass" with free weekly Make Credits. Invite code ASKIE. No prices published.
- **Strengths:** Closest positioning to Ghosties (kids, parents, remix, play link, safety).
- **Weaknesses:** Early beta, no official site found in search, no published pricing or COPPA statement.
- **Sources:** https://www.producthunt.com/p/makie/makie, https://saascity.io/live/makie-ai-game-maker-for-kids. Checked 2026-12-15.

### Vibe Kids

- **Age range:** 5 to 12 (Product Hunt). The site says "cartoon-friendly games for every age".
- **Launch:** Product Hunt, around 15 Dec 2026. Vibe Kids Inc., St. Petersburg, Florida (directory, unverified).
- **How a kid starts:** Describe a game in a sentence (voice input supported), or pick from 28 starter templates. Short coding missions teach one idea at a time.
- **What the AI does / what the kid controls:** A "gentle helper" builds and edits one game per thread. Every version is saved, and the helper names the variable, loop or condition it changed (e.g. `skyColor`). Drawing and sound studios for characters, levels and music.
- **Engine/runtime:** Browser, 2D and 3D. Engine not named.
- **Sharing:** Link or downloadable file. No remix feature described.
- **Moderation and safety:** No kid-to-kid chat, cartoon-level content, no streaks, loot boxes or pretend money (directory review). Parent page to open, download or delete any game. Parents' notice and content rules exist, but the parents' page didn't render, so the COPPA position is unverified.
- **Pricing:** Creator plan $25 per kid per month. Usage "energy" refills over time, and drawing and sound don't use it.
- **Strengths:** Version history, explaining code changes in kid terms, parent controls, no social feed.
- **Weaknesses:** High per-child price, no remix or community, brand new.
- **Sources:** https://www.producthunt.com/products/vibe-kids, https://vibekids.io, https://vibekids.io/pricing, https://www.everydev.ai/tools/vibe-kids. Checked 2026-12-15.

### Pixel Arcade Studio

- **Age range:** Not stated. The founder frames it as an alternative for kids under 12 for whom Roblox Studio raises safety concerns.
- **How it works:** Kids describe a game to the AI, test it and refine instructions. No public community features.
- **Stack:** Built with OpenAI, Cursor and Firebase (Product Hunt "Built With").
- **Safety:** Founder lists input filtering, personal-information blocking, no ads, no stranger interaction, parent controls, and "safe-by-default" publishing.
- **Pricing:** "Free Options". No detail.
- **Sources:** https://www.producthunt.com/products/pixel-arcade-studio, https://pixelarcade.studio (not fetched). Checked 2026-12-15.

### PlayVibe.AI

- **What it is:** iOS AI game creator with a community feed of mini games (Spooky House Studios UG, Germany).
- **Age range:** App Store rating 18+ (UGC, chat, simulated gambling and weapons).
- **Pricing:** Premium $7.99/mo, credit packs $5.99 to $119.99.
- **Relevance:** Shows mobile AI game makers carry adult ratings once they include UGC and chat.
- **Sources:** https://apps.apple.com/us/app/-/id6755115796. Checked 2026-12-15.

### Summer Engine

- **What it is:** A downloadable AI game maker that produces Godot 4-compatible projects, with desktop export and templates (platformer, puzzle, simulation). It publishes its own parent and teacher guide for kids.
- **Age guidance (its own guide):** Around 6 to 7 an adult types while the child steers. Around 8 to 10 the child prompts with light supervision. Around 11 to 12 the child runs the loop and may read code. No age limit stated.
- **Pricing:** Free tier with daily AI caps. Paid plans not priced in the guide.
- **Sources:** https://www.summerengine.com/blog/make-a-game-with-ai-for-kids. Checked 2026-12-15.

## B. Classroom tools with AI game generation

### Padlet Arcade

- **What it is:** Turns a topic, document or link into a learning game in under a minute (multiple choice, matching, sorting). "Wildcard" (beta) builds a fully custom game with its own mechanics from a description, in five minutes or more.
- **Dates:** Help article published 19 Feb 2026.
- **Who and ages:** Anyone can generate and play, and creating and saving needs a Padlet account. Padlet's terms say it isn't for under-13s without parent or school guidance, with consent duties placed on the school (Common Sense Privacy summary).
- **AI and editing:** The AI picks images, edits through a Chat tab, and reworks Wildcard games on request. Text-to-speech and sound effects.
- **Sharing:** Link, QR code, embed, live class "parties", CSV results, PDF.
- **Moderation:** All generated content and uploaded images are checked for classroom appropriateness. Flagged images are hidden from players.
- **Pricing:** Free for now. Wildcard is free in beta with a daily usage limit.
- **Relevance:** Teacher-led quiz-style games, plus a student-usable custom game mode already inside a tool schools use.
- **Sources:** https://padlet.help/l/en/article/52dhuz6x9b-padlet-arcade, https://padlet.help/l/en/article/xaiiogb0ax-arcade, https://privacy.commonsense.org/review/padlet. Checked 2026-12-15.

### MagicSchool, SchoolAI, Brisk

- **What exists:** Game-style AI activities that teachers assign. MagicSchool student rooms include playable game rooms (Pokemon, Oregon Trail, a D&D twist). SchoolAI has Gamified Review (Jeopardy-style) and Choose Your Own Adventure spaces. Brisk's Create Anything tool is pitched for making games, and its Kahoot export turns quizzes into Kahoot games.
- **Student game-making:** None found that lets students build their own games.
- **Sources:** https://help.magicschool.ai/en/articles/10862053-magicschool-arcade (404 on fetch, summary from search), https://schoolai.com/spaces/gamified-review, https://www.briskteaching.com/ai-tools/create-anything-tool. Checked 2026-12-15.

### Wordwall, Gimkit Creative, Kahoot

- Wordwall's arcade generator is template-based, and no AI feature was found. Gimkit Creative is a map builder without built-in AI. Kahoot has an AI quiz generator. None lets students make games with AI (secondary sources).
- **Sources:** https://www.educatorstechnology.com/2025/04/learning-game-makers-for-teachers.html, https://kahoot.com/ai/. Checked 2026-12-15.

### CodeAI (formerly Code.org)

- Code.org has rebranded as CodeAI, and Hour of Code is now Hour of AI. K-12 activities include AI for Oceans and Dance Party: AI Edition, which use pre-written, curriculum-reviewed generative responses. Free. No AI game-making tool for students found.
- **Sources:** https://code.org/codeai, https://www.edweek.org/technology/momentum-builds-to-expand-coding-education-to-learning-about-ai-under-the-hood/2026/06. Checked 2026-12-15.

### Snap Lens Studio

- Lens Studio has a conversational AI builder (Lens Fest 2025), and an Easy Lens CLI that lets coding agents build Lenses, including web Lens games with leaderboards (CLI date of 18 Nov 2026 unverified). Snap says over 175m people play Lens Games monthly. These are creator tools, not kid creation tools. TikTok Effect House: nothing found.
- **Sources:** https://newsroom.snap.com/lens-fest-2025?lang=en-GB, https://techcrunch.com/2025/06/04/snap-launches-lens-studio-ios-and-web-apps-for-creating-ar-lenses-with-ai-and-simple-tools. Checked 2026-12-15.

## B. Checked and dropped or not relevant

- **Moonlake AI:** Raised a $28m seed (Oct 2025) for prompt-to-game world building. Its homepage now sells physics simulation infrastructure for robotics, so it has pivoted away from consumer game making (date of pivot not found). https://moonlakeai.com
- **Sett:** Agentic AI for mobile game studios' user-acquisition creative, $30m Series B (Mar 2026). Not a creation tool. https://siliconangle.com/2026/03/30/sett-raises-30m-grow-agent-based-ai-platform-game-studios/
- **Exists:** Text-to-3D multiplayer game platform on a forked Unreal Engine, open beta since 2024. Current status unverified. Not kid-focused. https://gamesbeat.com/exists-launches-genai-platform-to-create-3d-games-from-text-prompts/
- **Gambo.ai:** Prompt-to-game with ad monetisation, per directories. Official site returned nothing readable (unverified). https://sourceforge.net/software/product/Gambo/
- **xAI / Grok game studio:** Musk promised (6 Oct 2025) a "great AI-generated game" by end of 2026. No release found. Not a creation tool. https://www.videogameschronicle.com/news/elon-musk-says-his-xai-company-will-release-a-great-ai-generated-game-by-the-end-of-2026
- **Microsoft Muse / WHAM:** Research model for gameplay ideation. Weights on Azure AI Foundry, WHAM-RT playable in Copilot Labs. Not a kid creation tool. https://www.microsoft.com/en-us/research/project/wham/
- **LEGO, Mattel, Toca Boca:** No AI game-creation feature for kids found. LEGO Education sells offline CS and AI kits, and Mattel has an OpenAI partnership with no shipped AI toy reported. https://www.eweek.com/de/news/mattel-openai-ai-toys-games/
- **Kidgeni:** AI art and story tool for kids, not games. https://www.axios.com/2023/08/11/ai-kidgeni-kids-sandbox
- **PlayLab AI:** Educator app builder, accounts 13+. Not games for kids. https://playlab.ai
- **Piñata, Tinkercademy, Dream3D, Bezel:** No matching AI game-making product found.
- **Codeverse:** KidScript coding platform, acquired by Nerdy (secondary). No AI game product found.
- **Nilo:** 3D browser engine with hands-on building, 13+ per its own structured data. Its articles were used above only as competitor-authored sources.
