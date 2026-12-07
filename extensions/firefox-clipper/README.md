# UnKeep Clipper for Firefox

Works in Firefox 128+ and Firefox-based browsers such as Zen, LibreWolf and
Floorp.

One-click clipping of the current page into your UnKeep vault. The note is
encrypted in the browser with `@unkeep/client`, the same code the PWA and CLI
use, so the relay only ever sees ciphertext.

What a clip contains:

- **Title:** the page title (or the link text when you clip a link).
- **Content:** any selected text, otherwise the page's meta description,
  followed by the URL.
- **Labels:** `clipped` by default. You can change this in settings.

Ways to clip: the toolbar button, **Ctrl+Shift+U**, or the right-click menu
(**Clip page**, **Clip selection** or **Clip link to UnKeep**). A green ✓ on the
button means the clip was saved. A red ! and a notification mean it failed.

## Build

```sh
pnpm install && pnpm build:packages
node extensions/firefox-clipper/build.mjs      # → dist/ and unkeep-clipper.xpi
pnpm test:clipper                           # unit tests + a round trip through a real relay
```

## Install

- **To try it (removed when the browser restarts):** open `about:debugging#/runtime/this-firefox`,
  click **Load Temporary Add-on**, and choose `dist/manifest.json`.
- **To keep it installed:** release builds only accept signed add-ons. Sign the
  extension as *unlisted* on addons.mozilla.org, which is free and doesn't publish
  it. Then install the `.xpi` you get back:
  ```sh
  npx web-ext sign --source-dir extensions/firefox-clipper/dist --channel unlisted \
    --api-key "$AMO_JWT_ISSUER" --api-secret "$AMO_JWT_SECRET"
  ```
  Zen, Firefox Developer Edition, Nightly and ESR honour
  `xpinstall.signatures.required = false` in `about:config`; there you can
  install `unkeep-clipper.xpi` directly from `about:addons` instead. Release and
  beta Firefox ignore that setting.

## Connect it

On a machine that's already paired:

```sh
unkeep provision --name "firefox clipper" --scope read-write
```

The first click opens the settings page. Paste the bundle and press **Save**,
then allow access to your relay's origin when the browser asks. The clipper only
needs host access to that one origin. It reads pages through `activeTab`, so it
can only read a tab when you click or use the shortcut there.

## Security

The bundle's `UNKEEP_VAULT_KEY` decrypts the whole vault. The extension keeps it
in `browser.storage.local`, so treat this browser profile like a paired device.
To cut off access, run `unkeep credentials revoke <id>` (see
`docs/agent-scratchpad.md` for what revocation does and doesn't undo). The
clipper only creates new notes. It never pulls or decrypts existing ones.
