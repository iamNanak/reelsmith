# Finding a topic worth posting

The best topic is new enough that few creators have covered it, matters to this creator's
audience, and lets this creator add something: proof, a demo, a local angle or a clear explanation.

## Heat labels

Give every candidate one label, from the evidence you found, not a feeling.

| Label       | Means                                                                     | Do                                |
| ----------- | ------------------------------------------------------------------------- | --------------------------------- |
| **Fresh**   | Out in the last 72 hours; few or no creators in this niche have posted it | Post now                          |
| **Warming** | Out this week; some creators have posted it                               | Post with an angle they missed    |
| **Covered** | Everyone has posted it                                                    | Skip, or reframe (a test, a take) |
| **Watch**   | Teased, rumoured or scheduled, not out yet                                | Plan a post for the day it lands  |

## Where news shows up, earliest first

1. **The source itself:** changelogs and release notes, GitHub releases, model pages on Hugging
   Face, papers on arXiv, the company's and founders' own accounts.
2. **Catalogs and leaderboards:** GitHub trending, Hugging Face trending, Product Hunt, public
   model arenas. New entries here often come before any announcement.
3. **Fast followers:** people who test things the day they ship, small newsletters and trackers,
   community servers and forums. Hours to a day behind.
4. **Big explainer channels and general newsletters:** days behind. Use them as a late check: if
   they've covered it, it's Covered.

Start from the trusted sources in the creator profile, then widen. For the creator's own market,
check whether creators there (same country, same language) have covered it yet; "nobody here has
explained this" is a strong angle even for a Warming topic.

## How to run the search

If you can run subagents, run three at once and merge the results:

- **Launches:** what shipped in the creator's topics in the last 14 days, dated, newest first, with
  the primary source for each.
- **Formats and talk:** what people are reacting to and which video formats are working in the
  niche right now, with links.
- **Next 30 days:** scheduled launches, events, deadlines and teased drops.

Without subagents, do the same three passes yourself.

## What to show the user

A table of 5–10 topics, ranked by freshness times payoff for this audience:

| #   | Topic (date, what it is) | The hook you'd use | Heat | Source |
| --- | ------------------------ | ------------------ | ---- | ------ |

Under it, two short lists: **Skip or reframe** (Covered topics and tired formats) and
**Unverified** (anything resting on a single aggregator or a screenshot). Let the user pick; don't
start the script until they do.

## Verify

Before a fact goes into a script:

- **Open the primary source yourself:** the changelog, release, paper, filing or official post.
  A claim found only on an aggregator is unverified, and the script says so or drops it.
- **Two independent sources for every key number.** If they disagree, use the primary source and
  note the difference to the user.
- **Dates:** "just" and "new" only for the last 7 days. Older than that, say the date or drop
  the word.
- **Prices:** convert to the creator's currency at today's rate, the original in brackets.
- **Benchmarks:** say who ran them, and look for the test where it loses. That's your balanced beat.
- **Rumours and leaks** are reported as rumours and leaks, never as releases.
- **Licences and access:** can the viewer actually use it, in their country, at what price? Say so.

Keep the links. They go in the hand-back and, where the platform allows, in the post.
