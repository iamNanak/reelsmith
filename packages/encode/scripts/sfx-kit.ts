/*
 * The bundled sound-effect kit: real recordings, every one CC0-1.0, taken from the CC0 part of
 * Barty-Bart/motion-graphics (skills/sound-effects/sfx, MIT repo; the sounds themselves are
 * Kenney packs and Freesound CC0 sounds). Each licence was re-checked on its own page on
 * 2026-12-11. generate-assets.ts reads this list; nothing else does.
 */

/** What a sound does in a reel; encode maps each to a level under the voice. */
export type SfxCategory =
  'whoosh' | 'swoosh' | 'impact' | 'pop' | 'riser' | 'ui-click' | 'tick' | 'ding';

export interface KitSound {
  readonly id: string;
  /** Path under the upstream `skills/sound-effects/sfx/` folder. */
  readonly src: string;
  readonly category: SfxCategory;
  readonly title: string;
  readonly author: string;
  readonly pageUrl: string;
}

export const UPSTREAM = {
  repo: 'https://github.com/Barty-Bart/motion-graphics',
  commit: '3d83d987d658601d8a1269eb691622bdcd427335',
  folder: 'skills/sound-effects/sfx',
} as const;

export const CHECKED = '2026-12-11';
export const CC0_URL = 'https://creativecommons.org/publicdomain/zero/1.0/';

const FS = 'https://freesound.org/people';
const KENNEY_UI = 'https://kenney.nl/assets/interface-sounds';
const KENNEY_IMPACT = 'https://kenney.nl/assets/impact-sounds';
const KENNEY_DIGITAL = 'https://kenney.nl/assets/digital-audio';

type Row = readonly [id: string, src: string, title: string, author: string, pageUrl: string];

const rows = (category: SfxCategory, list: readonly Row[]): KitSound[] =>
  list.map(([id, src, title, author, pageUrl]) => ({ id, src, category, title, author, pageUrl }));

export const KIT: readonly KitSound[] = [
  ...rows('whoosh', [
    ['whoosh-1', 'kit/whoosh.ogg', 'Whoosh', 'qubodup', `${FS}/qubodup/sounds/60013/`],
    [
      'whoosh-2',
      'whoosh/fs830856.ogg',
      'whoosh low',
      'MeanRaccoon',
      `${FS}/MeanRaccoon/sounds/830856/`,
    ],
    [
      'whoosh-3',
      'whoosh/fs-127197-fast-simple-chop-5-aif.ogg',
      'fast simple chop 5',
      'dave.des',
      `${FS}/dave.des/sounds/127197/`,
    ],
    [
      'whoosh-4',
      'whoosh/fs-683101-quick-woosh.ogg',
      'quick woosh',
      'florianreichelt',
      `${FS}/florianreichelt/sounds/683101/`,
    ],
    [
      'whoosh-5',
      'whoosh/fs810485.ogg',
      'Analog Bass, Sweeps, and FX-001',
      'CVLTIV8R',
      `${FS}/CVLTIV8R/sounds/810485/`,
    ],
    [
      'whoosh-6',
      'whoosh/fs393811.ogg',
      'Swish Single 4',
      'deleted_user_6479820',
      `${FS}/deleted_user_6479820/sounds/393811/`,
    ],
  ]),
  ...rows('swoosh', [
    [
      'swoosh-1',
      'transition/fs-786514-swoosh-v2.ogg',
      'swoosh_v2',
      'migoreng1',
      `${FS}/migoreng1/sounds/786514/`,
    ],
    [
      'swoosh-2',
      'transition/fs-816262-broomstick-whoosh-3-quiet-okm1.ogg',
      'Broomstick whoosh 3 - Quiet - OKM1',
      'Sadiquecat',
      `${FS}/Sadiquecat/sounds/816262/`,
    ],
    [
      'swoosh-3',
      'transition/fs-702773-swipe-wav.ogg',
      'Swipe',
      'LilMati',
      `${FS}/LilMati/sounds/702773/`,
    ],
    [
      'swoosh-4',
      'transition/kenney-interface-minimize-001.ogg',
      'Interface Sounds: minimize_001',
      'Kenney',
      KENNEY_UI,
    ],
  ]),
  ...rows('impact', [
    [
      'impact-1',
      'kit/impact.ogg',
      'soft_impact3',
      'peoplearehappy',
      `${FS}/peoplearehappy/sounds/841274/`,
    ],
    [
      'impact-2',
      'impact/kenney-impact-impactpunch-heavy-000.ogg',
      'Impact Sounds: impactPunch_heavy_000',
      'Kenney',
      KENNEY_IMPACT,
    ],
    [
      'impact-3',
      'impact/fs524817.ogg',
      'Oil Drum Soft Impact',
      'DeVern',
      `${FS}/DeVern/sounds/524817/`,
    ],
    [
      'impact-4',
      'impact/kenney-impact-impactsoft-heavy-000.ogg',
      'Impact Sounds: impactSoft_heavy_000',
      'Kenney',
      KENNEY_IMPACT,
    ],
    [
      'impact-5',
      'impact/kenney-impact-impactpunch-heavy-001.ogg',
      'Impact Sounds: impactPunch_heavy_001',
      'Kenney',
      KENNEY_IMPACT,
    ],
    [
      'impact-6',
      'impact/kenney-impact-impactsoft-heavy-001.ogg',
      'Impact Sounds: impactSoft_heavy_001',
      'Kenney',
      KENNEY_IMPACT,
    ],
    [
      'impact-7',
      'impact/fs745291.ogg',
      'Ceramic clack / glass hit',
      'SamsterBirdies',
      `${FS}/SamsterBirdies/sounds/745291/`,
    ],
  ]),
  ...rows('pop', [
    ['pop-1', 'kit/pop.ogg', 'POP SFX Neutral', 'ethernel0', `${FS}/ethernel0/sounds/776016/`],
    ['pop-2', 'pop/fs527522.ogg', 'ppop', 'Narjara', `${FS}/Narjara/sounds/527522/`],
    [
      'pop-3',
      'pop/fs-824189-pop-in-sfx.ogg',
      'Pop in sfx',
      'Sadiquecat',
      `${FS}/Sadiquecat/sounds/824189/`,
    ],
    ['pop-4', 'pop/fs202230.ogg', 'Pop sound', 'deraj', `${FS}/deraj/sounds/202230/`],
    ['pop-5', 'pop/fs-447910-plop.ogg', 'Plop!', 'Breviceps', `${FS}/Breviceps/sounds/447910/`],
    ['pop-6', 'pop/fs323738.ogg', 'mouth pop4', 'Reitanna', `${FS}/Reitanna/sounds/323738/`],
    [
      'pop-7',
      'pop/kenney-interface-drop-002.ogg',
      'Interface Sounds: drop_002',
      'Kenney',
      KENNEY_UI,
    ],
  ]),
  ...rows('riser', [
    [
      'riser-1',
      'kit/riser.ogg',
      'Cinematic Riser #3 subtle',
      'BeaconStudio',
      `${FS}/BeaconStudio/sounds/859482/`,
    ],
    [
      'riser-2',
      'riser/fs-685256-riser-sound-effect-short-wav.ogg',
      'Riser sound effect short',
      'syntheffects',
      `${FS}/syntheffects/sounds/685256/`,
    ],
    [
      'riser-3',
      'riser/kenney-digital-phaserup1.ogg',
      'Digital Audio: phaserUp1',
      'Kenney',
      KENNEY_DIGITAL,
    ],
  ]),
  ...rows('ui-click', [
    [
      'click-1',
      'kit/click.ogg',
      'Classic Click',
      'adh.dreaming',
      `${FS}/adh.dreaming/sounds/671105/`,
    ],
    [
      'click-2',
      'click/fs788933.ogg',
      'Mouse_Click_1',
      'Mediasaur',
      `${FS}/Mediasaur/sounds/788933/`,
    ],
    [
      'click-3',
      'click/kenney-interface-click-001.ogg',
      'Interface Sounds: click_001',
      'Kenney',
      KENNEY_UI,
    ],
    [
      'click-4',
      'click/kenney-interface-toggle-001.ogg',
      'Interface Sounds: toggle_001',
      'Kenney',
      KENNEY_UI,
    ],
    [
      'click-5',
      'click/kenney-interface-select-001.ogg',
      'Interface Sounds: select_001',
      'Kenney',
      KENNEY_UI,
    ],
  ]),
  ...rows('tick', [
    ['tick-1', 'kit/tick.ogg', 'Click / Tick', 'Squirrel_404', `${FS}/Squirrel_404/sounds/683048/`],
    [
      'tick-2',
      'tick/fs528561.ogg',
      'Soft UI Button Click',
      'Jummit',
      `${FS}/Jummit/sounds/528561/`,
    ],
    ['tick-3', 'tick/fs384187.ogg', 'Click Tick', 'malle99', `${FS}/malle99/sounds/384187/`],
  ]),
  ...rows('ding', [
    [
      'ding-1',
      'ding/kenney-interface-confirmation-001.ogg',
      'Interface Sounds: confirmation_001',
      'Kenney',
      KENNEY_UI,
    ],
    [
      'ding-2',
      'ding/fs-571513-soft-notifications-bell-ding-d.ogg',
      'Soft-Notifications - Bell - Ding-Dong',
      'LegitCheese',
      `${FS}/LegitCheese/sounds/571513/`,
    ],
    [
      'ding-3',
      'ding/kenney-interface-glass-001.ogg',
      'Interface Sounds: glass_001',
      'Kenney',
      KENNEY_UI,
    ],
    [
      'ding-4',
      'ding/kenney-interface-bong-001.ogg',
      'Interface Sounds: bong_001',
      'Kenney',
      KENNEY_UI,
    ],
  ]),
];

/** The four ids the synthesised kit had; each now names a real sound, so old plans still work. */
export const ALIASES: Readonly<Record<string, string>> = {
  whoosh: 'whoosh-1',
  click: 'click-1',
  pop: 'pop-1',
  ding: 'ding-1',
};
