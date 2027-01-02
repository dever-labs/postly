# Postly

> A cross-platform API client built for teams — with native Backstage, GitHub, and GitLab integration.

![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-blue)
![License](https://img.shields.io/badge/license-MIT-green)
![Release](https://img.shields.io/github/v/release/dever-labs/postly)

---

## What is Postly?

Postly is a desktop API client similar to Postman, built with Electron. It's designed for developers who work with APIs discovered through internal developer portals or source control — not just manually created collections.

**Key differentiator:** Connect Postly to your Backstage instance, GitHub, or GitLab repository, and your APIs automatically appear as collections alongside locally created ones. Everything lives in one place.

---

## Features

### API Collections
- Organise requests into **collections** and **groups**
- Full request editor: GET, POST, PUT, DELETE, PATCH, HEAD, OPTIONS
- URL parameters, headers, and body (JSON, form-data, URL-encoded, raw, binary, GraphQL)
- Per-request response viewer with syntax highlighting (pretty, raw, preview)

### Authentication — all levels
Configure auth once on a collection or group, and requests inherit it automatically.

| Type | Description |
|---|---|
| **Bearer Token** | Static bearer token |
| **Basic Auth** | Username + password |
| **JWT Bearer** | JWT token with configurable prefix |
| **OAuth 2.0** | Authorization Code (PKCE) or Client Credentials — token auto-cached and refreshed |
| **NTLM** | Windows authentication with domain/workstation |
| **API Key** | A named key sent as a header or query parameter; the value supports `{{VAR}}` and is hidden in the Console and history |
| **Digest** | Username + password; the request is re-sent with the answer after a `401` Digest challenge (MD5, SHA-256, `qop=auth`) |
| **AWS Signature** | SigV4 with access key, secret, optional session token, region and service; signs the final request including query and body |
| **Inherit** | Walk up to group → collection → integration |

### Source Integrations
Pull APIs directly from any git repository or Backstage:
- **Any git host** — GitHub, GitLab, Gitea, Azure DevOps, Bitbucket, self-hosted — uses your system git credentials (SSH or HTTPS, no token setup needed in the app)
- **Backstage** — discovers APIs via the Backstage software catalog; sign in to Backstage itself with OAuth (browser, PKCE), a token, guest or a provider popup
- **`postly://` links** — "Open in Postly" from a Backstage API page: `postly://open?backstage=<base URL>&entity=api:<namespace>/<name>` ([details](docs/integrations.md#open-in-postly-links))

Collections from each source appear as separate groups in the sidebar. `*.postly.json` collection files can be committed back to the repository from within the app; OpenAPI specs are read-only.

### Environments
- Multiple named environments with key-value variables
- `{{VAR_NAME}}` interpolation in URLs, headers, and body
- Secret variable masking

### Quality of Life
- **Console tab** on every response — structured log of auth source, environment resolution, OAuth token state, SSL settings, and request/response summary
- Per-entity SSL verification (inherit / enabled / disabled)
- **Proxy support** (Settings → Network): system proxy (OS, `HTTP_PROXY`/`HTTPS_PROXY`/`NO_PROXY`), or a manual HTTP/HTTPS/SOCKS proxy with credentials and a bypass list — applied to requests, OAuth, Backstage, GitHub and GitLab
- **Request history** — every request you send is kept locally (History tab) with its response; search, reopen, delete or clear. Secrets in headers, auth, query strings, bodies are capped at 32 KB. Configure or disable under Settings → General
- **Working set** — instead of tabs, a short list above the collection tree shows what you are working on: pinned requests, everything with unsaved changes (flagged and counted so nothing is forgotten) and your 8 most recent. Clean entries age out on their own. Back/forward (buttons or Alt+←/→) step through the requests you opened
- **Environment selector** — every request shows which environment it is sent with; give production a colour, and have Postly ask before sending requests that change something there
- **Command palette** (Ctrl/Cmd+K) — fuzzy-search every request by name, URL, source, collection or group, switch environment, open settings, create a request or check for updates, all from the keyboard
- **Duplicate** requests, folders, collections and environments with everything in them, from the row menus or the command palette
- **Keyboard shortcuts** — Ctrl/Cmd+Enter send, Esc cancel, Ctrl/Cmd+S save, Ctrl/Cmd+N new request, Ctrl/Cmd+D duplicate request, Ctrl/Cmd+L focus URL, Ctrl/Cmd+E switch environment, Ctrl/Cmd+Shift+F search the sidebar, Ctrl/Cmd+B toggle the sidebar, Ctrl/Cmd+, settings, Alt+←/→ back/forward, Alt+↑/↓ step through the working set; press Ctrl/Cmd+/ (or ? when idle) for the full cheat sheet, and hover buttons to see their keys
- **cURL import & export** — paste a cURL command (bash, cmd or PowerShell, e.g. Chrome's "Copy as cURL") into the URL bar or use *Import from cURL* in the command palette; copy any HTTP/GraphQL request as cURL, JavaScript (fetch), Node.js (axios), Python (requests), Go (net/http) or C# (HttpClient) with variables resolved or kept and credentials masked unless you opt in
- **OpenAPI import** — import an OpenAPI 3.x or Swagger 2 document (JSON or YAML) from a file or URL: one request per operation grouped by tag, example bodies, the server URL as a `{{baseUrl}}` collection variable, and security schemes mapped to auth. A preview lists anything that could not be mapped, and imports are atomic
- **Postman and Insomnia import** — the Import page also reads Postman collections (v2.0 / v2.1) and Insomnia exports (v4 JSON/YAML and the newer v5 YAML): nested folders, URLs and query parameters, bodies, auth (including OAuth 2.0), collection variables and simple Postman test scripts (which become Extract rules). Scripts, sub-environments, cookie jars and unsupported auth types are listed as warnings in the preview rather than dropped silently
- **Bruno import** — pick a Bruno collection folder (`.bru` or the YAML format), a Postman v3 (Native Git) folder, or a Bruno JSON export; scripts, tests and environments are reported rather than imported
- **URL and Params in step** — a query typed in the URL appears in the Params tab and the other way round, switched-off parameters are kept, and `:name` segments such as `/users/:id` become path parameters with their own value
- **Cookie jar** — `Set-Cookie` from responses (including redirect hops) is stored per environment, honouring domain, path, Secure and expiry, and sent automatically to matching requests; a `Cookie` header you set yourself wins. A Cookies tab on the response and a manager in Settings let you inspect, edit and delete cookies. Values never appear in the Console or history, and the jar is stored encrypted with the rest of your data
- **Variable scopes** — `{{NAME}}` resolves from environment, then collection, then global variables (most specific wins), in the URL, headers, body and auth. Global variables live in Settings → Variables, collection variables in the collection editor (committed with git collections; secret values never are). Built-ins `{{$guid}}`, `{{$timestamp}}`, `{{$isoTimestamp}}` and `{{$randomInt}}` are generated on each send. Autocomplete and tooltips show where a variable comes from, and the Console lists resolutions and unresolved names
- **Response filter** — type a JSON path such as `$.items[*].id` above a response to see and copy only that part, and turn it into an Extract rule with one click
- **Extract values** — an Extract tab on each request copies a value from the response (JSON path or pointer, header, status code, cookie or body regex) into an environment or collection variable after every send, so login → token → next request flows need no copy-paste. Rules are validated as you type, results are listed in the Console, a failing rule never fails the request, and rules are saved with the request (including git collections and exports). Postman `pm.environment.set` / `pm.collectionVariables.set` test scripts convert to rules where they are simple enough
- **Certificates** — Settings → Certificates adds private CA certificates (trusted on top of the system roots) and client certificates for mTLS, as a PEM pair or a PFX/PKCS#12 file with an optional passphrase. A client certificate is matched by host (exact, `*.domain` or `*`, optional port) and presented by HTTP, GraphQL, WebSocket, MQTT, gRPC (PEM only) and the OAuth, Backstage, GitHub and GitLab calls. Files are checked when saved (expired, wrong passphrase, key mismatch), the Console reports when a certificate was presented, and keys and passphrases stay in the encrypted database, never in the UI
- **Streaming responses** — `text/event-stream` (Server-Sent Events) and NDJSON responses open a Stream tab that lists events (id, event, data, retry) as they arrive. Stop keeps what was received, the timeout applies to idle time rather than total duration, and the list keeps the latest 5,000 events with a notice. After a stream ends, *Resume from last event* reconnects with `Last-Event-ID`
- **Save and preview responses** — Save writes the exact response bytes to a file (binary payloads are never round-tripped through text), suggesting a name from `Content-Disposition` or the URL with an extension from `Content-Type`. Binary responses show a notice instead of garbage, images get an offline Preview, and bodies over 5 MB show only their start (with a notice) while Save still writes everything. Copy copies the text of the active tab. Bodies over 100 MB are shown truncated and cannot be saved
- Resizable sidebar and response panel, with the response below or beside the request
- Search and filter across all collections
- Dark and light theme, zoom (Ctrl/Cmd and +, − or 0) and adjustable text size in editors
- Breadcrumb navigation (Source › Collection › Group › Request)

### Automatic Updates
Postly checks for updates automatically on startup and shows a notification banner when a new version is available. Updates are downloaded in the background and applied on the next restart.

Configure update behaviour in **Settings → Updates**:
- Toggle automatic startup checks on or off
- Set a custom internal update server URL for enterprise/air-gapped deployments

See [docs/updates.md](docs/updates.md) for enterprise deployment options.

---

## Download

### macOS

The recommended way to install on macOS is via [Homebrew](https://brew.sh) — it bypasses Gatekeeper automatically:

```bash
brew install dever-labs/tap/postly
```

Alternatively, download the `.dmg` from the [Releases](https://github.com/dever-labs/postly/releases) page. The release workflow signs and notarizes macOS builds only when the required Apple secrets are configured. If a given release was published without notarization, macOS may block it on first launch; in that case run:

```bash
xattr -cr /Applications/Postly.app
```

Or: right-click the app → **Open** → click **Open** in the dialog.

### Windows & Linux

Download the latest installer for your platform from the [Releases](https://github.com/dever-labs/postly/releases) page.

| Platform | Installer |
|---|---|
| Windows x64 | `Postly-Setup-x.x.x.exe` |
| Windows arm64 | `Postly-Setup-x.x.x-arm64.exe` |
| macOS Intel | `Postly-x.x.x.dmg` |
| macOS Apple Silicon | `Postly-x.x.x-arm64.dmg` |
| Linux x64 | `Postly-x.x.x.AppImage` / `.deb` |
| Linux arm64 | `Postly-x.x.x-arm64.AppImage` / `.deb` |

---

## Development

See [docs/development.md](docs/development.md) for full setup instructions.

```bash
# Install dependencies
npm install

# Start dev server (hot reload)
npm run dev

# Build
npm run build
```

---

## Integrations

See [docs/integrations.md](docs/integrations.md) for connecting Backstage, GitHub, and GitLab.

---

## Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feat/my-feature`
3. Commit your changes
4. Open a pull request

---

## License

MIT — see [LICENSE](LICENSE)
