// Everything listed on /apps, in one place.
//
// Read by src/pages/apps/index.astro (the list) and functions/apps/[[path]].js
// (which serves the games). Plain JS so both can import it.
//
// Entry fields
//   group   heading it sits under; groups show in the order of GROUPS
//   title   link text
//   href    where it opens:
//             /apps/<slug>/...   a game from GitHub Pages (slug must be in REPOS)
//             /apps/<page>       a page built into this site
//             https://...        somewhere else
//           An entry with no href is skipped.
//   blurb   one plain sentence
//   also    optional extra links: [["Label", "href"], ...]
//   drafts  true to show it only on drafts.lloyd.studio (owner mode). Games
//           marked this way are also refused by the proxy on the public site.

export const GROUPS = ['Tools', 'Quick games', 'Learning', 'Strategy', 'Maps and makers', 'Self-hosted'];

// Games are GitHub Pages project sites, served here under /apps/<slug>/.
export const GAME_ORIGIN = 'https://danielslloyd.github.io';

// slug under /apps/ → GitHub repo. Slugs must not collide with the site's own
// /apps pages (pomodoro, flashcards, quiz).
export const REPOS = {
  airbases: 'Airbases',
  argentlionrampant: 'ArgentLionRampant',
  bugtower: 'Bugtower',
  canyon: 'Canyon',
  chesscrawler: 'Chesscrawler',
  drillsword: 'drillsword',
  dynamicpie: 'DynamicPie',
  erosion: 'Erosion',
  geoquiz: 'Geoquiz',
  grahampunchesliam: 'Grahampunchesliam',
  isolines: 'Isolines',
  mapdraw: 'mapdraw',
  mathtower: 'mathtower',
  natac: 'Natac',
  numberquizzer: 'Numberquizzer',
  paterfamilias: 'Paterfamilias',
  pennycheckers: 'PennyCheckers',
  planerts: 'Planerts',
  regiments: 'Regiments',
  sandbox: 'sandbox',
  spaceflier: 'SpaceFlier',
  statecraft: 'Statecraft',
  tycoon: 'Tycoon',
  wordquizzer: 'wordquizzer',
  wormhole: 'Wormhole',
};

export const APPS = [
  // Tools (built into this site)
  { group: 'Tools', title: 'Pomodoro', href: '/apps/pomodoro',
    blurb: 'Schedule grid with optional half-hourly chimes.' },
  { group: 'Tools', title: 'Flash cards', href: '/apps/flashcards',
    blurb: 'Commonplace excerpts and multiple-choice questions.' },
  { group: 'Tools', title: 'Quiz', href: '/apps/quiz',
    blurb: 'Spaced-repetition self-quizzer; decks are JSON files in the repo.' },
  { group: 'Tools', title: 'Dynamic Pie', href: '/apps/dynamicpie/',
    blurb: 'Turn nested data into a sunburst chart.' },

  // Quick games
  { group: 'Quick games', title: 'Bugtower', href: '/apps/bugtower/main.html',
    blurb: 'Drill wells and hold off a bug swarm that routes around its own dead.' },
  { group: 'Quick games', title: 'Graham Throws Veggies at Liam', href: '/apps/grahampunchesliam/BugKillerTD_0_1_9.html',
    blurb: 'Tower defense, with vegetables.' },
  { group: 'Quick games', title: 'Space Flier', href: '/apps/spaceflier/',
    blurb: 'Light space combat in 3D.' },
  { group: 'Quick games', title: 'Canyon Flight', href: '/apps/canyon/index%20(5).html',
    blurb: 'Fly a plane down a 3D canyon.' },
  { group: 'Quick games', title: 'Chess Dungeon Crawler', href: '/apps/chesscrawler/chess_dungeon.html',
    blurb: 'A dungeon crawl where every character moves like a chess piece.' },
  { group: 'Quick games', title: 'Penrose Checkers', href: '/apps/pennycheckers/game.html',
    blurb: 'Checkers on a Penrose tiling.' },
  { group: 'Quick games', title: 'Charged Particle Slalom', href: '/apps/sandbox/Slalom/',
    blurb: 'Place positive and negative charges to steer 100 particles through the gates.' },

  // Learning
  { group: 'Learning', title: 'Numberquizzer', href: '/apps/numberquizzer/',
    blurb: 'Elementary maths, drilled and assessed.' },
  { group: 'Learning', title: 'Wordquizzer', href: '/apps/wordquizzer/',
    blurb: 'Elementary English, drilled and assessed: phonics, spelling, vocabulary and grammar.' },
  { group: 'Learning', title: 'Mathtower', href: '/apps/mathtower/main.html',
    blurb: 'Tower defense where you plot the curves your bombers fly.' },
  { group: 'Learning', title: 'Geoquiz', href: '/apps/geoquiz/',
    blurb: 'Twenty-odd geography quizzes on a 3D globe and regional maps.' },
  { group: 'Learning', title: 'Vocabulary', href: '/apps/sandbox/Vocab/',
    blurb: 'Flashcards and spaced repetition, with difficulty that adapts.' },
  { group: 'Learning', title: 'Drillsword', href: '/apps/drillsword/',
    blurb: 'Read a Bible verse, guess the book, chapter and verse. In English, Greek, Hebrew or Latin.' },

  // Strategy
  { group: 'Strategy', title: 'Wormhole', href: '/apps/wormhole/',
    blurb: 'A minimalist 4X space sim about information, financing, and where you put the shortcuts.' },
  { group: 'Strategy', title: 'Statecraft', href: '/apps/statecraft/',
    blurb: 'Two classic board games of diplomacy and conquest, on any polygon map.' },
  { group: 'Strategy', title: 'Air War', href: '/apps/airbases/',
    blurb: 'Real-time air war on a 3D globe: hold cities, build airbases, bomb the other side.' },
  { group: 'Strategy', title: 'Oil & Gas Tycoon', href: '/apps/tycoon/',
    blurb: 'Find cheap crude, refine it, and ship it to the towns that pay.' },
  { group: 'Strategy', title: 'Roman Dynasty', href: '/apps/paterfamilias/',
    blurb: 'Hot-seat Rome: the first family to produce four emperors in a row wins.' },
  { group: 'Strategy', title: 'Natac', href: '/apps/natac/',
    blurb: 'A Catan-style game on maps of five-, six- and seven-sided tiles.',
    also: [['Blitz', '/apps/natac/blitz.html'], ['War', '/apps/natac/combat.html'], ['Hexwar', '/apps/natac/hexwar/']] },
  { group: 'Strategy', title: 'Regiments', href: '/apps/regiments/v2/',
    blurb: 'Civil War real-time strategy.' },
  { group: 'Strategy', title: 'Space RTS', href: '/apps/planerts/space-rts/',
    blurb: 'Real-time strategy boiled down: steer photons, colonize planets.' },
  { group: 'Strategy', title: 'Hold the High Ground', href: '/apps/isolines/game.html',
    blurb: 'A battle fought over contour-line terrain.' },

  // Maps and makers
  { group: 'Maps and makers', title: 'Argent Lion Rampant', href: '/apps/argentlionrampant/',
    blurb: 'Design coats of arms and flags.' },
  { group: 'Maps and makers', title: 'Fantasy Map Creator', href: '/apps/erosion/FantasyMapCreator.html',
    blurb: 'Grow a fantasy map from eroded terrain.' },
  { group: 'Maps and makers', title: 'Contour Map Creator', href: '/apps/isolines/',
    blurb: 'Make terrain maps drawn in contour lines.' },
  { group: 'Maps and makers', title: 'GeoJSON Map Editor', href: '/apps/mapdraw/',
    blurb: 'Split, group and redraw map regions without breaking their borders.' },
  { group: 'Maps and makers', title: 'Country-Centered Projections', href: '/apps/sandbox/country-map-projections/',
    blurb: 'Put any country at the middle of the world map.' },
  { group: 'Maps and makers', title: 'Fractal Terrain', href: '/apps/sandbox/fractal-terrain-isolines.html',
    blurb: 'Fractal landscapes drawn as contour lines.' },
  { group: 'Maps and makers', title: 'Kaleidoscope Designer', href: '/apps/sandbox/kaleidoscope-designer/',
    blurb: 'Make kaleidoscope, snowflake and mandala patterns to color in.' },
  { group: 'Maps and makers', title: 'Loop Lab', href: '/apps/sandbox/bleuje-playground/',
    blurb: 'Write code on the left, watch a seamless animation loop on the right.' },
  { group: 'Maps and makers', title: 'Loop Breeder', href: '/apps/sandbox/loop-breeder/',
    blurb: 'Keep the animation loops you like and let them have children.' },

  // Self-hosted: run on the home desktop through the workshop (pm2 + tunnel),
  // behind the Access login, so they're only useful in owner mode.
  { group: 'Self-hosted', title: 'Coloring Pages', href: 'https://coloring.lloyd.studio', drafts: true,
    blurb: 'Turn photos, paintings or SVGs into printable coloring pages.' },
  { group: 'Self-hosted', title: 'Pixel Breeder', href: 'https://pixelbreeder.lloyd.studio', drafts: true,
    blurb: 'Generate, pick and breed pixel-art icons on the GPU.' },
  { group: 'Self-hosted', title: 'Rewriter', href: 'https://rewriter.lloyd.studio', drafts: true,
    blurb: 'Rewrite long text in a target voice and style.' },
  { group: 'Self-hosted', title: 'FlexQuizzer', href: 'https://flexquizzer.lloyd.studio', drafts: true,
    blurb: 'Generate quiz content with several language models.' },
  { group: 'Self-hosted', title: 'Photo Archive', href: 'https://photoarchive.lloyd.studio', drafts: true,
    blurb: 'Local photo organiser; originals are only ever read.' },
  { group: 'Self-hosted', title: 'Macroternary', href: 'https://macroternary.lloyd.studio', drafts: true,
    blurb: 'Packaged foods mapped on a per-calorie ternary plot.' },
  { group: 'Self-hosted', title: 'Azimuth', href: 'https://azimuth.lloyd.studio', drafts: true,
    blurb: 'Voice-controlled tactical squad game; you are the drone operator.' },
  { group: 'Self-hosted', title: 'OK Corral', href: 'https://okcorral.lloyd.studio', drafts: true,
    blurb: 'Social deduction played through a phone-shaped window.' },
];

/** Entries to show: drafts-only ones only in owner mode, and only ones with an href. */
export function visibleApps(ownerMode) {
  return APPS.filter((a) => a.href && (ownerMode || !a.drafts));
}

/** The /apps/<slug> a local game href points at, or null. */
export function slugOf(href) {
  const m = /^\/apps\/([^/]+)\//.exec(href || '');
  return m && REPOS[m[1]] ? m[1] : null;
}

/** Game slugs the public site may serve: those linked from a public entry. */
export function publicSlugs() {
  const out = new Set();
  for (const a of APPS) {
    if (a.drafts) continue;
    for (const h of [a.href, ...(a.also || []).map((x) => x[1])]) {
      const s = slugOf(h);
      if (s) out.add(s);
    }
  }
  return out;
}
