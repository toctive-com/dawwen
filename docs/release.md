# Releases

How each part of Dawwen reaches its users, and how it goes back
([E0 F0.7](plan/features/E0-foundations.md#f07-cicd--releases-web-stores-desktop), 02-architecture §8.5, D-009,
D-013, D-016, D-108).

| Part | Ships as | Goes out through | Back |
|---|---|---|---|
| Server: `api`, `worker`, `sandbox`, `web`, … | Images in GHCR, tagged with the commit | Coolify: staging from `main`, production from a `vX.Y.Z` tag | The previous commit's images |
| Web app | Inside the `web` image | With the server | With the server |
| iPhone, iPad, Android | Store builds; JS updates over the air (EAS Update) | TestFlight and Play internal, then the stores | The previous update; a store build cannot be pulled back |
| Desktop: macOS, Windows, Linux | Unsigned installers | GitHub Releases; later the app's updater | The previous release |

## What exists today (M0)

- **Images** are built and scanned by `images.yml` for every change on `main`.
- **No deploy workflow yet** (T0.7-05), and no environment (the host is on hold, O-INF-01). A server release is
  deployed by hand: [docs/ops/deploy.md](ops/deploy.md).
- **Mobile:** development builds on the owner's phones only (D-013, D-017): no store, no over-the-air update. EAS
  (T0.7-07, T0.7-08) waits for the organization accounts (T0.7-29).
- **Desktop:** unsigned installers for every change on `main` and a GitHub Release for each `desktop-vX.Y.Z` tag
  ([docs/desktop.md](desktop.md)). The updater and its channels come with T0.7-10 (M1).

The rest of this page is the plan for each part; what is not built yet says so.

## Versions and tags

Every app has its own semver version. Tags start a release:

| Tag | Releases |
|---|---|
| `vX.Y.Z` | The server to production, after the approval of the GitHub `production` environment (T0.7-05) |
| `hotfix-vX.Y.Z` | The same, through the same approval. The AI eval gates are skipped when the diff touches no prompt, model, schema or AI context, and the smoke eval runs first when it does (D-086) |
| `desktop-vX.Y.Z` | A desktop GitHub Release; the tag must equal `apps/desktop/package.json` and be on `main` |
| `mobile-vX.Y.Z` | Marks a mobile store build, so the next release notes start from it; no workflow runs on it yet (T0.7-07) |

| App | Version in | Notes cover commits under |
|---|---|---|
| `server` | `apps/api/package.json` | `apps/api`, `apps/worker`, `apps/sandbox`, `apps/whatsapp-bridge`, `apps/mobile` (the web app ships with the server), `packages`, `infra` |
| `mobile` | `apps/mobile/package.json` and `version` in `apps/mobile/app.config.ts` | `apps/mobile`, `packages` |
| `desktop` | `apps/desktop/package.json` (read by `tauri.conf.json`) | `apps/desktop`, `apps/mobile`, `packages` |

### The next version

`pnpm release version <app>` prints the next tag from the Conventional Commits since the app's last tag (the server's
`hotfix-v` tags count): a breaking change (`feat!:` or a `BREAKING CHANGE:` footer) raises the major number, a `feat`
the minor and a `fix` or `perf` the patch. Before 1.0.0 a breaking change raises the minor number. Nothing else asks
for a release; `--bump major|minor|patch` forces one. `--write` sets the version in the app's files; commit that,
then tag the commit.

The version in the app's files must be the one of its newest tag (0.0.0 before the first), counting every tag of the
app, merged into `main` or not. Otherwise the command refuses: a `hotfix-v` tag that is not merged back has to be
merged first, and a version already written by `--write` has to be tagged (or set back) before the next one. A version
that exists under any of the app's tags, or is not above its newest one, is refused too.

**The first release of an app** has no tag to start from, and the whole history (the M0 scaffolding included) is no
release note. Both commands then refuse until `--since <ref>` names the commit the first release starts after, such
as the merge that closed the previous milestone. `--since` also works later, to start somewhere other than the last
tag.

### Release notes

`pnpm release notes <app> --write` drafts `docs/releases/<tag>.md` for the version in the app's files: Arabic first,
then English, in three sections (changes to know about, new, fixes and improvements). Without AI: the `feat`, `fix`
and `perf` commits of the app become entries, except those scoped `ci`, `deps`, `dev`, `e2e`, `plan`, `release` or
`test`; a breaking change is always an entry, whatever its scope or trailers. Each entry keeps its commit as a
comment. A commit can give its own text, or leave the
notes, with trailers in its body. A long note goes on over the next lines, each starting with a space, as git
trailers do (commitlint keeps body lines under 100 characters):

```text
Release-Note-ar: بقيت تقدر تسجّل فكرتك من شاشة القفل على طول، من غير ما تفتح
  الموبايل ولا التطبيق
Release-Note-en: You can record from the lock screen
Release-Note: skip
```

An entry without Arabic text starts with `TODO(ar):` and the English subject. Edit the draft by hand (light Egyptian,
D-061; drop what users would not notice) in the release PR. `pnpm release check`, part of `pnpm check`, fails while a
`TODO(ar):` is left. The mobile "What's new" text and a desktop GitHub Release body come from these notes; the store
listing texts themselves are in [apps/mobile/store](../apps/mobile/store/README.md).

## Server and web

`main` deploys to staging by itself; a `vX.Y.Z` tag deploys to production after approval. Each deploy goes through the
Coolify API: set `DAWWEN_IMAGE_TAG`, `POST /api/v1/deploy`, wait for `running:healthy`, run the health gate, and
redeploy the previous commit when it fails. One deploy at a time per environment: two overlapping deploys left the stack
stopped in SPIKE-15. The steps, by hand and as T0.7-05 will run them: [docs/ops/deploy.md](ops/deploy.md).

- **Migrations only add** columns and tables or relax constraints (T0.7-06). Removing something waits until no
  supported app uses it, at least two mobile releases later, because phones update late. So a rollback is always the
  previous image.
- **The web app** is the Expo web export inside the `web` image, so it changes and rolls back with the server. A tab
  that is open gets "نسخة جديدة متاحة — حدّث" instead of a forced reload while it records (T0.7-09). The web app does
  not learn its API address at run time yet, so one image cannot serve both staging and production (T0.7-09).
- **Docs-only changes** on `main` build no image and deploy nothing.

## Mobile: over the air or through the store

Planned for M1 (T0.7-07, T0.7-08), on the organization accounts (D-015).

| Change | How it ships |
|---|---|
| JavaScript, translations, styles, assets that are bundled | **EAS Update** (over the air) on the channel of the variant (`preview`, `production`) |
| A new native module, permission, entitlement, widget, watch target, plugin or SDK | **Store build**: TestFlight and Play internal testing, then review |
| A change of `app.config.ts` that changes the native fingerprint | Store build |

Rules:

- **The fingerprint decides.** `runtimeVersion` is the native fingerprint: an update made for one binary never reaches
  a binary with another runtime. When in doubt, compare the fingerprint of the change with the store build's.
- **Staged:** an update goes to 10 % of the channel first, then 100 %. Rollback republishes the previous update; the
  phones take it at their next start.
- **iOS and Android ship together** (D-013): the owner uses both.
- **Old apps keep working.** Every release counts up `EXPO_PUBLIC_BUILD_NUMBER`, over the air too. The server serves
  every command version of the last three store releases (02 §3.4 rule 15). `MIN_CLIENT_BUILD_*` of the API is raised
  only on purpose: an app below it gets `426` and keeps its unsent changes until it is updated
  ([docs/sync.md](sync.md)). Apple's review takes days, so the server must keep accepting the previous version.
- **Before a store release:** the manual checks of [docs/qa/checklists/](qa/checklists/) for the platforms that
  changed.

## Desktop

The installers are not signed with a certificate of Apple or Microsoft (D-016); code signing comes before any public
release (T0.7-20, M7).

- **M0:** `desktop.yml` builds macOS (universal `.dmg`), Windows (`-setup.exe`, `.msi`) and Linux (`.AppImage`,
  `.deb`, `.rpm`) with a `SHA256SUMS` file for every change on `main`; a `desktop-vX.Y.Z` tag publishes them as a
  GitHub Release ([docs/desktop.md](desktop.md#publish-a-release)).
- **Channels (M1, T0.7-10):** `beta` and `stable`. The Tauri updater downloads only an update signed with the Tauri
  updater key (not an OS certificate), from a manifest that the `web` container serves. It does not install while the
  app still has changes to upload: it uploads them first, or offers to install later (02 §9.7).
- **Back:** publish the previous version again as the newest on the channel. Until the updater exists, install the
  previous release by hand.

### Install an unsigned build

Download only from this repository's releases or runs, and check the file first:

```sh
sha256sum --check --ignore-missing SHA256SUMS               # Linux
shasum -a 256 --check --ignore-missing SHA256SUMS           # macOS
gh attestation verify <file> --repo toctive-com/dawwen      # a file of a release: built by this repository
```

- **macOS:** open the app; macOS refuses. System Settings → Privacy & Security → **Open Anyway**, once per version.
- **Windows:** SmartScreen → **More info** → **Run anyway**. With Smart App Control on there is no such choice.
- **Linux:** `sudo apt install ./<file>.deb`, `sudo dnf install ./<file>.rpm`, or `chmod +x` the AppImage (needs
  FUSE 2).

The details, and what has not been tried on each system: [docs/desktop.md](desktop.md#install).

## Not verified yet

Everything about Coolify above was checked by SPIKE-15 on a test resource, not on a Dawwen environment, because none
exists (O-INF-01). EAS Update, the store builds and the desktop updater are not built yet (T0.7-07, T0.7-08, T0.7-10).
Each of those tasks corrects this page when it lands.
