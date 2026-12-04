import { computed, reactive, watch } from 'vue'

import { wikimediaApiFetchHeaders } from '@/config'

/**
 * Shared, localStorage-backed state for the saved-items + collections prototype.
 * Module-level so the article page and Special:Saved see the same data.
 *
 * A saved item is a whole article, one section of it, or a single passage
 * (paragraph). Each has a stable `key` so it can be saved, unsaved and filed
 * into collections independently of the article it came from.
 */

export interface Collection {
  id: string
  name: string
  /** Last modified: created, or an item added or removed. Lists sort by this, newest first. */
  updatedAt: number
  /**
   * Extra sample collection: the first content setting it shows at (it shows
   * at the later ones too). Others always show.
   */
  extra?: ContentMix
}

export type SaveKind = 'article' | 'section' | 'passage'

/** What a save entry point hands over — enough to store, show and link back. */
export type SaveTarget =
  | { kind: 'article'; title: string }
  /** `sectionId` is the heading's anchor id (e.g. `Environmental_tolerance`). */
  | {
      kind: 'section'
      title: string
      sectionId: string
      heading: string
      /** First real image inside the section, if any — shown on its Saved card. */
      imageUrl?: string
    }
  /** `excerpt` is the paragraph's plain text; it is also how the passage is found again. */
  | { kind: 'passage'; title: string; excerpt: string; heading?: string }

export type SavedItem = SaveTarget & {
  /**
   * Host of the wiki the item comes from, e.g. `de.wikipedia.org` or
   * `en.wikiquote.org`. Missing = the reader's own wiki (English Wikipedia).
   */
  wiki?: string
  key: string
  savedAt: number
  /** Collection id → time the item was added to it. */
  collections: Record<string, number>
}

export interface ArticleSummary {
  title: string
  description: string
  thumbnailUrl: string | null
}

interface State {
  collections: Collection[]
  items: SavedItem[]
  /** Article the prototype opens on when no `?article=` is given. */
  startArticle: string
  /**
   * First-save onboarding (only when starting from scratch, `?reset`):
   * `waiting` for the first save → `armed` while its save popover is up →
   * `showing` the "Saved" tip on the user menu → `done`. Missing = `done`.
   */
  onboarding?: 'waiting' | 'armed' | 'showing' | 'done'
}

const STORAGE_KEY = 'protowiki:personal-collections:v25'
const PIN_KEY = 'protowiki:personal-collections:pinned:v1'
const COLLECTIONS_VIEW_KEY = 'protowiki:personal-collections:collections-view:v3'
const CONTENT_MIX_KEY = 'protowiki:personal-collections:content-mix:v1'

/**
 * What the Saved page shows, picked from the Prototype menu. Relative to the
 * wiki the reader is on (`ui.homeWiki`), each setting adds to the one before:
 *  - `local`: that wiki's pages only, in every default collection
 *  - `languages`: plus other-language pages, and an extra Japanese collection
 *  - `projects`: pages from every wiki, plus an extra Wikiquote collection
 */
export type ContentMix = 'local' | 'languages' | 'projects'
const CONTENT_MIXES: ContentMix[] = ['local', 'languages', 'projects']

// --- Wikis ----------------------------------------------------------------------

/** Items without a `wiki` come from English Wikipedia. */
export const DEFAULT_WIKI = 'en.wikipedia.org'

export function wikiOf(item: { wiki?: string }): string {
  return item.wiki ?? DEFAULT_WIKI
}

/** Projects with one wiki per language (`<lang>.<project>.org`). */
const LANGUAGE_PROJECTS: Record<string, string> = {
  wikipedia: 'Wikipedia',
  wikiquote: 'Wikiquote',
  wikisource: 'Wikisource',
  wikivoyage: 'Wikivoyage',
  wikibooks: 'Wikibooks',
  wiktionary: 'Wiktionary',
}

/** Multilingual projects: one wiki for every language. */
const SINGLE_WIKI_PROJECTS: Record<string, string> = {
  'commons.wikimedia.org': 'Wikimedia Commons',
  'species.wikimedia.org': 'Wikispecies',
  'www.wikidata.org': 'Wikidata',
}

/** English names for language editions used in the sample data. */
const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  ja: 'Japanese',
}

/** A wiki's project (`wikipedia`, `commons.wikimedia.org`…) and language, if it has one. */
export function parseWiki(host: string): { project: string; projectName: string; lang?: string } {
  if (SINGLE_WIKI_PROJECTS[host]) return { project: host, projectName: SINGLE_WIKI_PROJECTS[host] }
  const [lang, project] = host.split('.')
  return { project, projectName: LANGUAGE_PROJECTS[project] ?? project, lang }
}

/** Wikis the reader can be "on", from the Prototype menu, with their Vector logos. */
export interface HomeWiki {
  host: string
  name: string
  logo: {
    icon: string
    wordmark: string
    /** Wordmark size in px at the desktop header's scale. */
    wordmarkSize: [number, number]
    tagline?: string
    taglineSize?: [number, number]
    /** Logo text, for the link's accessible name. */
    alt: string
  }
}

function logo(
  host: string,
  l: Omit<HomeWiki['logo'], 'icon' | 'wordmark' | 'tagline'> & {
    icon: string
    wordmark: string
    tagline?: string
  },
): HomeWiki['logo'] {
  const base = `https://${host}/static/images`
  return {
    ...l,
    icon: `${base}/icons/${l.icon}`,
    wordmark: `${base}/mobile/copyright/${l.wordmark}`,
    tagline: l.tagline && `${base}/mobile/copyright/${l.tagline}`,
  }
}

/** Logo files and sizes as the wiki's own Vector 2022 header uses them. */
export const HOME_WIKIS: HomeWiki[] = [
  {
    host: 'en.wikipedia.org',
    name: 'English Wikipedia',
    logo: logo('en.wikipedia.org', {
      alt: 'Wikipedia: The Free Encyclopedia',
      icon: 'enwiki-25.svg',
      wordmark: 'wikipedia-wordmark-en-25.svg',
      wordmarkSize: [140, 22],
      tagline: 'wikipedia-tagline-en-25.svg',
      taglineSize: [140, 11],
    }),
  },
]

/** Where an item comes from, relative to the wiki the reader is on. */
export type WikiScope = 'local' | 'language' | 'project'

/** Content language of a wiki; multilingual ones (Commons, Wikispecies) have none. */
function langOf(host: string): string | undefined {
  return parseWiki(host).lang
}

/**
 * - `local`: the wiki the reader is on
 * - `language`: the same project in another language (German Wikipedia, when
 *   on English Wikipedia). Commons has no language editions, so there it means
 *   any page in a language other than English.
 * - `project`: any other project (Wikiquote, Commons…), whatever its language
 */
export function scopeOf(item: { wiki?: string }, home: string = ui.homeWiki): WikiScope {
  const wiki = wikiOf(item)
  if (wiki === home) return 'local'
  const lang = langOf(wiki)
  if (!langOf(home)) return lang && lang !== 'en' ? 'language' : 'project'
  return parseWiki(wiki).project === parseWiki(home).project ? 'language' : 'project'
}

/**
 * How to label an item's wiki on its card ("Japanese Wikipedia", "English Wikiquote"),
 * or `null` for the wiki the reader is on. `lang` is the content language,
 * for the `lang` attribute on its title.
 */
export function sourceOf(item: { wiki?: string }): { label: string; lang?: string } | null {
  const scope = scopeOf(item)
  if (scope === 'local') return null
  const { projectName, lang } = parseWiki(wikiOf(item))
  // Always name the edition's language ("English Wikiquote", "Japanese Wikipedia").
  // Commons, Wikispecies and Wikidata have no language edition, so just the project.
  const label = lang ? `${LANGUAGE_NAMES[lang] ?? lang} ${projectName}` : projectName
  return { label, lang }
}

/** Page title without a Commons namespace (`Category:`, `File:`) or file extension, for display. */
export function displayTitle(item: { wiki?: string; title: string }): string {
  if (wikiOf(item) !== 'commons.wikimedia.org') return item.title
  return item.title.replace(/^(Category|File):/, '').replace(/\.(jpe?g|png|svg|gif|tiff?)$/i, '')
}

/**
 * Saved page navigation on desktop, picked from the Prototype menu (phones
 * always use All items / Collections tabs):
 *  - `collections-page` (default, "Dedicated collection page"): All items /
 *    Collections tabs, as on phones; the Collections tab lists each collection.
 *  - `tabs` ("Side menu"): All items tab + Collections dropdown, which can
 *    move to the side.
 */
export type SavedNav = 'tabs' | 'collections-page'

/**
 * Desktop Collections tab layout: `expanded` = tiles previewing each
 * collection's items; `compact` = the phone-style list. Phones are always compact.
 */
export type CollectionsView = 'expanded' | 'compact'

/** Prototype routes (under the site base). Article pages take `?title=`. */
export const ARTICLE_PATH = '/article'
export const SAVED_PATH = '/saved'

/** Opening article per starting point: pre-filled collections vs none yet (`?reset`). */
const START_ARTICLE = { withCollections: 'Blue-gray tanager', empty: 'Resplendent quetzal' }

export function normalizeTitle(title: string): string {
  return title.replace(/_/g, ' ').trim()
}

/** Short, stable hash of a passage's opening text — keeps passage keys compact. */
function hashText(text: string): string {
  const s = text.replace(/\s+/g, ' ').trim().slice(0, 160)
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

/** Other wikis' items are prefixed with their host: `de.wikipedia.org:Fliegenpilz`. */
export function keyOf(target: SaveTarget & { wiki?: string }): string {
  const title = normalizeTitle(target.title)
  if (wikiOf(target) !== DEFAULT_WIKI) return `${target.wiki}:${title}`
  if (target.kind === 'section') return `${title}#${target.sectionId}`
  if (target.kind === 'passage') return `${title}¶${hashText(target.excerpt)}`
  return title
}

/** Human label used in the popover heading and confirmations. */
export function labelOf(target: SaveTarget): string {
  if (target.kind === 'section') return `“${target.heading}” section`
  if (target.kind === 'passage') return `Passage from ${normalizeTitle(target.title)}`
  return normalizeTitle(target.title)
}

/**
 * The real page for an item (opens there, in a new tab), or `null` when it
 * opens in the prototype: English Wikipedia articles, while on English Wikipedia.
 */
export function externalUrlOf(item: SavedItem): string | null {
  if (wikiOf(item) === DEFAULT_WIKI && ui.homeWiki === DEFAULT_WIKI) return null
  return `https://${wikiOf(item)}/wiki/${encodeURIComponent(item.title.replace(/ /g, '_'))}`
}

/** Where a saved English Wikipedia item opens in the prototype. */
export function linkOf(item: SavedItem) {
  const query: Record<string, string> = { title: item.title }
  if (item.kind === 'section') query.section = item.sectionId
  if (item.kind === 'passage') query.passage = item.key.split('¶')[1]
  return { path: ARTICLE_PATH, query }
}

// --- Seed data ------------------------------------------------------------------

/**
 * Most recent first. Articles only: sections and passages appear on the Saved
 * page once they're saved during the demo. Two birds lead, then a mix of topics
 * with birds sprinkled through, so All items doesn't open as a wall of birds.
 */
type SeedTarget = SaveTarget & { wiki?: string }

/**
 * Pages from wikis other than English Wikipedia, mixed in among its articles.
 * Which show depends on the wiki the reader is on and the content setting
 * (see `ContentMix`); every wiki in `HOME_WIKIS` has a few of its own.
 */
const FROM_OTHER_WIKIS = {
  benitengutake: { kind: 'article', wiki: 'ja.wikipedia.org', title: 'ベニテングタケ' },
  hokutoShichisei: { kind: 'article', wiki: 'ja.wikipedia.org', title: '北斗七星' },
  speciesAmanita: { kind: 'article', wiki: 'species.wikimedia.org', title: 'Amanita muscaria' },
  speciesToucan: { kind: 'article', wiki: 'species.wikimedia.org', title: 'Ramphastos sulfuratus' },
  quoteSagan: { kind: 'article', wiki: 'en.wikiquote.org', title: 'Carl Sagan' },
  commonsCrux: {
    kind: 'article',
    wiki: 'commons.wikimedia.org',
    title: 'Category:Crux (constellation)',
  },
  sourceOrigin: {
    kind: 'article',
    wiki: 'en.wikisource.org',
    title: 'On the Origin of Species (1859)',
  },
  quoteTrees: { kind: 'article', wiki: 'en.wikiquote.org', title: 'Trees' },
  quoteBirds: { kind: 'article', wiki: 'en.wikiquote.org', title: 'Birds' },
  quoteDarwin: { kind: 'article', wiki: 'en.wikiquote.org', title: 'Charles Darwin' },
  speciesMacaw: { kind: 'article', wiki: 'species.wikimedia.org', title: 'Ara macao' },
  speciesQuetzal: { kind: 'article', wiki: 'species.wikimedia.org', title: 'Pharomachrus mocinno' },
  speciesChanterelle: {
    kind: 'article',
    wiki: 'species.wikimedia.org',
    title: 'Cantharellus cibarius',
  },
  speciesOtter: { kind: 'article', wiki: 'species.wikimedia.org', title: 'Enhydra lutris' },
  speciesGeospiza: { kind: 'article', wiki: 'species.wikimedia.org', title: 'Geospiza' },
  commonsGoldenRecord: {
    kind: 'article',
    wiki: 'commons.wikimedia.org',
    title: 'Category:Voyager Golden Record',
  },
  commonsDarwin: {
    kind: 'article',
    wiki: 'commons.wikimedia.org',
    title: 'Category:Charles Darwin',
  },
  voyageGalapagos: { kind: 'article', wiki: 'en.wikivoyage.org', title: 'Galapagos Islands' },
  commonsGoose: {
    kind: 'article',
    wiki: 'commons.wikimedia.org',
    title: 'Category:Branta canadensis',
  },
  kanadagan: { kind: 'article', wiki: 'ja.wikipedia.org', title: 'カナダガン' },
  commonsForests: { kind: 'article', wiki: 'commons.wikimedia.org', title: 'Category:Forests' },
  commonsMycorrhiza: {
    kind: 'article',
    wiki: 'commons.wikimedia.org',
    title: 'Category:Mycorrhiza',
  },
  kinkon: { kind: 'article', wiki: 'ja.wikipedia.org', title: '菌根' },
  // No lead image, like many real pages.
  genseirin: { kind: 'article', wiki: 'ja.wikipedia.org', title: '原生林' },
  matsunokihiwa: { kind: 'article', wiki: 'ja.wikipedia.org', title: 'マツノキヒワ' },
  segurokamome: { kind: 'article', wiki: 'ja.wikipedia.org', title: 'セグロカモメ' },
  rinkan: { kind: 'article', wiki: 'ja.wikipedia.org', title: '林冠' },
  rinsho: { kind: 'article', wiki: 'ja.wikipedia.org', title: '林床' },
  tsumebakei: { kind: 'article', wiki: 'ja.wikipedia.org', title: 'ツメバケイ' },
  ougiwashi: { kind: 'article', wiki: 'ja.wikipedia.org', title: 'オウギワシ' },
  sumireKongouInko: { kind: 'article', wiki: 'ja.wikipedia.org', title: 'スミレコンゴウインコ' },
  laikaJa: { kind: 'article', wiki: 'ja.wikipedia.org', title: 'ライカ (犬)' },
  dollyJa: { kind: 'article', wiki: 'ja.wikipedia.org', title: 'ドリー (羊)' },
  amanogawa: { kind: 'article', wiki: 'ja.wikipedia.org', title: '天の川' },
  perseids: { kind: 'article', wiki: 'ja.wikipedia.org', title: 'ペルセウス座流星群' },
  denpaBoenkyo: { kind: 'article', wiki: 'ja.wikipedia.org', title: '電波望遠鏡' },
  chikyuNoDe: { kind: 'article', wiki: 'ja.wikipedia.org', title: '地球の出' },
  yamabushitake: { kind: 'article', wiki: 'ja.wikipedia.org', title: 'ヤマブシタケ' },
  kinokoPage: { kind: 'article', wiki: 'ja.wikipedia.org', title: 'キノコ' },
  // Japanese editions of other projects.
  jaQuoteBirds: { kind: 'article', wiki: 'ja.wikiquote.org', title: '鳥' },
  jaQuoteForest: { kind: 'article', wiki: 'ja.wikiquote.org', title: '森' },
  jaVoyageCostaRica: { kind: 'article', wiki: 'ja.wikivoyage.org', title: 'コスタリカ' },
  jaQuoteDogs: { kind: 'article', wiki: 'ja.wikiquote.org', title: '犬' },
  jaQuoteStars: { kind: 'article', wiki: 'ja.wikiquote.org', title: '星' },
  jaQuoteSpace: { kind: 'article', wiki: 'ja.wikiquote.org', title: '宇宙' },
  quoteMushroom: { kind: 'article', wiki: 'en.wikiquote.org', title: 'Mushroom' },
  shiitake: { kind: 'article', wiki: 'ja.wikipedia.org', title: 'シイタケ' },
  matsutake: { kind: 'article', wiki: 'ja.wikipedia.org', title: 'マツタケ' },
  enokitake: { kind: 'article', wiki: 'ja.wikipedia.org', title: 'エノキタケ' },
  chukenHachiko: { kind: 'article', wiki: 'ja.wikipedia.org', title: '忠犬ハチ公' },
  voyagerKeikaku: { kind: 'article', wiki: 'ja.wikipedia.org', title: 'ボイジャー計画' },
  quoteCasablanca: { kind: 'article', wiki: 'en.wikiquote.org', title: 'Casablanca (film)' },
  quoteWizardOfOz: {
    kind: 'article',
    wiki: 'en.wikiquote.org',
    title: 'The Wizard of Oz (1939 film)',
  },
  quoteStarWars: { kind: 'article', wiki: 'en.wikiquote.org', title: 'Star Wars (film)' },
  quoteGodfather: { kind: 'article', wiki: 'en.wikiquote.org', title: 'The Godfather' },
  quoteBackToTheFuture: { kind: 'article', wiki: 'en.wikiquote.org', title: 'Back to the Future' },
  quoteJaws: { kind: 'article', wiki: 'en.wikiquote.org', title: 'Jaws (film)' },
  kongouInko: { kind: 'article', wiki: 'ja.wikipedia.org', title: 'コンゴウインコ' },
} satisfies Record<string, SeedTarget>
const OTHER = FROM_OTHER_WIKIS
const k = (t: SeedTarget) => keyOf(t)

const SEED_TARGETS: SeedTarget[] = [
  { kind: 'article', title: 'Clay-colored thrush' },
  OTHER.speciesQuetzal,
  { kind: 'article', title: 'Black-bellied whistling duck' },
  OTHER.quoteCasablanca,
  { kind: 'article', title: 'Wombat' },
  OTHER.quoteTrees,
  OTHER.quoteSagan,
  OTHER.chikyuNoDe,
  OTHER.quoteWizardOfOz,
  OTHER.commonsGoldenRecord,
  { kind: 'article', title: 'Amanita muscaria' },
  OTHER.benitengutake,
  OTHER.matsunokihiwa,
  { kind: 'article', title: 'Life list' },
  OTHER.quoteBirds,
  { kind: 'article', title: 'Voyager Golden Record' },
  OTHER.commonsCrux,
  { kind: 'article', title: 'Tardigrade' },
  OTHER.speciesMacaw,
  { kind: 'article', title: 'Old-growth forest' },
  OTHER.quoteStarWars,
  OTHER.commonsForests,
  { kind: 'article', title: 'Superb fairywren' },
  OTHER.voyageGalapagos,
  { kind: 'article', title: 'Ursa Major' },
  OTHER.speciesAmanita,
  OTHER.laikaJa,
  OTHER.hokutoShichisei,
  { kind: 'article', title: 'Sea otter' },
  OTHER.quoteGodfather,
  OTHER.speciesOtter,
  { kind: 'article', title: 'Canada goose' },
  OTHER.commonsGoose,
  OTHER.kanadagan,
  { kind: 'article', title: 'Trans-Neptunian object' },
  { kind: 'article', title: 'Mycorrhizal network' },
  { kind: 'article', title: 'Hachikō' },
  OTHER.chukenHachiko,
  { kind: 'article', title: 'Keel-billed toucan' },
  OTHER.speciesToucan,
  { kind: 'article', title: 'World Turtle' },
  OTHER.speciesChanterelle,
  { kind: 'article', title: 'Fennec fox' },
  { kind: 'article', title: 'Voynich manuscript' },
  OTHER.quoteDarwin,
  OTHER.tsumebakei,
  { kind: 'article', title: 'Big year' },
  OTHER.quoteBackToTheFuture,
  OTHER.sourceOrigin,
  { kind: 'article', title: 'Cassiopeia (constellation)' },
  OTHER.rinkan,
  { kind: 'article', title: 'Oryctolagus' },
  OTHER.ougiwashi,
  OTHER.denpaBoenkyo,
  OTHER.commonsDarwin,
  OTHER.speciesGeospiza,
  { kind: 'article', title: 'Mycelium' },
  OTHER.commonsMycorrhiza,
  OTHER.kinkon,
  OTHER.genseirin,
  OTHER.dollyJa,
  { kind: 'article', title: 'Andean cock-of-the-rock' },
  OTHER.rinsho,
  { kind: 'article', title: 'Voyager program' },
  OTHER.voyagerKeikaku,
  { kind: 'article', title: 'Quokka' },
  OTHER.quoteJaws,
  { kind: 'article', title: 'Toco toucan' },
  OTHER.amanogawa,
  { kind: 'article', title: 'Mpemba effect' },
  OTHER.yamabushitake,
  OTHER.kinokoPage,
  OTHER.jaQuoteBirds,
  OTHER.jaQuoteForest,
  OTHER.jaVoyageCostaRica,
  OTHER.jaQuoteDogs,
  OTHER.jaQuoteStars,
  OTHER.jaQuoteSpace,
  OTHER.quoteMushroom,
  OTHER.shiitake,
  OTHER.matsutake,
  OTHER.enokitake,
  OTHER.sumireKongouInko,
  { kind: 'article', title: 'Temperate rainforest' },
  { kind: 'article', title: 'Interstellar communication' },
  { kind: 'article', title: 'Pygmy marmoset' },
  OTHER.segurokamome,
  { kind: 'article', title: 'Koko (gorilla)' },
  OTHER.perseids,
  { kind: 'article', title: 'Star hopping' },
  { kind: 'article', title: 'Paul the Octopus' },
  { kind: 'article', title: 'Scarlet macaw' },
  OTHER.kongouInko,
  { kind: 'article', title: 'Cantharellus cibarius' },
  { kind: 'article', title: 'Common myna' },
  { kind: 'article', title: 'Violet sabrewing' },
]

/**
 * Pre-filled collections; entries are saved-item keys (an article key is its
 * title). The default ones hold pages from every wiki, so each shows on every
 * wiki and setting, with whichever of its pages that setting includes. The two
 * `extra` ones show only when the setting includes their pages.
 */
const SEED_COLLECTIONS: (Omit<Collection, 'updatedAt'> & { keys: string[] })[] = [
  // Extras first, so they sit at the top of the list when they show.
  // Japanese pages only: shows with other languages.
  {
    id: 'kinoko',
    name: 'きのこ',
    extra: 'languages',
    keys: [k(OTHER.shiitake), k(OTHER.matsutake), k(OTHER.enokitake)],
  },
  // Wikiquote pages only: shows with other projects.
  {
    id: 'famous-movie-quotes',
    name: 'Famous movie quotes',
    extra: 'projects',
    keys: [
      k(OTHER.quoteCasablanca),
      k(OTHER.quoteWizardOfOz),
      k(OTHER.quoteStarWars),
      k(OTHER.quoteGodfather),
      k(OTHER.quoteBackToTheFuture),
      k(OTHER.quoteJaws),
    ],
  },
  {
    id: 'my-nemesis-birds-list',
    name: 'My nemesis birds list',
    keys: [
      'Canada goose',
      k(OTHER.segurokamome),
      'Common myna',
      k(OTHER.matsunokihiwa),
      'Life list',
      k(OTHER.commonsGoose),
      k(OTHER.kanadagan),
      k(OTHER.jaQuoteBirds),
    ],
  },
  {
    id: 'forest-ecology',
    name: 'Forest ecology',
    keys: [
      'Old-growth forest',
      'Mycorrhizal network',
      k(OTHER.rinkan),
      k(OTHER.rinsho),
      'Temperate rainforest',
      'Mycelium',
      k(OTHER.quoteTrees),
      k(OTHER.commonsForests),
      k(OTHER.commonsMycorrhiza),
      k(OTHER.kinkon),
      k(OTHER.genseirin),
      k(OTHER.jaQuoteForest),
    ],
  },
  {
    id: 'birds-costa-rica',
    name: 'Neotropical birds',
    keys: [
      'Keel-billed toucan',
      'Scarlet macaw',
      'Violet sabrewing',
      'Clay-colored thrush',
      k(OTHER.tsumebakei),
      'Big year',
      k(OTHER.ougiwashi),
      'Andean cock-of-the-rock',
      'Toco toucan',
      k(OTHER.sumireKongouInko),
      k(OTHER.speciesToucan),
      k(OTHER.speciesMacaw),
      k(OTHER.speciesQuetzal),
      k(OTHER.quoteBirds),
      k(OTHER.kongouInko),
      k(OTHER.jaVoyageCostaRica),
    ],
  },
  {
    id: 'animals-who-made-history',
    name: 'Animals who made history',
    keys: [
      k(OTHER.laikaJa),
      'Hachikō',
      k(OTHER.dollyJa),
      'Koko (gorilla)',
      'Paul the Octopus',
      k(OTHER.chukenHachiko),
      k(OTHER.jaQuoteDogs),
    ],
  },
  {
    id: 'stargazing',
    name: 'Stargazing',
    keys: [
      'Ursa Major',
      'Cassiopeia (constellation)',
      k(OTHER.amanogawa),
      k(OTHER.perseids),
      'Star hopping',
      k(OTHER.hokutoShichisei),
      k(OTHER.commonsCrux),
      k(OTHER.jaQuoteStars),
    ],
  },
  {
    id: 'hello-from-earth',
    name: 'Hello from Earth',
    keys: [
      'Voyager Golden Record',
      'Voyager program',
      'Interstellar communication',
      k(OTHER.denpaBoenkyo),
      k(OTHER.chikyuNoDe),
      'Trans-Neptunian object',
      k(OTHER.voyagerKeikaku),
      k(OTHER.quoteSagan),
      k(OTHER.commonsGoldenRecord),
      k(OTHER.jaQuoteSpace),
    ],
  },
  {
    id: 'fungi-school-project',
    name: 'Fungi project',
    keys: [
      'Amanita muscaria',
      'Mycelium',
      k(OTHER.yamabushitake),
      'Cantharellus cibarius',
      k(OTHER.benitengutake),
      k(OTHER.kinokoPage),
      k(OTHER.speciesAmanita),
      k(OTHER.speciesChanterelle),
      k(OTHER.quoteMushroom),
    ],
  },
]

/**
 * Starting point: plenty already saved. `withCollections: false` starts from
 * scratch — nothing saved, no collections — with the first-save onboarding.
 */
function seedState(withCollections = true): State {
  if (!withCollections) {
    return { startArticle: START_ARTICLE.empty, collections: [], items: [], onboarding: 'waiting' }
  }
  const now = Date.now()
  const collections = SEED_COLLECTIONS
  return {
    startArticle: START_ARTICLE.withCollections,
    onboarding: 'done',
    // No real history for the samples: keep their listed order as "last modified".
    collections: collections.map(({ id, name, extra }, i) => ({
      id,
      name,
      extra,
      updatedAt: now - i * 60_000,
    })),
    items: SEED_TARGETS.map((target, i) => {
      const key = keyOf(target)
      const savedAt = now - (i + 1) * 3_600_000
      return {
        ...target,
        key,
        savedAt,
        collections: Object.fromEntries(
          collections.filter((c) => c.keys.includes(key)).map((c) => [c.id, savedAt]),
        ),
      }
    }),
  }
}

// --- Persistence ------------------------------------------------------------------

function readStorage<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function writeStorage(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Private mode / quota — in-memory state still works.
  }
}

function isState(value: unknown): value is State {
  const v = value as State
  return (
    !!v &&
    Array.isArray(v.collections) &&
    Array.isArray(v.items) &&
    typeof v.startArticle === 'string'
  )
}

/**
 * Starting point for this page load:
 *  - bare `/saved` (the prototype's starting page) → the sample collections
 *  - anything else → carry on with what's stored
 */
function initialState(): State {
  const bare =
    window.location.pathname.replace(/\/$/, '').endsWith(SAVED_PATH) && !window.location.search
  if (bare) return seedState(true)
  const stored = readStorage<State>(STORAGE_KEY)
  if (!isState(stored)) return seedState()
  // Saved before collections tracked "last modified": keep their current order.
  const now = Date.now()
  stored.collections.forEach((c, i) => (c.updatedAt ??= now - i * 60_000))
  return stored
}

const state = reactive<State>(initialState())
const ui = reactive({
  pinned: readStorage<boolean>(PIN_KEY) === true,
  /** Always the dedicated collection page now; the Prototype menu no longer offers a choice. */
  nav: 'collections-page' as SavedNav,
  /** Desktop Collections tab layout, from its Expanded / Compact toggle (compact by default). */
  collectionsView: (readStorage<CollectionsView>(COLLECTIONS_VIEW_KEY) === 'expanded'
    ? 'expanded'
    : 'compact') as CollectionsView,
  /** Which wikis' items the Saved page shows, from the Prototype menu (local only by default). */
  /** The wiki the reader is on: always English Wikipedia (the logic works for any wiki). */
  homeWiki: DEFAULT_WIKI as string,
  contentMix: (CONTENT_MIXES.includes(readStorage<ContentMix>(CONTENT_MIX_KEY)!)
    ? readStorage<ContentMix>(CONTENT_MIX_KEY)
    : 'local') as ContentMix,
})

/** Whether an item shows under the current content setting. */
/**
 * Whether an item shows under the current content setting: this wiki's only;
 * plus other languages; or, with other projects, everything.
 */
function isVisible(item: SavedItem): boolean {
  const scope = scopeOf(item)
  if (scope === 'local' || ui.contentMix === 'projects') return true
  return scope === 'language' && ui.contentMix === 'languages'
}

const MIX_ORDER: ContentMix[] = ['local', 'languages', 'projects']

/** Whether a collection shows: always, unless it's an `extra` for a later setting. */
function collectionShows(c: Collection): boolean {
  return !c.extra || MIX_ORDER.indexOf(ui.contentMix) >= MIX_ORDER.indexOf(c.extra)
}

// Persist straight away too, so a fresh starting point survives a refresh
// even before anything is saved.
writeStorage(STORAGE_KEY, state)
watch(state, () => writeStorage(STORAGE_KEY, state), { deep: true })
watch(
  () => ui.pinned,
  (pinned) => writeStorage(PIN_KEY, pinned),
)
watch(
  () => ui.collectionsView,
  (view) => writeStorage(COLLECTIONS_VIEW_KEY, view),
)
watch(
  () => ui.contentMix,
  (mix) => writeStorage(CONTENT_MIX_KEY, mix),
)

function slugify(name: string): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'collection'
  let slug = base
  let n = 2
  while (state.collections.some((c) => c.id === slug)) slug = `${base}-${n++}`
  return slug
}

// --- Article summaries (live REST, cached) -----------------------------------

const summaries = reactive<Record<string, ArticleSummary | null>>({})
const inflight = new Map<string, Promise<void>>()

/** Cache key: the title alone on the reader's own wiki, else `host:title`. */
function summaryKey(title: string, wiki?: string): string {
  return wiki && wiki !== DEFAULT_WIKI ? `${wiki}:${title}` : title
}

function loadSummary(title: string, wiki = DEFAULT_WIKI): void {
  const cacheKey = summaryKey(title, wiki)
  if (cacheKey in summaries || inflight.has(cacheKey)) return
  const p = fetch(
    `https://${wiki}/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`,
    { headers: wikimediaApiFetchHeaders('personal-collections') },
  )
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      summaries[cacheKey] = data
        ? {
            title: data.title ?? title,
            description: data.description ?? '',
            thumbnailUrl: data.thumbnail?.source ?? null,
          }
        : { title, description: '', thumbnailUrl: null }
    })
    .catch(() => {
      summaries[cacheKey] = { title, description: '', thumbnailUrl: null }
    })
    .finally(() => inflight.delete(cacheKey))
  inflight.set(cacheKey, p)
}

// --- Public API ---------------------------------------------------------------

export function useCollections() {
  /** Last modified first. */
  /** Collections the current settings show, last modified first. */
  const collections = computed(() =>
    state.collections.filter(collectionShows).sort((a, b) => b.updatedAt - a.updatedAt),
  )

  /** Mark collections as just modified (moves them to the top of every list). */
  function touch(...collectionIds: string[]): void {
    const now = Date.now()
    for (const c of state.collections) if (collectionIds.includes(c.id)) c.updatedAt = now
  }
  /** Newest first, limited to the wikis the content setting includes. */
  const items = computed(() => state.items.filter(isVisible).sort((a, b) => b.savedAt - a.savedAt))

  function getItem(key: string): SavedItem | undefined {
    return state.items.find((i) => i.key === key)
  }

  function isSaved(key: string): boolean {
    return !!getItem(key)
  }

  function save(target: SaveTarget): SavedItem {
    const key = keyOf(target)
    const existing = getItem(key)
    if (existing) return existing
    const item = {
      ...target,
      title: normalizeTitle(target.title),
      key,
      savedAt: Date.now(),
      collections: {},
    } as SavedItem
    state.items.push(item)
    return getItem(key)!
  }

  function unsave(key: string): void {
    // Unsaving also takes the item out of every collection it was in.
    touch(...Object.keys(getItem(key)?.collections ?? {}))
    state.items = state.items.filter((i) => i.key !== key)
  }

  function isInCollection(key: string, collectionId: string): boolean {
    return !!getItem(key)?.collections[collectionId]
  }

  function addToCollection(target: SaveTarget, collectionId: string): void {
    save(target).collections[collectionId] = Date.now()
    touch(collectionId)
  }

  function removeFromCollection(key: string, collectionId: string): void {
    const item = getItem(key)
    if (!item?.collections[collectionId]) return
    delete item.collections[collectionId]
    touch(collectionId)
  }

  function findCollection(id: string | null | undefined): Collection | undefined {
    return id ? state.collections.find((c) => c.id === id) : undefined
  }

  function nameTaken(name: string): boolean {
    const n = name.trim().toLowerCase()
    return state.collections.some((c) => c.name.toLowerCase() === n)
  }

  function createCollection(name: string): Collection {
    // Just modified, so a new collection shows at the top of every list.
    const collection: Collection = { id: slugify(name), name: name.trim(), updatedAt: Date.now() }
    state.collections.unshift(collection)
    return collection
  }

  /** Items in a collection, most recently added first; all items when `collectionId` is empty. */
  function itemsIn(collectionId?: string | null): SavedItem[] {
    if (!collectionId) return items.value
    return state.items
      .filter((i) => i.collections[collectionId] && isVisible(i))
      .sort((a, b) => b.collections[collectionId] - a.collections[collectionId])
  }

  /** Saved passage on an article whose key ends in `hash` (from a `?passage=` link). */
  function findPassage(title: string, hash: string): SavedItem | undefined {
    return getItem(`${normalizeTitle(title)}¶${hash}`)
  }

  const startArticle = computed(() => state.startArticle)

  /** First-save onboarding step (see `State.onboarding`). */
  const onboarding = computed({
    get: () => state.onboarding ?? 'done',
    set: (step) => (state.onboarding = step),
  })

  /** Live summary of a page on `wiki` (the reader's own wiki when omitted). */
  function summary(title: string, wiki?: string): ArticleSummary | null | undefined {
    loadSummary(title, wiki)
    return summaries[summaryKey(title, wiki)]
  }

  /** Back to a starting point — pre-filled (bare URL) or from scratch (`?reset`). */
  function resetDemo(withCollections = true): void {
    Object.assign(state, seedState(withCollections))
  }

  return {
    collections,
    items,
    ui,
    getItem,
    isSaved,
    save,
    unsave,
    isInCollection,
    addToCollection,
    removeFromCollection,
    findCollection,
    nameTaken,
    createCollection,
    itemsIn,
    findPassage,
    summary,
    resetDemo,
    startArticle,
    onboarding,
  }
}
