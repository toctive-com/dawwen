// SPDX-License-Identifier: AGPL-3.0-only
// The English guard of the Franco detector (E2 F2.2 Behavior 2, 03-ai §3.4): the dictionary, the known alphanumerics
// and the English-form patterns. A token the guard accepts is English, never Franco.

/**
 * Common English words. The detector needs it for one decision: a Franco lexicon spelling that is also an English word
 * (`mesh`, `men`, `law`, `tab`, `had`) is weak, so English text that uses it never makes a Franco span alone. It also
 * tells English words with a number (`room7`, `phase2`) from Franco. Lower case.
 */
export const ENGLISH_WORDS: ReadonlySet<string> = new Set(
  `a about above account accounts across act action add address after again against agenda ago ah aha all also am an
  and any app apps april are area art as ask at august away back bad bank bar bard base be beat beet been before begin
  being below best bet better between big bill bit black blue board book both box brand break bring budget bug build
  business but buy by call came can car card care case cash cat center change chat check city class clean clear client
  clients close code cold come company contract cost could country course cover create customer customers cut daily
  data date day days deal dear december deck deliver design desk did do doc does dog done door down draft due during
  each early east easy eh email end english even event every fact fall family far fast february fee feedback few file
  final find fine first fix floor follow food for form free friday from front full fund game gate gay get give go goal
  going good got great green group grow had half hall hand happy hard has hat have he head hello help her here hi high
  him his hold home hot hour house how i idea if in info into invoice invoices is issue it item its january job join
  july june just keep key kid kind know la lama last late launch law lead learn left less let level life like line list
  little live long look lot love low ma made mail main make man march market may me mean meet meeting meetings men
  menu mesh message min minute mobile model monday money month more morning mosh most move much must my name need new
  news next nice night no none north not note notes now number october of off offer office ok okay old on once one only
  open or order orders other our out over page paid part party pay payment people phase phone pick place plan play
  please plus point post price print pro product project put quarter question quick rate read ready real red report
  review right road rod room round run said sale sales same saturday save saw say school sea see sell send september
  set she shop short show side sign site small so some soon sort south space start step still stock stop store story
  street student study sunday supplier support sure table tab take talk task tasks team tell test than thank thanks
  that the their them then there these they thing think this those thursday ticket time to today together tomorrow
  too top total town track trip true tuesday turn two type under unit until up update us use user very visit wait walk
  want was way we web wednesday week well went were west what when where which while who why will win with word work
  world would write year yes yet you your`.split(/\s+/u),
);

/**
 * Words and names that are written with a number (`html5`, `iphone15`): with a number after them they are versions,
 * not Franco (the "versions" form of Behavior 2).
 */
const VERSIONED_NAMES =
  `android arm base bluetooth covid css ecmascript es excel galaxy gpt hdmi html ios ipad ipados
  iphone ipv java macos md note office pixel php ps python sha ubuntu usb utf web wifi win windows xbox`.split(
    /\s+/u,
  );

/** Names with a number that read as English as a whole (`isVersionedName`). */
export const VERSIONED_NAME_STEMS: ReadonlySet<string> = new Set(VERSIONED_NAMES);
/** An English word of at least this many letters with a number after it is English (`room7`, `phase2`, `day3`). */
const NUMBERED_WORD_MIN = 3;

/**
 * Known alphanumerics (Behavior 2 "known alphanumeric list"): codes and names where a digit sits next to letters and
 * that are English, not Franco. Lower case; the detector compares without case. SKU-like codes are found by pattern
 * (`isCodeLike`) and need no entry here.
 */
export const ENGLISH_ALPHANUMERICS: ReadonlySet<string> = new Set(
  `b2b b2c c2c b2g d2c p2p e2e m2m h1 h2 h3 h4 h5 h6 q1 q2 q3 q4 1h 2h 3g 4g 5g 6g 2fa mfa 3d 2d 4d 3m 7up 7eleven
  7-eleven 9gag 3com 3ds 3dmax mp3 mp4 h264 h265 x264 x265 x86 x64 arm64 utf8 base64 sha1 sha256 md5 s3 ec2 k8s i18n
  l10n a11y w3c w3 h2o co2 o2 r2d2 c3po y2k f1 a4 a5 b5 4k 8k 1080p 720p 360p gr8 l8r l8 2day 2nite 2moro 2morrow 2u
  4u b4 w8 h8 m8 sk8 str8 g2g b2 web2 web3 covid19 ipv4 ipv6 html5 css3 es6 g7 g20 p5 j2ee c4 e3`.split(
    /\s+/u,
  ),
);

/**
 * The digit-letter suffix rule of Behavior 2: a number followed only by one of these is English (`5pm`, `3rd`, `8gb`,
 * `5k`, `3x`, `3d`, `5g`, `2fa`), never Franco.
 */
export const ENGLISH_SUFFIXES: readonly string[] = [
  'am',
  'pm',
  'st',
  'nd',
  'rd',
  'th',
  'k',
  'm',
  'kb',
  'mb',
  'gb',
  'tb',
  'kg',
  'km',
  'x',
  'd',
  'g',
  'fa',
];

/** An English form of Behavior 2, by name, so a test or a log can say which one matched. */
export type EnglishForm = 'clock_time' | 'ordinal' | 'unit' | 'version' | 'currency';

/** The clock times of Behavior 2: `5pm`, `9am`, `5:30pm`, `11.15am`, `7p.m`. */
const CLOCK_TIME = /^\d{1,2}(?:[:.]\d{2})?(?:am|pm|a\.m|p\.m)\.?$/iu;
/** A number with an English ordinal ending: `1st`, `2nd`, `3rd`, `4th`, `11th`, `22nd`. Checked by `isOrdinal`. */
const ORDINAL = /^(\d+)(st|nd|rd|th)$/iu;
/**
 * Units and quantities: `8GB`, `5k`, `3x`, `3D`, `5G`, `2FA`, `10kg`, `1080p`, `30min`, `2.5m`. Not `l` (litre):
 * `3l` is the Franco «على».
 */
const UNIT =
  /^\d+(?:[.,]\d+)?(?:k|m|b|bn|mn|kb|mb|gb|tb|kg|g|mg|km|cm|mm|ml|x|d|fa|hr|hrs|h|min|mins|sec|secs|s|ms|px|pt|p|fps|hz|khz|mhz|ghz|w|kw|kwh|mah|v|mph|kmh|sqm|yr|yrs|mo|wk|wks)$/iu;
/** Versions: `v2`, `v2.1`, `2.0`, `iOS17`, `html5`, `win11`, `python3.12`. */
const VERSION = /^(?:v\d+(?:\.\d+)*[a-z]?|\d+(?:\.\d+)+)$/iu;
/** A name, a number and a model ending: `iphone15pro`, `ps5`, `win11`, `python3.12`, `covid-19`. */
const VERSIONED_NAME = /^([a-z]+)-?\d+(?:\.\d+)*(?:s|e|x|c|o|pro|max|plus|mini)?$/iu;
/** Currency: `$5`, `€20`, `£3.5k`, `5egp`, `300le`, `egp500`, `usd20`. */
const CURRENCY =
  /^(?:[$€£]\d+(?:[.,]\d+)?[km]?|\d+(?:[.,]\d+)?[km]?(?:egp|le|usd|eur|gbp|sar|aed)|(?:egp|usd|eur|gbp|sar|aed)\d+(?:[.,]\d+)?[km]?)$/iu;

const ORDINAL_ENDINGS = ['th', 'st', 'nd', 'rd'] as const;

/** `1st`, `2nd`, `3rd`, `11th`: the ending must suit the number (`3nd` is the Franco «عند», not an ordinal). */
function isOrdinal(token: string): boolean {
  const match = ORDINAL.exec(token);
  if (!match) return false;
  const number = Number(match[1]);
  const last = number % 10;
  const teen = number % 100 >= 11 && number % 100 <= 13;
  return match[2]?.toLowerCase() === (teen || last > 3 ? 'th' : ORDINAL_ENDINGS[last]);
}

/** A known name with a version number: `iOS17`, `html5`, `win11`, `covid-19`, `iphone15pro`. */
export function isVersionedName(token: string): boolean {
  const name = VERSIONED_NAME.exec(token)?.[1]?.toLowerCase();
  return name !== undefined && VERSIONED_NAME_STEMS.has(name);
}

/** The English form of Behavior 2 a token has, if any. */
export function englishForm(token: string): EnglishForm | undefined {
  if (CLOCK_TIME.test(token)) return 'clock_time';
  if (isOrdinal(token)) return 'ordinal';
  if (UNIT.test(token)) return 'unit';
  if (VERSION.test(token) || isVersionedName(token)) return 'version';
  if (CURRENCY.test(token)) return 'currency';
  return undefined;
}

const SUFFIXED_NUMBER = new RegExp(`^\\d+(?:[.,]\\d+)?(?:${ENGLISH_SUFFIXES.join('|')})$`, 'iu');

/** A number followed only by an English suffix of the digit-letter rule (`3st`, `9x`): English. */
export const hasEnglishSuffix = (token: string): boolean => SUFFIXED_NUMBER.test(token);

/**
 * SKU-like codes (Behavior 2 "pattern"): a digit with no lower-case letter (`B2B`, `Q3`, `SKU2391`), a digit and a
 * separator (`SKU-2391`, `inv_22`, `covid-19`), an upper-case letter after a lower-case one (`iPhone15`, `xK9`), or
 * letters followed by a number that is long (`h264`, `x86`, `win10`), follows letters with no vowel (`mp3`, `s3`) or
 * follows an English word (`room7`, `phase2`). Franco ends in one digit after a vowel (`mawdoo3`, `esbo3`) and is not
 * caught; the detector looks a token up in the Franco lexicon before this (`m3`, `ma3`, `sa7`).
 */
export function isCodeLike(token: string): boolean {
  if (!/\d/u.test(token)) return false;
  if (!/\p{Ll}/u.test(token)) return true;
  if (/[-_/#.]/u.test(token)) return true;
  if (/\p{Ll}\p{Lu}/u.test(token)) return true;
  const trailing = /^([a-z]+)(\d+)$/iu.exec(token);
  if (!trailing) return false;
  const [, letters = '', digits = ''] = trailing;
  return (
    digits.length >= 2 ||
    !/[aeiouy]/iu.test(letters) ||
    (letters.length >= NUMBERED_WORD_MIN && ENGLISH_WORDS.has(letters.toLowerCase()))
  );
}
