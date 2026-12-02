# Pilot on vAll: Chrome extension and CLI

Drive your own Chrome from [Pilot on vAll](https://pilot.vall.fyi): tabs, page actions, screenshots, console capture,
recorded workflows and a bring-your-own-key AI agent. This repo holds the two clients:

- `extension/`: the Manifest V3 Chrome extension. It keeps one outbound WebSocket to `wss://pilot.vall.fyi/ws` and
  runs the commands Pilot sends. Page actions only run in tabs where you enabled control from the popup.
- `cli/pilot.ts`: the `pilot` CLI for Pilot's REST API (`https://pilot.vall.fyi/api/v1`).

## Keys

Sign in at https://pilot.vall.fyi and open **API & CLI**:

- an **Extension** key (`pilot:connect`) for each browser,
- a **CLI & API** key (`pilot:read pilot:run`) for the CLI and scripts.

## Install the extension

1. Download `pilot-extension.zip` from the [latest release](https://github.com/vall-fyi/pilot/releases/latest) and
   unzip it into a folder you keep.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick that folder.
3. Open the extension's **Options**, paste your Extension key, name the browser, keep the server
   `wss://pilot.vall.fyi/ws`, and save. The browser shows up under **Browsers** in Pilot.
4. Before Pilot can click or type in a tab, open the popup in that tab and enable control.

To update, unzip the new release over the same folder and press reload on `chrome://extensions`.

## Install the CLI

A standalone binary (no runtime needed), from the latest release:

```sh
# linux-x64, linux-arm64, darwin-x64 or darwin-arm64
curl -fsSL -o ~/.local/bin/pilot https://github.com/vall-fyi/pilot/releases/latest/download/pilot-linux-x64
chmod +x ~/.local/bin/pilot
```

Or with [Bun](https://bun.sh): download `pilot.js` and run `bun pilot.js`, or run `bun cli/pilot.ts` from a checkout.
macOS binaries aren't notarized: `xattr -d com.apple.quarantine ~/.local/bin/pilot` if Gatekeeper blocks it.
`SHA256SUMS` in each release lists the checksums.

## Use the CLI

```sh
export PILOT_TOKEN=vk_live_…            # a CLI & API key; PILOT_URL defaults to https://pilot.vall.fyi
pilot browsers
pilot tabs                              # one browser of yours online → no --browser needed
pilot open https://example.com
pilot screenshot --tab 12               # stored in vAll storage, prints its URL
pilot text --tab 12
pilot click --tab 12 --selector "button.submit"
pilot workflows
pilot run-workflow wf_… --tab 12
pilot ask "Why is this page broken?" --tab 12      # read-only; --mode approve|auto lets it act
pilot help
```

## Build from source

```sh
bun install
bun run check        # typecheck the extension and the CLI
bun run build:ext    # → extension/dist, load it unpacked
bun run build        # → dist/: pilot-extension.zip, pilot.js, pilot-<os>-<arch>, SHA256SUMS
```

Pushing a `v*` tag runs the same build in GitHub Actions and attaches `dist/*` to a GitHub release.

## Permissions

The extension asks for `tabs`, `activeTab`, `scripting`, `debugger`, `downloads`, `notifications`, `webNavigation`,
`alarms`, `storage` and access to all sites, because Pilot can work on any page you open. Its content script captures
console errors and warnings (Pilot keeps them 7 days). Tab management and screenshots work on any tab; page actions
(click, type, scroll, …) only in tabs where you enabled control; debugger features (network capture) only when you turn
them on in Options, with auth and cookie headers redacted in the browser.

## License

MIT, see [LICENSE](LICENSE). Made by [vAll](https://vall.fyi).
