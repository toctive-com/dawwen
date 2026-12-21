# SPIKE-10: reminders and their buttons on each system

**Question.** Do reminders arrive on time when the app is closed, and can somebody press "Done" without opening it, on Android, iOS and the web
(02-architecture §10.1, F4.3, F2.7)?

**Result: go for reminders that the phone schedules itself, with `expo-notifications`. Buttons work without opening the app on Android, but not on
iOS** (rule 4). Not measured yet: pushes from our server, and any real phone (see "Not tried"). What follows for the code:

1. **Android needs the permission for exact alarms** (`SCHEDULE_EXACT_ALARM`). People give it in the settings; new installs do not have it ([Android](https://developer.android.com/develop/background-work/services/alarms)).
   Without it, a reminder may be late by three quarters of the time until it is due, up to one hour. So the setup card of F4.3 5a is
   needed, and `getExactAlarmPermissionsAsync()` tells whether to show it.
2. **Keep `delivery: 'bestEffort'`.** With the permission it was as exact as `'alarmClock'`, which by its documentation shows an alarm clock in the status
   bar. Without the permission, Expo treats both in the same way.
3. **The task for the buttons must be defined before the router**, in a file of our own that is `main` in `apps/mobile/package.json`. When the app
   does not run, Android loads only that file and shows no screen.
4. **On iOS, a button that does not open the app is not safe with Expo alone.** With the app closed, our code did not run at the press. Expo keeps
   only the last press, and only in memory: `getLastNotificationResponse()` returned it when the app was opened again, but not when the app had been
   ended in between, which iOS may do at any time. So either the button opens the app (`opensAppToForeground: true`), or a small Swift module of our
   own writes each press to a file, and the app carries it out at its next start. `NotificationCenterManager.addDelegate` is public, so the module
   should not need to change Expo (not tried yet).
5. **One press can arrive twice** on Android. With the app open behind another one, both the task and
   `addNotificationResponseReceivedListener` got it. Commands need an id made from the notification and the button.
6. **A pressed button does not take the notification away on Android.** Call `dismissNotificationAsync()`.
7. **The same `identifier` replaces a notification.** `threadIdentifier` groups them. That makes "3 saved" one line that counts up.
8. **iOS keeps the 64 reminders that come first** and drops the others without an error, so schedule again whenever the app opens.
9. **Android has no "unlock first" for buttons** in `expo-notifications` (`isAuthenticationRequired` is for iOS). With app lock on (F2.7), a button that
   changes data must open the app on Android.
10. **Builds with a free Apple account need `enableRemoteNotifications: false`** in the plugin. Otherwise it asks for `aps-environment`, which only
   paid accounts may sign. `enableBackgroundRemoteNotifications` must then be off too, or the plugin stops the build.
11. **The web shows two buttons at most** in Chrome, and a page cannot schedule anything. So the web needs pushes for all reminders, and pressing
   the notification itself has to open the app.

## How

A page scheduled reminders, a script closed the app and pressed the buttons, and the system told when each notification appeared.
2026-12-21, release builds, Expo SDK 58, `expo-notifications` 58.1.11, on runners of GitHub: Android 15 emulator and iPhone 17 simulator. The web:
Chrome 158 on Linux with a small page of its own. "Closed" is `am kill` after leaving the app, which ends it as the system does.

## Android

How late a reminder came:

| The app is closed and | due in | with the permission | without |
|---|---|---|---|
| nothing else | 1 min | 0.2 s | 45 s |
| the battery saver is on | 1 min | 0.2 s | 45 s |
| the phone dozes deeply | 3 min | 0.1 s | 135 s |

One measurement each, two for the battery saver without the permission. For reminders that are further away, `dumpsys alarm` shows the time that
Android allows itself without the permission: 11 minutes for 15 minutes ahead, 45 minutes for one hour, and one hour for 6, 24 and 72 hours. Android
says that Doze and the battery saver may add to it
([alarms](https://developer.android.com/develop/background-work/services/alarms)).

| What | Result |
|---|---|
| "Done", app open behind another one | the code runs, the app stays behind. The press arrives twice |
| "Done", app closed | the code runs without a screen. The press arrives once |
| "Open", app closed | the app opens |
| Restart of the phone | reminders are kept and appear, also when the app was not opened again |
| Many reminders | 70 of 70 kept |

`USE_EXACT_ALARM` needs no question to the user, but Google Play allows it only for apps whose main purpose needs it, and names alarm clocks and
calendars ([policy](https://support.google.com/googleplay/android-developer/answer/13161072)). Reminders are not named, so we do not build on it.

## iOS

| What | Result |
|---|---|
| Reminder with the app closed | came 0.6 to 0.9 s before its time in four of four: Expo leaves out the parts of a second |
| Buttons | all three show after a long press on the notification |
| "Done", app in the background | our code finished only when the app was opened again, about 30 s later |
| "Done", app closed, then opened | our code did not run at the press, and the listener never got it. `getLastNotificationResponse()` returned it |
| "Done", app closed, ended again, then opened | the press is lost: `getLastNotificationResponse()` returned `null` |
| Many reminders | 64 of 70 kept; the six latest were dropped |
| The same `identifier` | replaces the notification |
| `dismissNotificationAsync()` | removes it |
| `interruptionLevel` | `passive` and `timeSensitive` are kept with the notification. What they do under Focus was not tried |

One measurement each for the last button rows. The notification goes away at the press, so nobody sees that it was lost.

The cause, from the source of version 58.1.11: `EmitterModule.swift` calls the `completionHandler` at once, so iOS may suspend the app before
JavaScript runs. It sends the event also when no listener exists yet, and keeps only the last press in a variable. So of two presses with the app
closed, the first should be lost even when the app stays in memory (not tried). Maestro ended the app in these trials, not iOS itself.

## Web

Chrome: `showNotification` with the same `tag` leaves one notification, `close()` removes it, and `dir: 'rtl'` is kept. `Notification.maxActions` is 2: of three
buttons, two stay. `TimestampTrigger` does not exist. `expo-notifications` does not schedule on the web, so `T4.3-11` writes its own service worker.

## Push, from the documentation only

From [Expo](https://docs.expo.dev/push-notifications/sending-notifications/):

- To replace a notification that is already visible: `tag` on Android and `collapseId` on iOS. On Android, `collapseId` joins only messages that are still on their way.
- `threadId` groups on iOS. On Android it has no effect when Firebase shows the message while the app is in the background.
- An unknown `channelId` means that Android shows nothing. So create the channels before the first push.
- At most 600 messages a second, 100 in one request, 4096 bytes each. Receipts stay for 24 hours.
- Android needs a Firebase project and its key for Expo; iOS needs the paid account.

## Not tried

- **Real phones.** Samsung, Xiaomi and Oppo stop apps in ways that no emulator has. A person does this:
  [the checklist](../qa/checklists/F4.3-reminders.md).
- **Pushes**, on any system: Android needs a Firebase project (`T4.3-23`), iOS the paid account (`T4.3-22`), and so the messages without text
  that clear a notification on the other phone.
- On iOS: the entitlement for `time-sensitive`, Focus, a locked phone, and a button that asks to unlock first (`isAuthenticationRequired`).
- Firefox, Safari and the desktop app (`T4.3-12`).
