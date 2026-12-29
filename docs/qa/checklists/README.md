# Checks that only a person can do

Automatic tests cannot put a real phone in airplane mode or judge a car microphone. Each file here lists such checks. A
release waits until the checks of its part are signed.

| When | File |
|---|---|
| Before the end of M0, then for each release of the phone apps | [F0.5-offline-devbuild.md](F0.5-offline-devbuild.md) |
| Before the end of M1, then for each release of the phone apps | [F0.2-tablets.md](F0.2-tablets.md) |
| Before the end of M1, then for each release of the phone apps | [F4.3-reminders.md](F4.3-reminders.md) |
| At the exit of every milestone from M1 | [milestone-exit.md](milestone-exit.md) |
| For each release of the desktop app | [desktop.md](desktop.md) |
| For each release of the phone apps, from M5 | Widgets: `T1.4-10` writes it with the feature |
| For each release of the watch apps, from M5 | Watches: `T1.5-10` |
| From M2 (car mode lite), then M5 | In the car: `T1.9-11`, then `T1.9-09` |

## Sign a check

Do what the line says, on a real device and with the version that will be released. If you see what it promises, change

```md
- [ ] [F…-AC…] …
```

to

```md
- [x] 2026-12-20, 0.1.0: [F…-AC…] …
```

with the day and the version that you used. `pnpm plan:coverage` counts a check only with both.

- **It failed?** Leave it open and open an issue with the device, the system version and what you saw.
- **The next release:** open all boxes of the file again first (`- [ ]`, without day and version). Git keeps the old ones.
- This repository is public: no names, no serial numbers, no real notes and no pictures of them.

## Write a new one

Copy [TEMPLATE.md](TEMPLATE.md) and name it after the feature, such as `F0.5-<name>.md`. Write one action and one visible
result per line. A line that proves an acceptance criterion of the plan names it; a line without a name is fine too.
