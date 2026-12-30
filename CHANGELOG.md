# Changelog

All notable changes to UnKeep are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
Because UnKeep is still `0.x`, minor releases may include breaking changes.

## [Unreleased]

### Added

- Added an **Add attachment** file picker to the new-note composer. It accepts
  arbitrary files like the note editor, previews images inline, and shows other
  files as downloadable chips before saving them with the note.

## [0.2.8-rc.2] - 2026-12-22

### Added

- Direct **Download .md** button on note cards and in the note editor toolbar
  (available in both preview and edit modes).
- Configurable per-device **Download folder** in the app menu using the File
  System Access API (`showDirectoryPicker`), persisted in IndexedDB. Saves
  numbered copies (`Note (2).md`, `Note (3).md`, …) when a file already exists
  and falls back to standard browser downloads on unsupported browsers or when
  folder access is unavailable.

### Changed

- Aligned shared toolbar icon placement between collapsed note cards and the
  expanded note editor: **Color**, **Copy**, and **Download** stay in the same
  left-side order across card, preview, and edit views, with **Move to Trash**
  separated on the right.

## [0.2.8-rc.1] - 2026-12-17

### Changed

- Note cards now show the pin control in the top-right corner instead of a
  separate pinned indicator plus a bottom action-bar button. Pinned notes keep
  the filled pin visible; unpinned notes reveal the outline pin with the other
  hover/focus actions.
- The expanded note editor places the pin control in the top-right corner and
  moves the edit/preview toggle to the bottom-left of the toolbar.
- Removed the **New list** button from the collapsed composer. Clicking the bar
  still expands the composer, which keeps the **Show / Hide checkboxes** toggle,
  and the `l` keyboard shortcut still starts a list.

### Fixed

- Fixed the note-card colour picker: the picker anchors to the colour swatch,
  the card no longer clips it with `overflow-hidden`, and the active card stacks
  above neighbouring cards while the picker is open.
- Updated the container runtime BusyBox pins to `1.37.0-r35`, matching the
  refreshed Alpine 3.24 repository, so container builds resolve again.

## [0.2.7] - 2026-12-16

### Added

- Start a checklist straight from the new-note composer: a **New list** button
  on the collapsed composer, a **Show / Hide checkboxes** toggle in the draft,
  Enter for the next item and Backspace to remove an empty one, and the `l`
  keyboard shortcut. A list draft with only a title saves as an empty checklist.
- Notes open in a rendered preview (Markdown or checklist) and switch to editing
  when you click the title or body. Links in the preview open without entering
  editing, and links in the editor show as clickable chips.
- Note cards render safe Markdown, with links that open without opening the
  note.
- `unkeep put --stdin` reads the note body from stdin explicitly, for piping new
  content into an existing note while also changing its metadata. Empty stdin
  with `--stdin` is an error and leaves the note unchanged.

### Changed

- The preview/edit toggle moved to the top right of the note dialog. Add
  attachment and Convert to text/checklist show only while editing.
- Checklist checkboxes look the same on cards, in the editor preview, and in the
  Quick Send preview, and screen readers announce them as checked or not
  checked.

### Fixed

- Notes in Trash are strictly read-only: they open in the rendered view, and
  edits, checklist changes and deletes from the editor are refused.
- `unkeep put <id>` no longer replaces a note's content with an empty string
  when run from a non-interactive shell whose stdin is empty (such as an agent
  with `/dev/null` stdin). Empty or whitespace-only stdin now counts as no
  content: an existing note keeps its content, and a new note fails with the
  "New notes require content" error. `--content ''` still clears a note.
- Metadata-only updates (`--title`, `--label`, `--pinned`, `--no-pinned`) of an
  existing note no longer read stdin, so they cannot hang on a stdin that is
  held open.

### Security

- Pinned `minimatch` to `11.0.13` for GHSA-c859-jr93-m5j4. It reaches the repo
  only through ESLint as a development dependency, not the PWA, relay or
  container image.

## [0.2.6] - 2026-12-12

The first release since `0.2.4` to be published. It includes everything listed
under `0.2.5`, which was tagged but never published.

### Security

- Resolved high and critical `pnpm audit` advisories that blocked `v0.2.5`
  release gates: pinned transitive `cross-spawn` to `7.1.2` and upgraded
  `@sveltejs/kit` to `3.5.2` (with `@sveltejs/adapter-static` `4.0.1`,
  `@sveltejs/vite-plugin-svelte` `7.3.3`, and `vite` `8.4.2`, migrating
  `svelte.config.js` into `apps/web/vite.config.ts` and updating the service
  worker to `$app/env` + `$app/manifest`).

## [0.2.5] - 2026-12-12

### Added

- Paste screenshots and raster images directly from the clipboard into the note
  editor (in both view and edit modes), into the new-note composer with inline
  previews and atomic multi-attachment saving, or anywhere on the main note grid
  to create a new note immediately.
- Experimental Firefox MV3 web clipper extension (`extensions/firefox-clipper`)
  that encrypts and saves the current page as a note with one click using a
  read-write service bundle.

### Changed

- The release workflow now needs one manual approval instead of three. Only
  `promote_image` (the job that creates the public image tags and release
  draft) uses the protected `release` environment; staging pushes untagged
  digests and the final publish job only verifies what promotion vouched for.

### Security

- Runtime OpenSSL packages are pinned to `3.5.10-r0`. Alpine 3.24 replaced
  `3.5.9-r0` with this update, so the old pin no longer installed and the
  container build failed.
- Runtime BusyBox packages (`busybox`, `busybox-binsh`, `ssl_client`) are
  pinned to `1.37.0-r32`, which fixes CVE-2026-140044 (HIGH) in the base
  image's `1.37.0-r31`.

## [0.2.4] - 2026-11-12

### Added

- The new-note composer takes focus when the notes view opens (on launch, after
  unlock, and when returning from Trash) on devices with a hover-capable fine
  pointer, so you can open UnKeep, paste and save straight away. Phones and
  tablets are excluded to avoid raising the on-screen keyboard on every launch.
- Ctrl+Enter (Cmd+Enter on macOS) saves the note and leaves the composer open,
  empty and focused for the next paste. Esc still saves and closes the
  composer. The shortcut is listed in the `?` shortcuts dialog.

### Changed

- Pull request CI now checks the Node base image's provenance, runtime package
  pins and Node release signature whenever the Dockerfile or the
  corresponding-source script changes, so a base-image bump no longer first
  fails during a release. The release signature is now accepted from the
  `nodejs/docker-node` release key list at the pinned recipe commit instead of
  a single key, and the zlib mirror fallback now handles two-part versions.

## [0.2.3] - 2026-11-08

The first release since `0.2.1` to be published. It includes everything listed
under `0.2.2`, which was tagged but never published.

### Fixed

- The release workflow's corresponding-source bundle now pins the refreshed
  Node base image's source provenance (the `nodejs/docker-node` recipe commit
  and the Node release signing key) and accepts the patched `musl-utils` and `zlib` runtime package pins, so the
  bundle covers the packages actually in the image. The `0.2.2` release run
  stopped at this check before publishing anything.

## [0.2.2] - 2026-11-08

Maintenance release: a refreshed and patched base image, a shorter README and
self-hosting guide, and updated build tooling.

### Changed

- Refreshed the Node base image and updated development dependencies and
  GitHub Actions.
- CI and release jobs now run on `ubuntu-24.04` instead of `ubuntu-latest`.
- Shorter README and self-hosting guide. Reference material moved to new
  [configuration](docs/configuration.md), [architecture](docs/architecture.md),
  and [upgrading from previews](docs/upgrading.md) pages.

### Security

- The relay image's Node base image is refreshed, and the Dockerfile now pins
  patched `musl-utils` (`1.2.6-r3`) and `zlib` (`1.4-r0`) Alpine packages
  alongside the patched OpenSSL packages. These ship in the image.
- Updated `vitest`, `brace-expansion`, and `postcss-selector-parser` to
  patched releases. These are build and test tooling and are not shipped in
  the relay image.

## [0.2.1] - 2026-10-21

The first stable release, and the first published image since `0.2.0-rc.4`.
It includes everything listed under `0.2.0-rc.5` and `0.2.0`, which were
tagged but never published.

### Added

- **Unraid support** — documented Unraid settings and a Community
  Applications template. Started as root with `PUID`/`PGID`, the relay gives
  its data directory to that user and permanently drops to it before opening
  the database, so the appdata folder needs no manual `chown`. The running
  relay has no capabilities and runs on a read-only root filesystem, as in the
  Compose deployment.
- **Keep-style link previews** on note cards and in the editor, opt-in with
  `UNKEEP_LINK_PREVIEWS=1`. The relay fetches only public destinations, with
  bounds on time, size, redirects, rate, and concurrency. Previews are cached
  per browser and never synced.
- **Keyboard shortcuts** — `?` lists them, `/` focuses search, `n` starts a
  note, arrow keys move between notes, `Enter` opens one, `p` pins it, and
  `Delete` moves it to Trash with Undo. Shortcuts never permanently delete
  notes, and `Enter` keeps its normal action on a focused button or link.
- **Pin and colour controls** while composing a new note, with the toolbar
  order aligned to the editor.
- **Stable releases** — `vX.Y.Z` tags publish a non-prerelease GitHub release
  and move the `X.Y` and `latest` image tags when no higher stable release
  exists.

### Changed

- Opening UnKeep on a plain-HTTP, non-local address now shows an "UnKeep
  needs HTTPS" page instead of stalling on "Opening your vault…".
- The relay stops at startup with an `UNKEEP_DATA_DIR is not usable` message
  naming the UID and GID to `chown` to when its data directory or database is
  not writable.
- Relay storage quotas are enforced across live records and attachment
  stages together, and relay requests from clients have bounded deadlines
  while uncertain mutations still replay exactly.

### Fixed

- Concurrent local edits from stale tabs or queued snapshots are preserved as
  conflict copies instead of overwriting durable edits.
- Typing a title right after opening the composer no longer moves focus to
  the note body mid-word.
- URLs in notes open when activated.
- Runtime OpenSSL packages are pinned to the patched `3.5.9-r0`.

## [0.2.0] - 2026-10-21 (not published)

This tag stopped at release staging before any image tag or GitHub release
was created: binding the container sources ran `apk add` inside the staged
non-root image. Its changes ship in `0.2.1`, which reads the staged image's
package database as shipped.

## [0.2.0-rc.5] - 2026-08-18 (not published)

This tag failed release validation before any external write; its changes
ship in `0.2.0`.

### Added

- **Recoverable Trash** — notes move to Trash with an Undo action and can be
  restored; the note record schema advances to version 2 (forward-only
  migration, `schemaVersion: 2`).
- **Native note sharing** from the expanded editor — Open in Obsidian, copy as
  Markdown or plain text, download `.md`, alongside the unencrypted Quick Send
  link.
- **Delete action in the expanded note editor** with duplicate-mutation
  protection while persistence is pending.
- **Pin icon fix** in note cards.

### Changed

- Notes navigation redesigned around the Trash picker and selection UI (the
  full-card edit target no longer blocks the action toolbar for pointer
  users).

## [0.2.0-rc.4] - 2026-08-13

### Fixed

- Build architecture-independent application assets on the native builder
  platform, avoiding QEMU crashes during arm64 release-image publication.

## [0.2.0-rc.3] - 2026-08-13

### Changed

- Consolidated draft prerelease creation and immutable GHCR promotion into one
  protected job so both operations share the same short-lived GitHub token.

## [0.2.0-rc.2] - 2026-08-13

### Changed

- Removed npm publication entirely. Workspace packages are private and the
  supported release surface is GitHub Releases plus GHCR container images.
- Replaced the GitHub Packages REST inventory check with an authenticated,
  fail-closed registry manifest check before immutable GHCR tags are written.

## [0.2.0-rc.1] - 2026-07-30

The first public preview of the current self-hosted relay architecture. It is
intended for one person using trusted devices and agents, not multi-user
collaboration.

### Added

- A self-hosted Node.js and SQLite relay that stores encrypted notes,
  attachments, revisions, tombstones, and credential hashes.
- The framework-independent `@unkeep/client` encrypted-sync SDK.
- The `unkeep` CLI for pairing, note CRUD, synchronization, credential
  provisioning, stable JSON output, and encrypted clipboard transfer.
- Browser and terminal device pairing, service credentials for automation,
  device revocation, and operator recovery.
- Read-only-by-default and explicitly read-write service-credential scopes,
  issuer tracking, recursive device-lineage revocation, and an emergency
  revoke-all recovery path.
- Recovery-kit v2, bound to a relay instance, with an explicit legacy-kit
  migration flow.
- General file attachments, complete vault export and restore, and more robust
  Google Keep Takeout imports.
- An installable local-first PWA with an offline application shell and
  operating-system share-target support.
- Documentation for self-hosting and using UnKeep as an agent scratchpad.
- A published-image Compose example, reproducible third-party license notices,
  SBOM and provenance assets, and fail-closed dependency and container
  vulnerability gates for release candidates.

### Changed

- Replaced the earlier selectable cloud-adapter product flow with a local
  IndexedDB working copy synchronized through the encrypted UnKeep relay.
- Bundled the web app, relay, and CLI in the Docker image.
- Added optimistic record revisions, durable idempotent mutation replay,
  conflict preservation, poison-record quarantine, and vault-scoped local
  state.
- Upgraded the relay to protocol 3: new attachment ciphertext is staged
  privately and the exact sorted attachment manifest plus note is published in
  one atomic mutation. Legacy direct creation now fails with an upgrade hint.
- Made attachment staging, note/outbox writes, import leases and receipts,
  tombstone application, and sync acknowledgement durable across interruption
  and concurrent browser tabs.
- Made browser and CLI compound mutations recover exact encrypted payloads,
  content hashes, and completion handles across lost responses, conflicts,
  process restarts, and credential replacement.
- Clarified the supported `0.x` package and CLI boundaries; legacy Git, S3,
  local Markdown, and selectable-adapter exports remain experimental.
- Improved mobile layout, themes, application icons, links in note text,
  attachment handling, and recovery lifecycle behavior.

### Security

- Kept vault keys and plaintext records client-side; relay records use
  context-bound AES-256-GCM envelopes.
- Separated setup, operator-recovery, device, and service authorization roles.
- Added independently derived pairing fingerprints, hash-only idempotent
  consume receipts, restart-safe finalization, and invalidation of outstanding
  approvals when their approving device is revoked.
- Made wrapped-key, fingerprint, and identity writes atomic, and made browser
  rollback and local access removal transactional across key and session
  state, with compare-and-swap fencing so a cancelled pairing cannot overwrite
  a newer tab's state.
- Required the exact pending pairing marker to remain current through relay
  activation, so a concurrent clear or replacement cannot be reported as a
  ready session or combine one vault key with another session; a cleared
  in-flight activation also attempts bounded self-revocation.
- Propagated disconnect and forget operations across open browser tabs with a
  secret-free signal, while comparing the exact durable session so stale
  notifications cannot discard newly paired replacement access.
- Bound setup, recovery, and pairing to the relay instance observed by the
  client. Joining devices generate their credentials locally; the relay stores
  only a hash, grants no pre-consume API access, and reserves device IDs without
  replacing active or revoked devices.
- Associated newly issued service credentials with their device issuer for
  revocation and incident response.
- Serialized credential revalidation with record writes and credential
  issuance so revocation wins against already-started slow requests.
- Bound durable retry roots to the exact credential that created them. A
  replacement credential must authenticate to the same vault and explicitly
  replay the exact pending ciphertext; invalid and read-only credentials cannot
  erase another credential's retry state.
- Required optimistic base revisions, made attachment identifiers immutable,
  and atomically cascaded note tombstones to their attachments.
- Bounded private attachment stages by shared storage quotas, a ten-minute
  inactivity window, a 1,000-stage bundle limit, and a maximum one-day
  continuous retention epoch while refreshing active sequential uploads
  together.
- Committed attachment removal and its predecessor snapshot to the local note
  outbox before destructive work, retained the bytes through note and
  attachment acknowledgement, and made crash/restart replay preserve the
  required final-note-before-delete order.
- Aligned relay routes, SQLite guards, and clients on one bounded record-ID
  protocol, with a fail-closed pre-upgrade check for unusable legacy rows.
- Bounded encrypted bytes, record and attachment rows, long-lived device and
  service-credential registries, pending pairings, and replay receipts inside
  the same SQLite transactions that grow them.
- Required generated-length setup and operator-recovery tokens, compared them
  through fixed-length digests, bounded failed online guesses per network
  source and globally, and capped configured pairing lifetimes at one day.
  Existing shorter administrative-token configuration must be rotated before
  upgrading.
- Removed retired raw pairing credentials from SQLite free pages and WAL files
  during a fail-closed startup migration.
- Added strict decrypted-note normalization and safer browser and terminal
  rendering for content written by agents or other clients.
- Persisted only bounded record identity, revision, and reason metadata when a
  remote note cannot be decrypted or normalized, allowing later valid changes
  to continue without storing plaintext or raw exception text.
- Made CLI clipboard uploads use bounded reads, a private durable staging
  intent, credential-aware exact replay, conflict-aware note merging, fresh
  identities when an old credential still reserves a stage, and
  final-note-before-delete cleanup after interruption.
- Added public vulnerability-reporting guidance and an explicit threat model.

### Known limitations

- An active relay can alter the web client it serves and can interfere with
  pairing, freshness, and availability. See the
  [threat model](https://github.com/BrettKinny/UnKeep/blob/v0.2.0-rc.1/THREAT_MODEL.md).
- Every paired device and provisioned agent bundle has the vault master key.
  Revocation cannot erase previously copied data or rotate that key.
- Android Web Share Target privacy depends on an active installed service
  worker. A missing worker causes a rejected network fallback, but the
  plaintext body has already reached the reverse-proxy boundary.
- There is no multi-user model, live collaboration, history browser, trash
  browser, scheduled backup service, or in-place master-key rotation.
- Release candidates are preview software. Only the latest published candidate
  receives security fixes; upgrade instead of expecting backports.

## [0.1.1] - 2026-04-28

### Added

- An initial Vitest suite.

### Changed

- Reworked introductory documentation and corrected the clone URL.
- Fixed package export resolution for the Vercel build.
- Removed stale status documentation.

## [0.1.0] - 2026-03-08

### Added

- Initial SvelteKit notes PWA with note and checklist editing, search, labels,
  colors, pinning, archiving, dark mode, import, Quick Send, and experimental
  local and remote storage adapters.

### Security

- Initial client-side encryption and input-hardening work.

[Unreleased]: https://github.com/BrettKinny/UnKeep/compare/v0.2.8-rc.2...HEAD
[0.2.8-rc.2]: https://github.com/BrettKinny/UnKeep/compare/v0.2.8-rc.1...v0.2.8-rc.2
[0.2.8-rc.1]: https://github.com/BrettKinny/UnKeep/compare/v0.2.7...v0.2.8-rc.1
[0.2.7]: https://github.com/BrettKinny/UnKeep/compare/v0.2.6...v0.2.7
[0.2.6]: https://github.com/BrettKinny/UnKeep/compare/v0.2.4...v0.2.6
[0.2.5]: https://github.com/BrettKinny/UnKeep/compare/v0.2.4...v0.2.5
[0.2.4]: https://github.com/BrettKinny/UnKeep/compare/v0.2.3...v0.2.4
[0.2.3]: https://github.com/BrettKinny/UnKeep/compare/v0.2.1...v0.2.3
[0.2.2]: https://github.com/BrettKinny/UnKeep/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/BrettKinny/UnKeep/compare/v0.2.0-rc.4...v0.2.1
[0.2.0-rc.4]: https://github.com/BrettKinny/UnKeep/compare/v0.2.0-rc.3...v0.2.0-rc.4
[0.2.0-rc.3]: https://github.com/BrettKinny/UnKeep/compare/v0.2.0-rc.2...v0.2.0-rc.3
[0.2.0-rc.2]: https://github.com/BrettKinny/UnKeep/compare/v0.2.0-rc.1...v0.2.0-rc.2
[0.2.0-rc.1]: https://github.com/BrettKinny/UnKeep/compare/v0.1.1...v0.2.0-rc.1
[0.1.1]: https://github.com/BrettKinny/UnKeep/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/BrettKinny/UnKeep/releases/tag/v0.1.0
