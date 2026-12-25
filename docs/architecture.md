# Architecture

## Known Scope

- Product: browser extension for KORUS.
- Allowed web origin: `https://knue.korus.ac.kr/`.
- Supported browsers, Manifest version, language, build system, and package manager: decided in `docs/design/chrome-extension-stack.md` (Chrome and Edge, Manifest V3, TypeScript, Vite, pnpm). Test framework intent is recorded there and stays unverified until the scaffold lands.

Do not convert common extension defaults into repository facts. Record verified runtime details here only after the scaffold makes them observable.

## Intended Boundaries

Once stack is selected, keep these conceptual boundaries explicit:

```text
extension entry points -> KORUS integration adapters -> feature logic
                       -> browser-platform adapters -> persistence
```

- Entry points coordinate browser lifecycle only.
- KORUS selectors, page detection, and DOM operations stay behind integration adapters.
- Feature logic consumes typed/validated observations rather than arbitrary page DOM.
- Browser APIs stay behind platform adapters where practical, enabling deterministic tests.
- No extension code sends KORUS content to an external origin unless a later, explicit design decision adds and documents that origin.

## Source Layout

- `public/manifest.json` is the source Manifest V3 file copied into the build output.
- `public/settings.html` is the extension-local options page copied into the build output.
- `src/extension/content-script.ts` is the content-script entry point; it starts the composer observer, which acts only on the new-composer and reply-composer pages.
- `src/extension/korus-new-composer.ts` is the KORUS integration adapter for the observed composer page states, visible body selector, text-safe insertion operation, and the page changes that trigger it.
- `src/extension/settings.ts` coordinates the options-page lifecycle; `settings-controller.ts` owns view-independent settings actions, and `settings-store.ts` owns the browser storage adapter.
- `src/extension/training-attachment.ts` coordinates training form discovery, upload tracking, and PDF reading; `training-panel.ts` owns the result panel, its pending lookup, and its requests to the MAIN world script.
- `src/extension/training-main.ts` is the MAIN world entry point; it runs each command on the visible training form and replies. `training-fields.ts` fills blank fields, selects classifications, and tracks which fields the user edited. `training-lookup.ts` drives the KORUS lookup popups and owns the pending lookup and its cancellation, and `nexacro-control.ts` reads values from Nexacro controls.
- `src/extension/training-protocol.ts` owns the messages between the isolated and MAIN world training scripts: event names, encoding, validation, and matching replies to commands. `training-form.ts` holds the form's identifiers and finds the form and its dialogs.
- `src/extension/background.ts` handles toolbar clicks and opens the selected destination from `src/extension/korus-menus.ts`.
- `src/extension/*.test.ts` contains sanitized extension-boundary tests.
- `vite.config.ts` builds the settings module and the standalone classic extension scripts, including the background service worker.
- `dist/` is generated unpacked-extension output and is not committed.

## Data and Trust Boundaries

- KORUS page content is untrusted input; validate shape before use.
- Credentials, session identifiers, cookies, employee/student data, and document content are sensitive.
- Prefer in-memory processing. Persistence requires a named purpose, minimal fields, retention rule, and deletion path.
- The settings page persists the operator's prefill phrase, placeholder value, and toolbar menu ID through extension-local storage. An empty phrase or unresolved placeholder disables later insertion. KORUS page content is not stored.
- The composer adapter reads only the configured phrase and placeholder value and mutates only the validated visible editor on the exact observed pages; unsupported page states fail closed.
- Browser permissions and host permissions are security boundaries, not convenience flags.

## Architecture Decision Rule

Any stack or boundary decision goes into `docs/design/` first when it affects three or more files. Update this document only after implementation makes the decision observable.
