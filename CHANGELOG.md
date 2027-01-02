# Changelog

All notable changes to Postly will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.9.0](https://github.com/dever-labs/postly/compare/v0.8.4...v0.9.0) (2027-01-02)


### Features

* **a11y:** keyboard navigation, focus management and contrast fixes ([#302](https://github.com/dever-labs/postly/issues/302)) ([5cf463c](https://github.com/dever-labs/postly/commit/5cf463ccd2712753e10f70585069b8f1525720e0))
* **auth:** API key, Digest and AWS Signature V4 authentication ([#288](https://github.com/dever-labs/postly/issues/288)) ([efe601a](https://github.com/dever-labs/postly/commit/efe601a41454a810cf9ed03de915ba0550e8e9fd))
* **backstage:** oauth sign-in via client id metadata document and postly:// deep links ([#338](https://github.com/dever-labs/postly/issues/338)) ([16069f2](https://github.com/dever-labs/postly/commit/16069f2b7289b50f80e6b0190d0ecf1d7f7a3c2f))
* **curl:** import and export cURL, copy as cURL ([#280](https://github.com/dever-labs/postly/issues/280)) ([cbc3125](https://github.com/dever-labs/postly/commit/cbc3125d1d0fa9f51e0cfd01ba46b47863b8e11f)), refs [#264](https://github.com/dever-labs/postly/issues/264)
* duplicate requests, folders, collections and environments ([#415](https://github.com/dever-labs/postly/issues/415)) ([78b0fb6](https://github.com/dever-labs/postly/commit/78b0fb6e2a9a25fab4927f12846598e0cf59b08f))
* **editor:** keep the URL and Params in step, and support path parameters ([#427](https://github.com/dever-labs/postly/issues/427)) ([56e7a68](https://github.com/dever-labs/postly/commit/56e7a6869d55b87c72fcb66af8d5b6263bc72ff0))
* **environments:** show and switch the environment next to the request ([#416](https://github.com/dever-labs/postly/issues/416)) ([ec801f9](https://github.com/dever-labs/postly/commit/ec801f94e4e7f5e47e0023bd7027e70ada98cd83)), refs [#388](https://github.com/dever-labs/postly/issues/388)
* **extract:** post-response rules that save response values into variables ([#285](https://github.com/dever-labs/postly/issues/285)) ([7a843df](https://github.com/dever-labs/postly/commit/7a843df66e9dea5cdc5f1fed6020665781d22aec))
* **history:** keep a searchable history of sent requests ([9e1bee0](https://github.com/dever-labs/postly/commit/9e1bee086c91580e27515780140888a28bd94d05)), refs [#254](https://github.com/dever-labs/postly/issues/254)
* **history:** searchable request history ([eb011ce](https://github.com/dever-labs/postly/commit/eb011ce50dd03d3d2d79e463e765b7e4affe2551))
* **http:** cookie jar with per-environment storage, Cookies tab and manager ([#283](https://github.com/dever-labs/postly/issues/283)) ([842e7b6](https://github.com/dever-labs/postly/commit/842e7b6cf81dc2bef1f81a2103840fa6114fb6d8)), refs [#258](https://github.com/dever-labs/postly/issues/258)
* **http:** per-collection, folder and request timeout and redirect overrides ([#291](https://github.com/dever-labs/postly/issues/291)) ([579dde1](https://github.com/dever-labs/postly/commit/579dde1b867fc7fddff8c432ce4620d24b86be81))
* **http:** Server-Sent Events and streaming responses ([#287](https://github.com/dever-labs/postly/issues/287)) ([2fd1e9b](https://github.com/dever-labs/postly/commit/2fd1e9bee274f9fd3c38b0fc365606f6d27388b2))
* **import:** import environments from Insomnia, Bruno, OpenAPI and Postman v3 ([#306](https://github.com/dever-labs/postly/issues/306)) ([c454ffa](https://github.com/dever-labs/postly/commit/c454ffa4f714029d5809c5283fb28d63e0b02268))
* **import:** import OpenAPI 3.x and Swagger 2 documents from file or URL ([#303](https://github.com/dever-labs/postly/issues/303)) ([2a53f31](https://github.com/dever-labs/postly/commit/2a53f3175b7d31c2f0d7d95ea3364c54e1e469e2))
* **import:** import Postman, Insomnia and Bruno collections ([#305](https://github.com/dever-labs/postly/issues/305)) ([dcdd7f7](https://github.com/dever-labs/postly/commit/dcdd7f7e8f3510b8cd6f09ba660cea474e3c00bb))
* **navigation:** working set and back/forward instead of tabs ([b6413fa](https://github.com/dever-labs/postly/commit/b6413fafc909b9f3dfb7c778ca95fbc3029dc664))
* **navigation:** working set and back/forward instead of tabs ([c1af86a](https://github.com/dever-labs/postly/commit/c1af86aa0c79ebc32dd09cd1f16dc33d838014b6)), refs [#255](https://github.com/dever-labs/postly/issues/255)
* **palette:** add Ctrl/Cmd+K command palette ([88b8b09](https://github.com/dever-labs/postly/commit/88b8b09b8ed9d3170c11da668f695d50e9e0ce3f)), refs [#270](https://github.com/dever-labs/postly/issues/270)
* **palette:** Ctrl/Cmd+K command palette ([13f0144](https://github.com/dever-labs/postly/commit/13f01449bc0c72b554162872ca9ca6bfdc7a58cb))
* **palette:** show keyboard hints in the footer ([4076948](https://github.com/dever-labs/postly/commit/40769486958ec72c3083c87ab346756db6857176))
* **proxy:** add system and manual proxy support ([5e8507b](https://github.com/dever-labs/postly/commit/5e8507b38755d18531c7b480a9f7ee8d76970b63))
* **proxy:** add system and manual proxy support ([4b38d70](https://github.com/dever-labs/postly/commit/4b38d708fec6d64306039054ab455ff784b1772e)), refs [#256](https://github.com/dever-labs/postly/issues/256)
* **response:** explain why a request failed ([#417](https://github.com/dever-labs/postly/issues/417)) ([95d8f93](https://github.com/dever-labs/postly/commit/95d8f93d34a77823c1c62d767872c87c9dc8ac6e)), refs [#391](https://github.com/dever-labs/postly/issues/391)
* **response:** filter a JSON response by path ([#426](https://github.com/dever-labs/postly/issues/426)) ([fb8258b](https://github.com/dever-labs/postly/commit/fb8258bfa03870e2f3255d230b7b5ca761467112))
* **response:** save, copy and preview response bodies ([#301](https://github.com/dever-labs/postly/issues/301)) ([ef4ac5a](https://github.com/dever-labs/postly/commit/ef4ac5ad3c9b390a2b4f9fdfef0c71cb558c0964))
* **shortcuts:** central keyboard shortcuts and cheat sheet ([#279](https://github.com/dever-labs/postly/issues/279)) ([6faf45d](https://github.com/dever-labs/postly/commit/6faf45d7c9d096358df1d9e8af0a2f25ea6c9584))
* **snippets:** copy requests as fetch, axios, Python, Go and C# code ([#282](https://github.com/dever-labs/postly/issues/282)) ([5d6e0e7](https://github.com/dever-labs/postly/commit/5d6e0e784597dc6bc9023702c53f1460376c625d)), refs [#265](https://github.com/dever-labs/postly/issues/265)
* **tls:** client certificates (mTLS) and custom CA bundles ([#286](https://github.com/dever-labs/postly/issues/286)) ([96caf62](https://github.com/dever-labs/postly/commit/96caf6259600862a06a08a65ec89a7fba05368ab))
* **ui:** offer ways to start in a new app ([#420](https://github.com/dever-labs/postly/issues/420)) ([f6493dc](https://github.com/dever-labs/postly/commit/f6493dcf286661b5906967479816ce97425e8fa7))
* **ui:** show the response beside the request ([#419](https://github.com/dever-labs/postly/issues/419)) ([58834ff](https://github.com/dever-labs/postly/commit/58834ff82818c8db8267d7aa9ff1f67a3c1331d5))
* **ui:** zoom and adjustable text size in editors ([#425](https://github.com/dever-labs/postly/issues/425)) ([6f6668c](https://github.com/dever-labs/postly/commit/6f6668c74caefdf803cd38fffa2b405433238065))
* **variables:** global and collection variables with built-in dynamic variables ([#284](https://github.com/dever-labs/postly/issues/284)) ([dc611bc](https://github.com/dever-labs/postly/commit/dc611bc55c324c11680a8de1d0cc8a9e1f602e90))
* **window:** remember size and position ([#422](https://github.com/dever-labs/postly/issues/422)) ([bfd626d](https://github.com/dever-labs/postly/commit/bfd626d3cdcb2c4c0d8b8a7392ff735f3f7eda2f)), refs [#387](https://github.com/dever-labs/postly/issues/387)


### Bug Fixes

* **ai:** show provider errors, and stop depending on a fixed list of models ([#418](https://github.com/dever-labs/postly/issues/418)) ([bf9dd53](https://github.com/dever-labs/postly/commit/bf9dd53576f11482f05ed4644ac027fefdcf3109))
* **db:** delete what belongs to deleted folders, environments and integrations ([#414](https://github.com/dever-labs/postly/issues/414)) ([a3e7c35](https://github.com/dever-labs/postly/commit/a3e7c35e188085266ab24908e93c6c3b92fec913))
* **db:** open databases from 0.7.1 and earlier after the first start ([#413](https://github.com/dever-labs/postly/issues/413)) ([1c87e50](https://github.com/dever-labs/postly/commit/1c87e507bf23cd69934eaf9e88758773d57b572e))
* **delete:** undo deleted requests, and ask before deleting folders and environments ([#412](https://github.com/dever-labs/postly/issues/412)) ([793df03](https://github.com/dever-labs/postly/commit/793df0327c0406ab1a989b6ed6df9733cfa278fc)), refs [#386](https://github.com/dever-labs/postly/issues/386)
* **deps:** patch dompurify, js-yaml and semver ([#371](https://github.com/dever-labs/postly/issues/371)) ([9dde385](https://github.com/dever-labs/postly/commit/9dde38592db4a002ee76e2c512ca8f3d17421c41))
* **deps:** patch dompurify, undici, follow-redirects, fast-uri, ip-address ([#341](https://github.com/dever-labs/postly/issues/341)) ([52bbde5](https://github.com/dever-labs/postly/commit/52bbde55ccfd6710c5fcc095ce48c45b01fe7f46))
* **git:** accept Postly's git environment and explain when git is missing ([#289](https://github.com/dever-labs/postly/issues/289)) ([0d6310c](https://github.com/dever-labs/postly/commit/0d6310cb86e18f8601abcfb09008483b90fa13c0))
* **git:** ask to commit new requests however they are created ([#423](https://github.com/dever-labs/postly/issues/423)) ([768d077](https://github.com/dever-labs/postly/commit/768d0779be7d3d5b97bf746618532d39f4918abe))
* **history:** mask non-string secrets, tolerate bad escapes, unify param rule ([1156d82](https://github.com/dever-labs/postly/commit/1156d82e6a45fc096d16dfa835ccefc74334e12c))
* **history:** mask secret params and body fields before storing ([af80f7d](https://github.com/dever-labs/postly/commit/af80f7dd5fb469ed7a7fada9fe804cf1b7c89020))
* **http:** send Params-tab entries with the request ([#281](https://github.com/dever-labs/postly/issues/281)) ([dda565f](https://github.com/dever-labs/postly/commit/dda565fd5a694dddc07434813766658f817900da))
* **layout:** draggable update header and correct window-button placement per OS ([#290](https://github.com/dever-labs/postly/issues/290)) ([0cd0ff2](https://github.com/dever-labs/postly/commit/0cd0ff2c41bdf048b71d3930cec7849c1fa4900d))
* **navigation:** back from a history request returns to the last real request ([67e4f5c](https://github.com/dever-labs/postly/commit/67e4f5c5336c675b1585619b8b05471efea7ad3e))
* packaged app opened a blank window, and could lose its database on Windows and macOS ([#377](https://github.com/dever-labs/postly/issues/377)) ([22e5c8d](https://github.com/dever-labs/postly/commit/22e5c8d20382e44c995be34d348f7e02aa1176b3))
* per-request cancel, connection cleanup, settings deep-links and git overlay coverage ([#310](https://github.com/dever-labs/postly/issues/310)) ([0790b03](https://github.com/dever-labs/postly/commit/0790b03fa344ce57827da551e11e21702102ef9c))
* **proxy:** strip embedded URL credentials, match IPv6 and CIDR bypass entries ([45b40d8](https://github.com/dever-labs/postly/commit/45b40d8e540ec049ebe1da39b00398813bcdb663))
* **request:** send requests the way they were entered ([#409](https://github.com/dever-labs/postly/issues/409)) ([0064f07](https://github.com/dever-labs/postly/commit/0064f076574451c1a6d1f0f92032a695659ceabb))
* **response:** keep each response with the request it belongs to ([#408](https://github.com/dever-labs/postly/issues/408)) ([b0e4aac](https://github.com/dever-labs/postly/commit/b0e4aac7d113a4a48d3ae9af49320a07a53ac393)), refs [#378](https://github.com/dever-labs/postly/issues/378) [#389](https://github.com/dever-labs/postly/issues/389)
* **security:** keep the AI API key in the main process ([725b7d3](https://github.com/dever-labs/postly/commit/725b7d39f293277b4bbd73eb126c3c54634844ed))
* **security:** resolve code scanning and dependency alerts ([#376](https://github.com/dever-labs/postly/issues/376)) ([8e297fe](https://github.com/dever-labs/postly/commit/8e297fe122f5a8c3d0c5206bbcc89e75db88b59a))
* **ui:** align working set actions; clearer history rows ([046263e](https://github.com/dever-labs/postly/commit/046263e1848af936f76ddc5860953c93ddf827cf))
* **ui:** keep URLs readable in the light theme and follow the OS theme ([#410](https://github.com/dever-labs/postly/issues/410)) ([256d759](https://github.com/dever-labs/postly/commit/256d759ceff0c2ef0a8c5a212846fb8781112542)), refs [#381](https://github.com/dever-labs/postly/issues/381)


### Performance Improvements

* bound response and message memory, coalesce DB writes, narrow store selectors ([#311](https://github.com/dever-labs/postly/issues/311)) ([04bbc2a](https://github.com/dever-labs/postly/commit/04bbc2aac759c18a55715a6876bc7fa5aebdf7cb))

## [0.8.4](https://github.com/dever-labs/postly/compare/v0.8.3...v0.8.4) (2026-10-08)


### Performance Improvements

* **startup:** lazy-load Monaco and heavy services, defer update check ([0c93cf7](https://github.com/dever-labs/postly/commit/0c93cf735e15907c9e49ca057131a52eb3a7fa84))
* **startup:** lazy-load Monaco and heavy services, defer update check ([bde3061](https://github.com/dever-labs/postly/commit/bde3061a87c515225aae7a2b51b9d6c32ec51c6e))
* **startup:** trim Monaco, overlap sql.js init, skip no-op DB rewrite ([f417932](https://github.com/dever-labs/postly/commit/f417932a8993dc0b50ea658eca5e6bc1eb41c534))

## [0.8.3](https://github.com/dever-labs/postly/compare/v0.8.2...v0.8.3) (2026-10-08)


### Bug Fixes

* **backstage:** preserve OAuth token across Save after sign-in ([#211](https://github.com/dever-labs/postly/issues/211)) ([60f6648](https://github.com/dever-labs/postly/commit/60f664894788868bcadd675dc529f0a197d361ec))
* **csp:** allow remote styles and fonts so the HTML response preview renders ([bcb640e](https://github.com/dever-labs/postly/commit/bcb640ed5a6894f70ca5212d47627caa8843aa3c))
* **db:** flush on quit, recover from unreadable DB, stop swallowing migration errors ([77c1876](https://github.com/dever-labs/postly/commit/77c1876b72184ab52bbb9977fd1c70f9f036bcaf))
* **db:** flush on quit, recover from unreadable DB, stop swallowing migration errors ([38a8ec1](https://github.com/dever-labs/postly/commit/38a8ec12e235ee523f57333418effa736dfcb666))
* **db:** handle failure while starting fresh after an unreadable database ([9980a4d](https://github.com/dever-labs/postly/commit/9980a4d1fa4fb3e2a561353d2b720c1df7d15475))
* **git:** use simple-git v4 named export ([94fd13a](https://github.com/dever-labs/postly/commit/94fd13a07c9391eb0179bcb6ac98f99c76feb431))
* **ws:** reconnecting with an existing connectionId let the replaced socket's late ([4d44593](https://github.com/dever-labs/postly/commit/4d4459301bafc64975690423f93b64d14f8b1d2b))

## [Unreleased]

### Added

- **Infinite-depth folder tree** — collections and groups are replaced by a single folder tree with unlimited nesting, drag-and-drop reordering, and per-folder add/rename/delete actions.

### Fixed

- **Backstage sign-in** — the OAuth token obtained during sign-in is now preserved when saving the integration (#211).
- **OAuth redirect** — the `state` parameter is validated when waiting for the redirect, preventing state-mismatch acceptance (#140); improved error handling, validation and extra-params support.
- **macOS cask** — postflight removes the quarantine attribute so the unsigned app launches.

### Security

- Resolved high-severity dependency vulnerabilities via `npm audit fix`.

### Tests

- Unit tests for Backstage OAuth integration forms (GitHub/GitLab/Google) and an integration test backed by a real Mockly mock.
- Folder-tree unit coverage and Playwright e2e for the folder tree and import/export.
- Migrated integration tests to `@dever-labs/mockly-driver`; added an NTLM integration test.

## [0.7.0] — 2026-05-31

### Added

- **Auto-update** — Postly now checks for updates automatically on launch and notifies you when a new version is available. A new **Updates** tab in Settings lets you configure the update channel, toggle auto-update on/off, and trigger a manual check (closes #89).
- **Enterprise / disconnected-mode updates** — IT teams can bundle an `enterprise.json` config file into the app's resources directory to point the updater at an internal mirror server, fully isolating updates from the public GitHub release channel. The per-user URL setting is disabled when a bundled config is present. See [docs/updates.md](docs/updates.md) for the full deployment guide.
- **Body editor resize** — the request body editor now fills the full panel height and can be resized by dragging the panel divider, giving more space when working with large payloads (closes #90).
- **Request cancellation** — in-flight HTTP requests can be cancelled mid-flight via the Stop button in the URL bar. NTLM requests now correctly log and measure duration even when cancelled at the pre-auth stage (closes #90).

### Changed

- **Integrations docs** — [docs/integrations.md](docs/integrations.md) rewritten to reflect the unified **Git** source type. The old per-provider GitHub and GitLab OAuth setup sections are removed; any git host (GitHub, GitLab, Gitea, Azure DevOps, Bitbucket, self-hosted) now connects via system git credentials (SSH or HTTPS) with no token configuration needed inside the app.
- **README** — source integrations feature description updated to match the unified git approach.
- **CI** — removed commitlint; PR-level title checks replace commit-level enforcement.

### Tests

- 30+ unit tests for the updater service and IPC handlers (Vitest).
- 22 integration tests for the enterprise update flow using Mockly as a real HTTP update server — covers update-available, not-available, 404/503 errors, fault injection, download flow, enterprise URL routing, and `enterprise.json` file reading.
- E2E Playwright suite for request cancellation.
- Additional unit tests for `BodyTab`, `UrlBar`, `SendButton`, `ResponseViewer`, and the requests store.

### Documentation

- New [docs/updates.md](docs/updates.md) — enterprise deployment guide covering mirror server setup, `latest.yml` manifest format, bundled vs per-user config, and version rollback.

### Dependencies

- Bumped `tmp` from 0.2.5 to 0.2.7.

---

## [0.6.3] — 2026-05-25

### Changed

- **CI** — consolidated CodeQL into a dedicated advanced workflow; bumped `github/codeql-action` from v4.35.5 to v4.36.0.
- **Dependencies** — bumped `@grpc/grpc-js` to 1.14.4, `ws` to 8.21.0, and dev-tools group (TypeScript, Vitest, Electron, Playwright, etc.) to latest.

---

## [0.6.2] — 2026-05-16

### Changed

- **Dependencies** — bumped axios, lucide-react, ws, protobufjs, @grpc/proto-loader, tailwind-merge, zustand, react, and dev-tools groups to latest patch versions.
- **CI** — upgraded `actions/setup-node` to v6.4.0, `actions/upload-artifact` to v7.0.1, and `github/codeql-action` to v4; pinned codeql-action to full commit SHA for supply-chain security.
- **Docs** — added architecture and testing convention guidelines.

---

## [0.6.1] — 2026-04-28

### Fixed

- **Backstage self-signed certificates** — added a "Skip SSL verification" toggle to the Backstage connect and edit pages, and to the Backstage settings panel. When enabled, connections to Backstage instances using self-signed certificates will succeed instead of throwing `unable to verify the first certificate` (closes #57).

---

## [0.6.0] — 2026-04-17

### Added

- **OAuth session persistence** — the authorization-code flow now reuses a named persistent Electron session partition (`persist:oauth-<configId>`) per OAuth config so the IDP session cookie survives between auth attempts; users are no longer re-prompted to log in when refreshing a token (closes #53).
- **OAuth integration tests** — Mockly v0.5.0-based integration tests covering `clientCredentials`, `refreshTokenGrant`, and `authorizeAuthCode` token-exchange; call-body inspection verifies correct form params are sent to the token endpoint.
- **OAuth E2E tests** — Playwright suite that boots the real app against a live Mockly token server and a minimal inline IDP, asserting that the `idp-session` cookie is present and unchanged after a second auth attempt.

---

## [0.5.0] — 2026-04-12

### Added

- **Backstage integration** — full OAuth login flow (GitLab, GitHub, Google, Guest) with an icon tile picker; sync collections from Backstage Component entities including gRPC and GraphQL service types (closes #38).
- **GraphQL query editor** — Monaco-based editor with schema-aware field autocomplete; trigger with `Ctrl+Space`, accept with `Enter`. Variables and schema views also upgraded to Monaco editors.
- **gRPC URL validation** — inline warning banner shown when an `http://` or `https://` URL is entered for a gRPC endpoint, with a corrected URL suggestion.

### Fixed

- **Panel drag performance** — sidebar and editor/response divider drag now mutates the DOM directly during drag with a single Zustand commit on mouse-up, eliminating React re-renders at 60 fps (closes #38).
- **ResizablePanel bounds** — editor pane can no longer be dragged to 0 px or arbitrarily large values; clamped to 150–800 px.
- **Backstage auth** — `provider` validated against an allowlist before URL/JS interpolation; IPC handler rejects unknown providers; `client_id`-sourced `authProvider` normalised in integrations connect flow.
- **Backstage settings** — `authProvider` normalised once with `?? 'token'` so `useOAuth` and `signIn` share a consistent fallback.
- **Integration remount** — edit page now remounts correctly when switching between integrations.

### Security

- **Provider injection** — `provider` string validated against `['gitlab','github','google']` allowlist before being interpolated into `loadURL()` and `executeJavaScript()` template literals in `backstage.ts`.

---

## [0.4.3] — 2026-04-12

### Fixed

- **Window drag area** — scrollable content no longer moves the window drag strip; drag region is now a fixed strip and content areas are marked `no-drag` (closes #12).
- **Window controls** — minimize, maximize/restore and close buttons now resolve the target window from `event.sender` instead of `getAllWindows()[0]`, preventing accidental targeting of OAuth popups or DevTools windows.
- **Theme initialisation** — `nativeTheme.themeSource` is now always set on startup (both `light` and `dark`), keeping native UI elements consistent with the renderer theme.
- **Window controls accessibility** — caption buttons now carry explicit `aria-label` attributes (`Minimize`, `Restore`/`Maximize`, `Close`) for screen reader support.
- **Light mode colours** — minimize, maximize and close button colours corrected for light mode; text contrast improved across light and dark themes.

---

## [0.4.2] — 2026-04-09

### Fixed

- **Git connect** — unblock Connect button when credential dialog is cancelled (closes #40).
- **Git SSH URLs** — `git@` SSH URLs now accepted as valid repository URLs (closes #43).
- **OAuth transaction** — resolve "cannot commit — no transaction is active" error (closes #41).

---

## [0.4.1] — 2026-04-07

### Fixed

- **OAuth 2.0 SSL verification** — `sslVerification: false` in Settings was silently ignored by all four OAuth IPC handlers; certificate errors were thrown even when SSL verification was disabled. Now correctly respected across `authorize`, `token:get`, `inline:authorize`, and `inline:token:get` (closes #29).
- **OAuth window crash** — `TypeError: object has been destroyed` thrown when the user closes the authorization window early; `webContents` event listeners are now only removed while the window is still alive.
- **OAuth refresh token grant** — missing `await` on the `DELETE` query in the refresh grant; `saveToken` now runs inside a transaction to prevent partial writes.
- **Integration tests** — Mockly-based integration tests added for the HTTP executor; integration tests excluded from the default unit test run.

### Security

- **PreviewTab iframe** — sandbox policy tightened to block script execution and same-origin access in the response preview iframe.
- **Multiple vulnerabilities** — XSS, path traversal, API key exposure, and arbitrary file-read issues resolved.

---

## [0.4.0] — 2026-04-03

### Added

- **Draft cache** — all editors (URL, headers, body, auth) now persist unsaved changes; navigating away and back restores the draft automatically.
- **Undo history** — Ctrl+Z restores the previous draft state across all editors.
- **Sidebar collapse persistence** — expanded/collapsed state of collections and groups is saved and restored across app restarts.

### Changed

- **URL bar performance** — decoupled from the global request store to eliminate typing lag on large collections.
- **Electron** — updated from 35 → 41.

### Fixed

- Dirty indicator flash and Ctrl+Z clear in URL and body inputs.
- `setActiveRequest` race condition; draft flush and error-handling edge cases.

### Security

- OAuth `redirectUri` no longer exposed as a shared constant; removed `DEFAULT_OAUTH_REDIRECT_URI`.
- CodeQL security and quality alerts resolved across `oauth.ts`.

---

## [0.3.0] — 2026-04-02

### Added

- **Per-request SSL verification** — individual requests, groups, and collections can override the global SSL setting; the hierarchy (request → group → collection → global) is resolved at execution time.
- **OAuth SSL support** — when SSL verification is disabled, the OAuth authorization window runs in a dedicated in-memory session partition with certificate verification bypassed, so login pages on self-signed endpoints load correctly.
- **Commitlint** — conventional commit enforcement added to CI; all commit messages are now validated on push.

### Changed

- **CI** — `release-please` automation removed in favour of manual version bumps driven by git tags.

---

## [0.2.1] — 2026-03-31

### Added

- **OAuth 2.0 Authorization Code flow** — full end-to-end PKCE flow using Electron window interception (`will-redirect`); window opens, captures the auth code, exchanges it for tokens, and closes automatically. No localhost HTTP server required.
- **OAuth token card** — active/expired status badge, formatted expiry date, granted scopes, masked access and refresh tokens with reveal and one-click copy.
- **Console tab** — every HTTP response now includes a Console tab with structured log entries (INFO / WARN / ERROR) showing environment resolution, auth source, OAuth token state, SSL settings, and request/response summary.
- **OAuth error messages** — token endpoint errors (e.g. invalid client, bad scopes) now surface the human-readable `error_description` from the provider instead of a raw Axios error.
- **Scopes validation** — OAuth panels require the scopes field to be filled in; an inline error is shown instead of silently defaulting.
- **Integration tests** — OAuth service covered by 17 tests against a fake IDP; HTTP IPC handler covered by 25 unit tests; Playwright E2E tests for the request editor.

### Changed

- **Collection page — Export** moved from a sticky footer button into a proper scrollable section, consistent with the rest of the editor.
- **OAuth token font size** increased for readability.
- **Token expiry date** formatted as `1 Apr 2026, 00:30` instead of a locale-dependent string.

### Removed

- **Husky git hooks** — removed broken pre-commit hook setup.

---

## [0.1.0] — 2026-03-29

### Added

- **Collections & groups** — organise endpoints into collections and groups with inline rename
- **Multi-protocol support** — HTTP, WebSocket, gRPC, GraphQL, and MQTT editors
- **Source integrations** — sync API collections from GitHub, GitLab, and Backstage; each source appears as its own collapsible group in the sidebar
- **OAuth 2.0 Device Flow** — authenticate with GitHub and GitLab without storing passwords; uses the device flow standard (no client secret required)
- **Auth inheritance** — per-collection auth config that inherits down through groups to individual requests
- **Environments** — named variable sets with `{{token}}` highlighting in URL and body editors
- **AI assistant** — generate and review endpoints using any OpenAI-compatible provider
- **Export / import** — export selected collections to JSON; import and assign to any source
- **Commit panel** — write and push commits to source control directly from the app
- **Drag & drop** — reorder endpoints, groups, and collections; move items between groups and sources with live drop indicators
- **SSL editor** — per-request SSL/TLS certificate configuration
- **Cross-platform builds** — Windows (exe/msi), macOS (dmg), Linux (AppImage/deb/rpm)
