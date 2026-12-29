// SPDX-License-Identifier: AGPL-3.0-only
// The synthetic fixture table of the Franco detector (T2.2-02, E2 F2.2 AC11, 03-ai §3.4 Franco slice). Each case lists
// the exact text of every span it must produce; an empty list means no span. Test data only.

export type FrancoCaseGroup =
  /** Franco with digit letters (2 3 5 6 7 8 9). */
  | 'digit_letter'
  /** Franco without a single digit (AC11: ≥ 20). */
  | 'digit_free'
  /** Franco and English words in one sentence; English stays inside the span. */
  | 'mixed'
  /** Franco inside Arabic text. */
  | 'with_arabic'
  /** English with alphanumerics, clock times, ordinals, units, versions and currency (AC11: ≥ 30, no span). */
  | 'english_alphanumeric'
  /** Plain English, phone numbers, addresses, codes, and lone weak or guarded words (no span). */
  | 'english'
  /** Arabic only (no span). */
  | 'arabic';

export interface FrancoCase {
  readonly text: string;
  readonly group: FrancoCaseGroup;
  /** The text of each span, in order. */
  readonly spans: readonly string[];
}

const flagged = (group: FrancoCaseGroup, text: string, spans: readonly string[] = [text]) => ({
  text,
  group,
  spans,
});
const clean = (group: FrancoCaseGroup, text: string): FrancoCase => ({ text, group, spans: [] });

export const FRANCO_CASES: readonly FrancoCase[] = [
  // Digit letters
  flagged('digit_letter', '7assan'),
  flagged('digit_letter', 'ana 3ayez a2abel 7assan bokra'),
  flagged('digit_letter', 'lazem a3mel el invoice l 7assan'),
  flagged('digit_letter', 'lazem ab3at el invoice l 7assan bokra'),
  flagged('digit_letter', '5alas ya 3am', ['5alas ya']),
  flagged('digit_letter', 'el meeting m3 el client', ['el meeting m3 el']),
  flagged('digit_letter', 'fakkarny akalem 5aled el sa3a 5', ['fakkarny akalem 5aled el sa3a']),
  flagged('digit_letter', 'e7na lazem ne5alas el mawdoo3 da'),
  flagged('digit_letter', '3ala fekra el 3arabeya 3ayza tag8eer zeit', [
    '3ala fekra el 3arabeya 3ayza tag8eer',
  ]),
  flagged('digit_letter', "el sho3'l kteer awy el esbo3 da"),
  flagged('digit_letter', 'mesh 3aref a2ol eh'),
  flagged('digit_letter', 'rag3 el 7esabat ya 7abibi'),
  flagged('digit_letter', '7elw 5ales'),
  flagged('digit_letter', 'ma3lesh et2a5art'),
  flagged('digit_letter', 'delwa2ty msh fady'),
  flagged('digit_letter', 'mafeesh moshkla 5alas'),
  flagged('digit_letter', 'la2 msh keda'),
  flagged('digit_letter', 'enta fein ya 3am', ['enta fein ya']),
  flagged('digit_letter', 'el 7aga di 8alya'),
  flagged('digit_letter', 'yalla bina n5ls el sho3l'),
  flagged('digit_letter', '3and el doctor el sa3a 6', ['3and el doctor el sa3a']),
  flagged('digit_letter', 'Ma3lesh, 7assan msh hayegy'),
  flagged('digit_letter', 'EL 3ARABEYA 3AYZA SERVICE', ['EL 3ARABEYA 3AYZA']),
  flagged('digit_letter', 'beta3 el 9eyana gai bokra'),
  flagged('digit_letter', '3ayez 2a5od agaza', ['3ayez 2a5od']),
  flagged('digit_letter', 'Mo7amed 2al keda'),
  flagged('digit_letter', 'ha2ollo bokra'),
  flagged('digit_letter', 'te2dar teb3at el file?', ['te2dar teb3at el']),
  flagged('digit_letter', '7assan 5pm', ['7assan']),
  flagged('digit_letter', '7assan, 5aled'),
  flagged('digit_letter', 'b7bk ya ommy', ['b7bk ya']),
  flagged('digit_letter', 'emta el ma3ad?', ['emta el ma3ad']),
  flagged('digit_letter', 'Hi 7assan', ['7assan']),
  flagged('digit_letter', '3ayez'),
  flagged('digit_letter', '#7assan', ['7assan']),
  flagged('digit_letter', '‘7assan’', ['7assan']),
  flagged('digit_letter', 'mawdoo3 el 7esab', ['mawdoo3 el 7esab']),
  flagged('digit_letter', 'Sa7 keda'),
  flagged('digit_letter', 'el 6ayara met2a5ara'),
  // Digit-free Franco (AC11: ≥ 20)
  flagged('digit_free', 'ana mesh fady bokra'),
  flagged('digit_free', 'lazem nekallem el client', ['lazem nekallem el']),
  flagged('digit_free', 'enta fein delwaqty'),
  flagged('digit_free', 'yalla bina'),
  flagged('digit_free', 'tamam keda'),
  flagged('digit_free', 'mashy ya basha', ['mashy ya']),
  flagged('digit_free', 'ezay el shoghl', ['ezay el shoghl']),
  flagged('digit_free', 'leh mesh rayeh'),
  flagged('digit_free', 'momken nekallem bokra'),
  flagged('digit_free', 'aywa akeed'),
  flagged('digit_free', 'khalas ya basha', ['khalas ya']),
  flagged('digit_free', 'mafeesh haga'),
  flagged('digit_free', 'ana taaban shwaya'),
  flagged('digit_free', 'fakkarny bokra'),
  flagged('digit_free', 'lazem akallem el supplier ashan el invoice', [
    'lazem akallem el supplier ashan el',
  ]),
  flagged('digit_free', 'yani eh'),
  flagged('digit_free', 'bardo kaman'),
  flagged('digit_free', 'emta el meeting', ['emta el']),
  flagged('digit_free', 'mashghool naharda'),
  flagged('digit_free', 'tayeb hatly el file', ['tayeb hatly el']),
  flagged('digit_free', 'kteer awy'),
  flagged('digit_free', 'shof el report keda', ['shof el report keda']),
  flagged('digit_free', 'msh fady'),
  flagged('digit_free', 'Bokra'),
  flagged('digit_free', 'bokra'),
  flagged('digit_free', 'LAZEM'),
  flagged('digit_free', 'helw awy'),
  flagged('digit_free', 'ana hena'),
  // Franco mixed with English words
  flagged('mixed', 'el deadline bokra', ['el deadline bokra']),
  flagged('mixed', 'send el invoice l 7assan bokra please', ['el invoice l 7assan bokra']),
  flagged('mixed', 'el meeting bta3 el B2B client bokra', ['el meeting bta3 el B2B client bokra']),
  flagged('mixed', 'lazem el report yeb2a ready 5pm', ['lazem el report yeb2a']),
  flagged('mixed', 'call 7assan bokra 9am', ['7assan bokra']),
  flagged('mixed', 'el server w2e3 ya basha', ['el server w2e3 ya']),
  flagged('mixed', 'el 2FA msh shaghal', ['el 2FA msh']),
  flagged('mixed', 'the deck lazem yetba3at', ['lazem yetba3at']),
  flagged('mixed', 'invoice 7assan', ['7assan']),
  flagged('mixed', 'el meeting with the client bokra 3pm', ['el meeting with the client bokra']),
  flagged('mixed', 'Please call 7assan about the invoice and tell him lazem yeb3at el report', [
    '7assan about the invoice and tell him lazem yeb3at el',
  ]),
  flagged('mixed', 'mesh fady, call me tomorrow', ['mesh fady']),
  flagged('mixed', 'el v2 lessa', ['el v2 lessa']),
  // Franco inside Arabic text
  flagged('with_arabic', 'بكرة… لا بعد بكرة هكلم 7assan عن الميتنج', ['7assan']),
  flagged('with_arabic', 'كلم 7assan بكرة', ['7assan']),
  flagged('with_arabic', 'ابعت الفاتورة لـ 7assan و 5aled', ['7assan', '5aled']),
  flagged('with_arabic', 'الاجتماع مع el client bokra', ['el client bokra']),
  flagged('with_arabic', 'ana mesh fady\nهكلمك بكرة', ['ana mesh fady']),
  flagged('with_arabic', 'هقابل 7assan 5pm', ['7assan']),
  clean('with_arabic', 'عندي meeting مع الـ supplier بكرة'),
  clean('with_arabic', 'قابلت الـ CTO بتاع H1'),
  clean('with_arabic', 'الـ el بس'),
  clean('with_arabic', 'B2B عميل جديد'),
  // English with alphanumerics, times, ordinals, units, versions, currency (AC11: ≥ 30, none flagged)
  clean('english_alphanumeric', 'B2B invoice for Q3'),
  clean('english_alphanumeric', 'B2B'),
  clean('english_alphanumeric', 'P2P payments'),
  clean('english_alphanumeric', 'run the e2e tests'),
  clean('english_alphanumeric', '4G coverage'),
  clean('english_alphanumeric', '5G rollout'),
  clean('english_alphanumeric', 'H1 goals'),
  clean('english_alphanumeric', 'SKU-2391 is out of stock'),
  clean('english_alphanumeric', 'order AB7342 shipped'),
  clean('english_alphanumeric', 'Call Hassan 5pm'),
  clean('english_alphanumeric', '9am standup'),
  clean('english_alphanumeric', '5pm tomorrow'),
  clean('english_alphanumeric', 'meet at 5:30pm'),
  clean('english_alphanumeric', 'lunch 12.30pm'),
  clean('english_alphanumeric', 'the 3rd floor'),
  clean('english_alphanumeric', 'my 2nd try'),
  clean('english_alphanumeric', '22nd of May'),
  clean('english_alphanumeric', 'enable 2FA'),
  clean('english_alphanumeric', '3D render'),
  clean('english_alphanumeric', '8GB of RAM'),
  clean('english_alphanumeric', '7up and chips'),
  clean('english_alphanumeric', 'release v2'),
  clean('english_alphanumeric', 'version 2.0 is out'),
  clean('english_alphanumeric', 'update to iOS17'),
  clean('english_alphanumeric', '5k EGP budget'),
  clean('english_alphanumeric', 'pay $5 now'),
  clean('english_alphanumeric', 'raise 2m'),
  clean('english_alphanumeric', '3x faster'),
  clean('english_alphanumeric', 'buy 3M tape'),
  clean('english_alphanumeric', '10kg box'),
  clean('english_alphanumeric', 'export mp3 and mp4'),
  clean('english_alphanumeric', 'h264 video at 1080p'),
  clean('english_alphanumeric', 'x86 build'),
  clean('english_alphanumeric', 'the k8s cluster'),
  clean('english_alphanumeric', 'i18n review'),
  clean('english_alphanumeric', 'covid-19 rules'),
  clean('english_alphanumeric', 'web3 project'),
  clean('english_alphanumeric', 'html5 and css3'),
  clean('english_alphanumeric', 'room7 booked'),
  clean('english_alphanumeric', 'phase2 starts'),
  clean('english_alphanumeric', 'see you l8r'),
  clean('english_alphanumeric', 'gr8 work'),
  clean('english_alphanumeric', 'IPv6 only'),
  clean('english_alphanumeric', 'iPhone15 case'),
  clean('english_alphanumeric', '2.5kg sugar'),
  clean('english_alphanumeric', '300egp each'),
  clean('english_alphanumeric', 'the 3st of nothing'),
  clean('english_alphanumeric', 'S3 bucket'),
  // Plain English, numbers, addresses, lone weak or guarded words
  clean('english', 'Call the supplier about invoice 1500'),
  clean('english', 'send the report to Hassan tomorrow'),
  clean('english', 'mesh network setup'),
  clean('english', 'law firm meeting'),
  clean('english', 'he had a hat'),
  clean('english', 'the men and the tab'),
  clean('english', 'el'),
  clean('english', 'ana'),
  clean('english', 'el ana'),
  clean('english', '3 orders'),
  clean('english', '+20 100 123 4567'),
  clean('english', '010-1234-5678'),
  clean('english', 'meet at 17:00'),
  clean('english', 'https://example.com/a3mel?x=7assan'),
  clean('english', 'mail a3mel@example.com'),
  clean('english', 'Kahwet Sayed'),
  clean('english', 'Meeting tomorrow inshallah with the whole team'),
  clean('english', 'Please send the invoice to 7assan by Monday'),
  clean('english', ''),
  clean('english', '   '),
  // Arabic only
  clean('arabic', 'هكلّم حسن بكرة عشان الفاتورة'),
  clean('arabic', 'لازم أبعت الفاتورة لحسن'),
  clean('arabic', 'مش فاضي النهارده'),
  clean('arabic', 'الساعة ٥ العصر'),
];
