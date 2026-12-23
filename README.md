# Pilot on vAll: Chrome extension

Drive your own Chrome from [Pilot on vAll](https://pilot.vall.fyi): tabs, page actions, screenshots, console capture,
recorded workflows and a bring-your-own-key AI agent. This repo holds the extension:

- `extension/`: the Manifest V3 Chrome extension. It keeps one outbound WebSocket to `wss://pilot.vall.fyi/ws` and
  runs the commands Pilot sends. Page actions only run in tabs where you enabled control from the popup.

## Keys

Sign in at https://pilot.vall.fyi and open **Settings → API keys**:

- an **Extension** key (`pilot:connect`) for each browser,
- a **CLI & API** key (`pilot:read pilot:run`) for scripts (`vall pilot`, the REST API).

## Install the extension

1. Download `pilot-extension.zip` from the [latest release](https://github.com/vall-fyi/pilot/releases/latest) and
   unzip it into a folder you keep.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick that folder.
3. Open the extension's **Options**, paste your Extension key, name the browser, keep the server
   `wss://pilot.vall.fyi/ws`, and save. The browser shows up under **Browsers** in Pilot.
4. Before Pilot can click or type in a tab, open the popup in that tab and enable control.
5. Ctrl/⌘+Shift+U opens the side panel: chat with the agent about the page you're on.

To update, unzip the new release over the same folder and press reload on `chrome://extensions`.

## From the command line

The CLI is `vall pilot` in the [vAll CLI](https://vall.fyi/docs/pilot/cli) (`curl -fsSL https://vall.fyi/install.sh | sh`
or `npm i -g @vall.fyi/cli`, then `vall login`). The `pilot` binaries that earlier releases carried are retired.

## Build from source

```sh
bun install
bun run check        # typecheck the extension
bun run build:ext    # → extension/dist, load it unpacked
bun run build        # → dist/: pilot-extension.zip, SHA256SUMS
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
