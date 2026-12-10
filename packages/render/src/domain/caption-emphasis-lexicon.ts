// Ported from 0xpratzyy/subtle (scripts/emphasis.py, word lists), MIT licence.
// Copyright (c) 2026 Refs (refs.video). Modified by Reelsmith.

const words = (...lines: string[]): ReadonlySet<string> => new Set(lines.join(' ').split(/\s+/u));

/** Function words: never a highlight. English, Hinglish and Hindi. */
export const STOP_WORDS = words(
  'a an the of to in on at for from with by and or but nor so as if than that this these those',
  "my your his her its our their is are was were be been am i'm it's we're you're they're i you",
  'we he she they not no very just it there here what when where who how why which do does did',
  'have has had will would can could should may might must also then now about into over under',
  'up down out off again more most some any all each every me him them us',
  'ka ki ke ko se mein me par aur ya hai hain tha thi the ek yeh ye woh wo kya nahi toh bhi hi',
  'का की के को से में पर और या है हैं था थी थे एक यह ये वो वह क्या नहीं तो भी ही मैं हम आप',
);

/** Fillers that stay when kept: never a highlight, whatever the transcript marks. */
export const FILLER_WORDS = words(
  'um umm uh uhh er erm ah hmm mm like yeah okay ok right well so basically actually literally',
  'matlab haan accha acha arre अं उम हम्म मतलब हाँ अच्छा',
);

/** Counted things said as words ("dozens", "half"): a weaker number highlight. */
export const COUNT_WORDS = words(
  'two three four five six seven eight nine ten eleven twelve twenty thirty forty fifty sixty',
  'seventy eighty ninety dozen dozens hundred hundreds thousand thousands million millions',
  'billion billions trillion lakh lakhs crore crores half double twice triple zero',
);

/** Words that carry a contrast or a punchline on their own. */
export const CONTRAST_WORDS = words(
  'never nothing nobody none free broke zero always worst best biggest first only wrong secret',
  'impossible banned illegal dead forever',
  'sirf sabse kabhi bilkul सिर्फ सबसे कभी बिल्कुल मुफ्त',
);

/** Capitalised words that are not names. */
export const NOT_NAMES = words(
  "i i'm i'll i've i'd ok okay yes no hi hello hey so and but well now actually maybe",
  'monday tuesday wednesday thursday friday saturday sunday',
);

/** Long words that mean little on their own: never a punchline. */
export const DULL_WORDS = words(
  "that's there's what's actually really basically literally something anything everything",
  'someone anyone everyone thing things saying said going being having doing getting making',
  'because through before after between together another other others always maybe quite',
  'rather though although while where which their there these those people person today',
  'tomorrow yesterday',
);
