/**
 * The curated word → emoji table for emoji pops: English plus common Hinglish (romanised
 * Hindi). Keys are lowercase, without punctuation. Emojis are Unicode code points in the Noto
 * Emoji file naming (`1f525` → `emoji_u1f525.png`). `strong` words are emotional peaks and
 * win over plain topic words when two compete for the same few seconds.
 */
import { peak, row, type EmojiRow } from './emoji-row.js';
import { PEOPLE_ROWS } from './emoji-rows-people.js';
import { THING_ROWS } from './emoji-rows-things.js';

export { glyphOnly, type EmojiRow } from './emoji-row.js';

/** Filler words no row may trigger on; icon search skips them too. */
export const GLUE_WORDS: readonly string[] =
  'the a an is it to of and or but in on at for with this that time work good thing make get go do hi here just like very really so yes'.split(
    ' ',
  );

const CORE_ROWS: readonly EmojiRow[] = [
  peak(
    '1f602',
    'face with tears of joy',
    'laugh laughing lol funny hilarious joke haha hasna hasi mazak mazaak',
  ),
  peak('1f525', 'fire', 'fire lit banger amazing awesome epic kamaal zabardast jhakaas mast'),
  row(
    '1f4b0',
    'money bag',
    'money cash rich salary profit income revenue earn earned earning paisa paise rupee rupees rupaye crore crores lakh lakhs dollars kamai',
  ),
  peak(
    '1f631',
    'face screaming in fear',
    'shock shocked shocking omg unbelievable scary terrifying hairan darr dar',
  ),
  peak('2764', 'red heart', 'love loved loving heart pyaar pyar mohabbat dil'),
  peak('1f92f', 'exploding head', 'mindblowing insane crazy genius pagal wild'),
  row('1f4af', 'hundred points', 'perfect exactly absolutely bilkul 100'),
  row('1f680', 'rocket', 'launch launched rocket skyrocket boost viral scale grow growth'),
  row('1f4c8', 'chart increasing', 'percent increase increased doubled tripled'),
  row('1f3af', 'direct hit', 'goal goals target focus aim lakshya'),
  row(
    '1f4a1',
    'light bulb',
    'idea ideas tip tips trick hack solution solved jugaad realised realized',
  ),
  row('26a0', 'warning', 'warning careful danger dangerous avoid beware galti sambhal savdhan'),
  row('274c', 'cross mark', 'wrong mistake mistakes fail failed failure galat'),
  row('2705', 'check mark button', 'correct done approved sahi success successful'),
  peak(
    '1f62d',
    'loudly crying face',
    'sad cry crying cried pain painful brutal heartbreaking dukh rona dard',
  ),
  peak(
    '1f60d',
    'smiling face with heart-eyes',
    'beautiful gorgeous stunning sundar khoobsurat khubsurat',
  ),
  row('1f914', 'thinking face', 'think wonder confused socho sochiye sawaal sawal kyun kyu'),
  row('1f440', 'eyes', 'watch notice dekho dekhiye peek secret secrets'),
  peak('1f64c', 'raising hands', 'finally celebrate win won yay jeet jeeta'),
  row('1f3c6', 'trophy', 'winner champion champions trophy award'),
  row('23f0', 'alarm clock', 'deadline late hurry jaldi minutes minute hours'),
  row('1f4aa', 'flexed biceps', 'strong strength power powerful mehnat gym fight fighting hustle'),
  row('1f634', 'sleeping face', 'sleep sleeping tired boring bored neend thak thaka'),
  peak(
    '1f389',
    'party popper',
    'party congratulations congrats celebration birthday badhai mubarak',
  ),
  row('1f91d', 'handshake', 'deal partner partnership together team collab saath'),
  row('1f4f1', 'mobile phone', 'phone app apps mobile instagram reels youtube'),
  row(
    '1f9e0',
    'brain',
    'brain smart learn learning study knowledge dimag dimaag padhai homework research',
  ),
  row(
    '1f3ac',
    'clapper board',
    'movie movies film films actor actors cinema scene scenes shoot director',
  ),
  row('1f916', 'robot', 'ai robot robots chatgpt bot bots automation automated'),
  row('1f60e', 'smiling face with sunglasses', 'cool swag boss stylish confident'),
  row(
    '1f4b8',
    'money with wings',
    'spend spent expensive waste wasted loss kharcha mehenga mehnga',
  ),
  row('1f64f', 'folded hands', 'please thanks thank grateful shukriya dhanyavaad dhanyawad'),
  peak('1f605', 'grinning face with sweat', 'oops awkward embarrassing cringe'),
  row('1f6ab', 'prohibited', 'ban banned illegal forbidden permit permission mana'),
  row('1f30d', 'globe showing Europe-Africa', 'world global worldwide duniya country countries'),
  row('26a1', 'high voltage', 'quick quickly instantly instant energy fast faster'),
  peak('1f973', 'partying face', 'excited exciting happy khush maza maja'),
  peak('1f621', 'enraged face', 'angry anger furious hate gussa naraz'),
];

/** Core emotional and topic rows first, then objects and places, then faces and nature. */
export const EMOJI_TABLE: readonly EmojiRow[] = [...CORE_ROWS, ...THING_ROWS, ...PEOPLE_ROWS];

/** Every emoji the table uses: the files the emoji pack holds. */
export function tableEmojis(): string[] {
  return [...new Set(EMOJI_TABLE.map((entry) => entry.emoji))].sort();
}
