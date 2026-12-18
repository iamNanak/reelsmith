# Skill store tab: design

## Why

A creator's own agent makes better hooks, scripts and visuals when it has the right creative
skills (the reelsmith skill, antialgorithm for posters and covers). Today the README tells people
to copy `skills/reelsmith` into `~/.claude/skills/` by hand. The store turns that into one click
inside Studio.

## Goals

- A **Skills** tab in Studio's tool bar: a card per skill with its name, one plain line on what
  it does for a reel, its licence and source, and an Add or Remove button.
- Add copies the skill folder into the chosen agent's skills folder; Remove deletes only a copy
  the store made.
- The agent is picked once in the tab (Claude Code, Codex, OpenCode) and remembered.
- Starting set: `reelsmith` (ours) and `antialgorithm` (MIT, mankidev).

## Non-goals

- No download from the internet, no marketplace, no updates check. Every skill ships in the repo.
- No skill whose licence is outside the project allow-list (MIT, BSD, Apache-2.0, ISC,
  Unlicense, OFL, CC0).
- No editing of skills from Studio.

## Anti-goals

- Never overwrite or delete a folder the store did not write (a user's own skill of the same name).
- Never upload anything; the bridge only reads the repo and writes inside the agent's skills folder.

## Approach (chosen)

Bundle the skills in the repo and let the Studio bridge copy them. Alternatives dropped: linking
(symlinks break when the repo moves and need admin rights on Windows) and fetching from GitHub at
install time (network, trust and licence checks at runtime; against local-first).

## Design

- **Catalogue:** `skill-store/catalog.json` lists each skill: `id`, `name`, `blurb`, `license`,
  `source` (URL), `dir` (repo-relative folder). `reelsmith` points at `skills/reelsmith`;
  `antialgorithm` lives in `skill-store/antialgorithm/` (SKILL.md, visuals.md, scripts/, LICENSE;
  no images, translations, plugin metadata or history files).
- **Agents and folders:** Claude Code `~/.claude/skills/<id>`, Codex `~/.codex/skills/<id>`,
  OpenCode `~/.config/opencode/skills/<id>` (from each agent's docs, 2026-12).
- **Marker:** Add writes `.reelsmith-store.json` (`{ "id", "installedAt" }`) into the copied
  folder. Status: `installed` (marker present), `absent`, or `taken` (folder exists without the
  marker: shown as "You already have a skill with this name", no button).
- **Bridge routes:** `GET /api/skills` (catalogue with status per agent), `POST /api/skills/add`
  and `POST /api/skills/remove` with `{ id, agent }`. Unknown ids or agents are a 400; `taken`
  refuses add and remove with a 409.
- **UI:** the tab shows the agent picker (segmented control, saved in localStorage), then one
  card per skill. A note says the agent picks the skill up on its next start.
- **Licences:** antialgorithm's MIT notice goes into `THIRD_PARTY_NOTICES.md`; its scripts need
  Python, which is fine because it is an optional skill for the user's agent, not part of
  Reelsmith's runtime.

## Left to the builder

File split inside `apps/studio`, the icon, test layout, copy wording beyond the lines above.
