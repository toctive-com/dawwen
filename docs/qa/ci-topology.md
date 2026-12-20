# Where the tests with a real app run

The record that [06-quality](../plan/06-quality.md) §2.7 asks for. Q-02 is the question for the desktop app, Q-03 the one for
iPhones.

## Desktop app (Q-02, T0.7-21)

| Question | Answer |
|---|---|
| Can a test drive the real app on macOS, Windows and Linux? | Yes. `desktop.yml` does it on runners of GitHub for every build. A WebDriver server inside the app is needed, because Apple offers none for web views. |
| Can it stay out of the installers? | Yes. It is behind the Cargo feature `e2e`, and the workflow searches the apps that go into the installers for it. |
| `@wdio/tauri-service`? | Not used. It needs `withGlobalTauri` and more rights for the window, so the tests would open another app than the one we ship. WebdriverIO talks to the server directly. |
| Playwright for Windows? | Not needed. |

## Flows that need a server

Runners with macOS and Windows cannot start our Linux containers. Until a flow exists that needs the server (sign-in and
sync), all three systems only open the app and check its window: point 3 of §2.7. Whether a tunnel to a Linux runner is
good enough is **not tried yet**. It must be decided before M1 checkpoint (a), with the nightly tests (T0.7-18) for the desktop
and T0.7-03 for iPhones.
