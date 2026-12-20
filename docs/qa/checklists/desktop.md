# Desktop app on each system

**For:** each release of the desktop app, and the end of M0 (exit 8 of the [roadmap](../../plan/05-roadmap.md)) ·
**Time:** 10 minutes for each system · **Devices:** a Mac, a Windows PC, and Ubuntu or Debian and Fedora (virtual
machines are fine for Linux), none of which has had the app

How to sign: [README](README.md). `desktop.yml` already opens the window on all three systems, so this list is about what it
cannot do: install the real file and meet the warnings of the system. Follow [docs/desktop.md](../../desktop.md), and correct
that page where it is wrong.

## macOS

- [ ] Compare the `.dmg` with `SHA256SUMS` → the numbers are the same
- [ ] Drag the app to Applications and open it as the page says → after **Open Anyway** the window opens
- [ ] Close it and open it again → no second warning
- [ ] Set macOS to Arabic and open the app → it is in Arabic, from right to left

## Windows

- [ ] Compare the `-setup.exe` with `SHA256SUMS` → the numbers are the same
- [ ] Install it as the page says → after **Run anyway** it installs without the rights of an administrator, and opens
- [ ] Set Windows to Arabic and open the app → it is in Arabic, from right to left
- [ ] Remove it in the settings of Windows → the app and its entry in the Start menu are gone
- [ ] Install the `.msi` on a computer → it installs and opens

## Linux

- [ ] Compare the files with `SHA256SUMS` → the numbers are the same
- [ ] Install the `.deb` on Ubuntu or Debian → it is in the menu with its icon, and opens
- [ ] Install the `.rpm` on Fedora → the same
- [ ] Start the `.AppImage` on Ubuntu or Debian with `libfuse2` → it opens

## On every system

- [ ] Make the window as small as it goes, and as large as the screen → nothing is cut or overlaps
- [ ] Connect a second screen with another scale and move the window there → the text stays sharp and in its size
