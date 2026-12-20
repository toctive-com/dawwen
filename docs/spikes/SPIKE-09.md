# SPIKE-09: prayer times and Hijri dates

**Question.** Does `adhan` give the times that Egypt prints? Can the app take Hijri dates from `Intl`, also in Hermes? When
does Ramadan 1449 start (D-040)?

**Result: go, with three changes to the plan.**

1. **Use `adhan` with its Egyptian method and remove its extra minute at Dhuhr** (`methodAdjustments.dhuhr = 0`).
2. **Take Hijri dates that drive behavior from a table in `packages/core`**, not from the `Intl` of the device.
3. **Expect Ramadan and the Eids up to one day after the computed date.** That happened, or is forecast, for three of the
   seven dates checked, and it can be foreseen. Ramadan 1449 itself should start on **Friday 28 January 2028**.

## Prayer times

`adhan` 4.4.6 (MIT, no dependencies, 5 kB compressed) against times printed by Egyptian newspapers: 483 times for 47 dates
between October 2025 and November 2026, in Cairo, Alexandria and Aswan (83 tables). Egyptian method (Fajr 19.5°, Isha 17.5°),
Shafi Asr, city-centre coordinates, summer time from the time-zone data. The difference is computed minus printed.

| Time | 1 min early | Equal | 1 min late | Other |
|---|---|---|---|---|
| Fajr | 1 | 65 | 17 | |
| Sunrise | 1 | 50 | 16 | one 4 min early, probably a misprint: it does not fit the days before and after |
| Dhuhr, as `adhan` ships it | 0 | 1 | 71 | 11 are 2 min late |
| Dhuhr, without the extra minute | 1 | 71 | 11 | |
| Asr | 4 | 47 | 32 | |
| Maghrib | 2 | 69 | 12 | |
| Isha | 0 | 65 | 18 | |

Without the extra minute, every time is within one minute except that sunrise. The angles need no change, and Ramadan
(29 days in the sample) has no special Isha.

A few of the printed times, as a reference for the tests of `core/time/prayer.ts`:

| Date | City | Fajr | Sunrise | Dhuhr | Asr | Maghrib | Isha |
|---|---|---|---|---|---|---|---|
| [2026-01-11](https://www.elbalad.news/6830754) | Cairo | 05:20 | 06:52 | 12:03 | 14:55 | 17:14 | 18:36 |
| | Alexandria | 05:27 | 07:00 | 12:08 | 14:57 | 17:17 | 18:40 |
| | Aswan | 05:06 | 06:33 | 11:56 | 14:59 | 17:20 | 18:37 |
| [2026-04-24](https://gate.ahram.org.eg/News/5588401.aspx), first day of summer time | Cairo | 04:46 | 06:19 | 12:53 | 16:30 | 19:28 | 20:51 |
| | Alexandria | 04:48 | 06:23 | 12:59 | 16:37 | 19:35 | 20:59 |
| | Aswan | 04:53 | 06:19 | 12:47 | 16:15 | 19:14 | 20:31 |
| [2026-07-29](https://gate.ahram.org.eg/News/5838681.aspx) | Cairo | 04:33 | 06:12 | 13:01 | 16:38 | 19:51 | 21:18 |
| | Alexandria | 04:34 | 06:15 | 13:07 | 16:46 | 19:58 | 21:27 |
| | Aswan | 04:45 | 06:16 | 12:55 | 16:19 | 19:33 | 20:54 |
| [2026-10-23](https://gate.ahram.org.eg/News/5944305.aspx) | Cairo | 05:35 | 07:02 | 12:39 | 15:51 | 18:16 | 19:34 |
| | Alexandria | 05:40 | 07:09 | 12:44 | 15:55 | 18:20 | 19:39 |
| | Aswan | 05:27 | 06:49 | 12:33 | 15:49 | 18:16 | 19:29 |

**The official tables were not collected.** The Survey Authority publishes them for some 80 cities, but
[its terms](https://www.esa.gov.eg/monthlymwaket.aspx) forbid copying or using them except for private, non-commercial use.
The app does not need them: it computes the times.

**One city per governorate is not enough.** On 29 July the times differ from those of the capital by up to:

| Town, capital | Minutes |
|---|---|
| Shalatin, Hurghada | 18 |
| Siwa, Marsa Matrouh | 15 |
| Farafra, Kharga | 15 |
| Abu Simbel, Aswan | 9 |
| Sharm El Sheikh, El Tor | 4 |
| 6th of October, Cairo | 2 |

**`adhan` reads the day in the time zone of the process.** For `new Date('2026-07-29T00:00:00Z')`, a process in Los Angeles got
the times of 28 July. With `new Date(2026, 6, 29)` the zones tried all gave the same instants.

## Hijri dates

The Umm al-Qura calendar (`Intl`, `islamic-umalqura`, Node 26) against Egypt. The last column is how long the moon stays up after
sunset in Cairo on the evening before the computed date (`astronomy-engine` 2, sea level).

| Event | Computed | Egypt | Moon after sunset |
|---|---|---|---|
| Ramadan 1446 | 2025-03-01 | [same day](https://www.maspero.eg/science-and-technology/2025/02/17/843535/معهد-الفلك-غرة-رمضان-السبت-الأول-من-مارس-وعدته-29-يوما) (forecast) | 36 min |
| Eid al-Fitr 1446 | 2025-03-30 | [**one day later**](https://www.dar-alifta.org/ar/articles/details/10089) | 11 min |
| Ramadan 1447 | 2026-02-18 | [**one day later**](https://www.dar-alifta.org/ar/articles/details/11039/) | 4 min |
| Eid al-Fitr 1447 | 2026-03-20 | [same day](https://www.elbalad.news/6849205) (forecast) | 35 min |
| Eid al-Adha 1447 | 2026-05-27 | [same day](https://www.dar-alifta.org/ar/articles/details/11149/) | not computed |
| Ramadan 1448 | 2027-02-08 | [same day](https://www.masrawy.com/news/news_egypt/details/2026/12/8/3090711) (forecast) | 49 min |
| Eid al-Fitr 1448 | 2027-03-09 | [**one day later**](https://www.masrawy.com/news/news_egypt/details/2026/12/8/3090711) (forecast) | 12 min |
| **Ramadan 1449** | **2028-01-28** | not announced | 51 min |
| Eid al-Fitr 1449 | 2028-02-26 | not announced, probably one day later | 9 min |

Umm al-Qura only asks that the moon sets after the sun in Mecca. Egypt also waits for a sighting, and a moon that sets a few
minutes after the sun cannot be seen. On 26 January 2028 the moon sets 4 minutes *before* the sun in Cairo, so
Ramadan 1449 cannot start on 27 January. On the 27th it is a day old and stays up for 51 minutes. The announcement on the
evening of 27 January 2028 still decides.

**Hermes.** Its source hands the calendar to the system on
[iOS](https://raw.githubusercontent.com/facebook/hermes/main/lib/Platform/Intl/PlatformIntlApple.mm) and
[Android](https://raw.githubusercontent.com/facebook/hermes/main/lib/Platform/Intl/java/com/facebook/hermes/intl/PlatformDateTimeFormatterICU.java),
and only checks how the name is written. A calendar that the system lacks may therefore be ignored without an error, so the
app must look at the result, as `supportsHijri()` already does. This comes from reading the code, not from a device.

## What follows

- `core/time/prayer.ts` (T5.6-01) sets the Dhuhr adjustment to 0, builds the date from year, month and day, and tests the
  reference above within ±1 minute in several process time zones. Its import in `packages/core` is already foreseen (02-architecture §1).
- The city list (T5.6-02) also needs the towns far from their capital.
- `core/calendar/hijri.ts` (T2.4-05) holds the start of each Umm al-Qura month, generated from Node's ICU, with a test that
  compares the two. The phone, the browser and the server then always agree, and no second library is needed. `Intl` stays
  for showing a Hijri date (`hijriDate` in `packages/i18n`).
- The table also marks a Ramadan, Shawwal or Dhu al-Hijja whose moon stays up for less than 30 minutes in Cairo. For those, the
  confirmation (T7.2-05) offers the next day first. The limit is a guess between the 12 and 35 minutes seen here.
- Ramadan lite stays due on 2027-12-29, 30 days before 28 January 2028.

## Not tested

- A full year. The sample has no dates from 20 March to 20 April or from 7 August to 22 October. The times change smoothly, and
  the difference was the same on both sides of each gap.
- Where the newspapers got each table. elbalad.news names the Survey Authority for its daily tables and the astronomy
  institute for Ramadan, without a city (it fits Cairo). Al-Ahram names no source.
- Fifteen printed times whose hour was clearly wrong (11 at night for noon, or summer time a few days early): only their
  minutes were compared. One page that repeated the day before was left out.
- Hermes on a phone, and other cities than the three.
