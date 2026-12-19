// SPDX-License-Identifier: AGPL-3.0-only
// Generated from catalogs/ by `pnpm i18n`. Do not edit.

/** The values that each message needs. */
export interface Messages {
  "app.name": undefined;
  "format.after_tomorrow": undefined;
  "format.am": undefined;
  "format.before_yesterday": undefined;
  "format.day_and_time": { "day": string; "time": string };
  "format.hours": { "count": number };
  "format.hours_and_minutes": { "hours": string; "minutes": string };
  "format.hours_and_part": { "hours": string; "part": "half" | "other" | "quarter" | "third" };
  "format.minutes": { "count": number };
  "format.part_of_hour": { "part": "half" | "other" | "quarter" | "third" | "three_quarters" };
  "format.pm": undefined;
  "format.pounds": { "amount": string };
  "format.today": undefined;
  "format.tomorrow": undefined;
  "format.yesterday": undefined;
}

export const catalogs: Record<'ar' | 'en', Record<keyof Messages, string>> = {
  ar: {
    "app.name": "دوّن",
    "format.after_tomorrow": "بعد بكرة",
    "format.am": "ص",
    "format.before_yesterday": "أول امبارح",
    "format.day_and_time": "{day} {time}",
    "format.hours": "{count, plural, zero {# ساعة} one {ساعة} two {ساعتين} few {# ساعات} many {# ساعة} other {# ساعة}}",
    "format.hours_and_minutes": "{hours} و{minutes}",
    "format.hours_and_part": "{part, select, quarter {{hours} وربع} third {{hours} وتلت} half {{hours} ونص} other {{hours}}}",
    "format.minutes": "{count, plural, zero {# دقيقة} one {دقيقة} two {دقيقتين} few {# دقايق} many {# دقيقة} other {# دقيقة}}",
    "format.part_of_hour": "{part, select, quarter {ربع ساعة} third {تلت ساعة} half {نص ساعة} three_quarters {ساعة إلا ربع} other {}}",
    "format.pm": "م",
    "format.pounds": "{amount} ج.م",
    "format.today": "النهارده",
    "format.tomorrow": "بكرة",
    "format.yesterday": "امبارح",
  },
  en: {
    "app.name": "Dawwen",
    "format.after_tomorrow": "In 2 days",
    "format.am": "AM",
    "format.before_yesterday": "2 days ago",
    "format.day_and_time": "{day}, {time}",
    "format.hours": "{count, plural, one {# hour} other {# hours}}",
    "format.hours_and_minutes": "{hours} {minutes}",
    "format.hours_and_part": "{part, select, quarter {{hours} 15 minutes} third {{hours} 20 minutes} half {{hours} 30 minutes} other {{hours}}}",
    "format.minutes": "{count, plural, one {# minute} other {# minutes}}",
    "format.part_of_hour": "{part, select, quarter {15 minutes} third {20 minutes} half {30 minutes} three_quarters {45 minutes} other {}}",
    "format.pm": "PM",
    "format.pounds": "EGP {amount}",
    "format.today": "Today",
    "format.tomorrow": "Tomorrow",
    "format.yesterday": "Yesterday",
  },
};
