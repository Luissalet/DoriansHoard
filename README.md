# Dorian's Hoard

A local-first research prototype that builds conversational reflections of people from their memories, preferences, decisions and ways of speaking. The application and its launchers are named Self Hoard.

[Leer en español](README.es.md)

![A generated choice, uncertainty and supporting memories](docs/media/reflection-demo.png)

*Actual application, fictional persona and a real local model response. This shows an integration, not personality accuracy.*

## What it is

The prototype preserves what mattered to a person, how they weighed alternatives, exceptions to their preferences and the phrases they used with different people. Their reviewed archive supplies evidence for questions about memories, advice and new situations.

Self Hoard makes those ingredients inspectable. A memory keeps its source; an interpretation stays an interpretation; a catchphrase keeps its context and frequency; a generated answer remains a generated answer and is never added to the biography by itself. It is a single-owner Windows prototype and does not claim to reproduce consciousness or a human brain.

## What it does

**From evidence to answer**
1. **Preserve the words.** Add sources and memory cards with literal excerpts and attribution. Owner statements, family recollections and AI interpretations remain distinguishable.
2. **Review the person being represented.** Confirm memories, criteria and expression examples. Catchphrases, humor, rhythm and described gestures can specify relationship, language, period, frequency, when to use them and when to avoid them.
3. **Ask a situated question.** "Would they enjoy this?", "Which option would they choose?", "How would they analyse it?" or "Tell me an anecdote."
4. **Inspect the exact model input.** Evidence, instructions, destination and configured limits are previewed before sending. Local inference is the default.
5. **Read an attributed simulation.** Anecdotes, advice and predictions require citations. Predictions and analyses must express uncertainty. Withdrawing evidence invalidates the context and dialogue that depend on it.

**Areas**

| Area | What it offers | Boundary |
| --- | --- | --- |
| Personal archive | SQLite sources, literal quotes, review, attribution, dependency invalidation, JSON/Markdown export and JSON restore into an empty archive under **My data** | Literal lexical retrieval. A complete reflection also includes the portrait, expression details and conversations |
| Reflection | Portrait, reviewed memory and expression cards, guided questions, exact input preview, cited conversation, Spanish/English interface | Captures expression through written evidence |
| Model connections | Ollama, local OpenAI-compatible servers, OpenAI Responses and Anthropic Messages adapters | Starts in local-only mode |
| AI interoperability | MCP tools with scoped reads, change polling, an attributed update inbox, expiry and revocation | AI clients cannot approve evidence or grant themselves access |
| Decisions laboratory | Bilingual example editor, explicit review, local pairwise preference fitting, sealed blind trials, result comparison | Human-supplied feature ratings; uncalibrated estimates; no validated personality fidelity |
| Visual laboratory | Activity scenarios, manual priorities, hidden predictions, revealed comparisons | A manual-policy demonstration, not a learned digital twin |

**Decisions laboratory.** Under **Laboratory → Your decisions**, describe alternatives and rate shared criteria from 0 to 5. Review your examples, then fit a local statistical model on the CPU from at least three confirmed choices with comparable criteria in one domain. Prepare a new situation, seal the prediction and model version, then record your own choice and reason. Reveal the comparison to see choice agreement and, when you report a preference, the Brier score against a uniform reference. Held-out labels are excluded from conversational retrieval. Reopen saved trials and download answered trials as JSON. **Manual demonstration** sits beside this workflow, with All/Pending/Answered filters and paged history. Pending predictions stay sealed. A lower Brier score is better for that case. These estimates are uncalibrated.

The research question behind it: can a reflection preserve a person's choices, explanations and expression while making its evidence and uncertainty inspectable? Sounding familiar is not evidence of choosing accurately, and choosing correctly does not show that a stated reason is the person's reason. The [neuroscience notes](docs/Neurociencia_y_mundos_del_gemelo.md) look at connectomes and embodied simulation as inspiration for testing behaviour; the app does not run those simulators.

## How to run it

Prerequisites for the Windows launcher are Python 3.11+ and Node.js 22 with npm to build the interface. The first run downloads dependencies if the Python environment or UI build is missing. Conversations need a separately configured model service.

```powershell
& '.\Iniciar Self Hoard.cmd'
```

The launcher prepares Python, builds the interface when missing and opens **http://127.0.0.1:8741**. Choose English or Español in the header. Switch from **Personal archive** to **Synthetic example** to explore a separate archive with sample data. Both spaces share the model configuration. **Detener Self Hoard.cmd** stops the server started by the launcher.

Under **The reflection → Memories and expression**, **Guide me with a question** suggests a prompt from a set of bilingual questions based on reviewed cards and recent prompts. Save the answer as a card for review or choose another question.

In **The reflection → Model**, **Find models in Ollama** queries the default local Ollama address (`http://127.0.0.1:11434`). To send requests to a cloud adapter, turn off **Allow local models only** and supply a service key and a rate verified within the last 30 days. The provider has per-day limits for calls and estimated cost. Changing the cloud destination requires its own key when updating a provider through the API.

After pulling an update, refresh dependencies and rebuild before restarting:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-lock.txt
Push-Location frontend
npm.cmd ci
npm.cmd run build
Pop-Location
```

## Connecting other AIs and Faustus

Use **AI connections** to create a credential for a fixed personal or demo archive and manage its scopes, review, pause, expiry and revocation. Import the app's local stdio MCP configuration into the client and keep the credential private. The adapter uses `SELFHOARD_URL` (defaults to `http://127.0.0.1:8741`) and `SELFHOARD_TOKEN`, or a JSON file supplied with `--credential-file`. Consult `connection_status` first. Use `read_context` and `get_changes` to poll for reviewed context, `read_evidence` for permitted sources and `read_reflection` for the portrait and cards with independent `reflection.read` permission. `submit_update` and `list_my_updates` handle attributed submissions. `list_scenarios`, `start_trial`, `read_trial` and `list_trials` work with the manual demonstration. See [MCP setup, tools and trust boundaries](docs/MCP.md).

**Faustus connector.** The plugin uses Dorian’s stdio MCP adapter with the credential file configured in the manifest. The owner setup in `scripts/connect_faustus.py` creates a personal connection for context reads and attributed submissions. Grant `reflection.read` separately to let a client read the reflection.

**Faustus assistant.** The app includes the shared Hoard Link launcher with a floating button for the Faustus panel. Faustus runs the conversation, model and tools. The app provides the current view. The panel URL can be set with `DORIAN_FAUSTUS_URL` or the shared `HOARD_FAUSTUS_URL`.
- The panel receives the active page and space, the reflection section when open, and references to the active objects. A `claim` includes a text preview of up to 80 characters, state, kind, subject and source ID. Other references are `source`, `persona` (name, life status and consent) and `conversation` (title and turn count).
- Unsaved fields are available on request from the portrait, claim, source, card, reflection question and decision example and case forms through `dorian:context-request`.
- When the assistant finishes a turn the archive reloads in place and open forms and search results stay as they are. The portrait form sends only changed fields to `PATCH /api/reflection/persona`, which merges them in the same transaction that reads the stored portrait; derived dialogue is forgotten only when something actually changed.
- `create_app` installs the copilot before the static catch-all and `faustus-plugin.json` declares `x-family.copilot`. The relay (`/api/copilot/proxy`) follows the same `X-Hoard-Request` rule as every other write, and the content security policy has no `'unsafe-inline'`.

**Skills.** The manifest requests `personal-context-consult` and `pretask-interview` from the family library. Manage assignment in the Hub’s **Skills** tab. When the local skill collection is populated, the MCP bridge exposes `skills_list`, `skill_read`, `skills_library`, `skills_assign` and skill prompts. `DORIAN_DATA_DIR` points this bridge to an alternate data directory for skills. Set `HOARD_SKILLS=0` to disable the skills integration.

## Data and trust boundaries

Personal data uses the ignored `data/` directory by default. To run a separate instance on loopback, use `python -m selfhoard` with `--port` and `--data-dir`. `DORIAN_ALLOWED_HOSTS` accepts additional HTTP Host names for loopback requests. There is no telemetry. Model requests send approved context to the selected destination. External MCP clients have their own providers and retention. Local destinations are loopback-only, remote endpoints are fixed, and there are no automatic retries, tool calls or fallback providers.

Windows DPAPI protects cloud-provider keys. **The archive is unencrypted and anyone using the same Windows account can access the local application.** Local origin checks protect the application's HTTP boundary. Revocation blocks future reads. Previously downloaded or retained copies remain with their recipients. The prototype is designed for local, single-owner use.

## Project layout

| Path | Contents |
|---|---|
| `selfhoard/` | backend: `store.py`, `reflection.py` (evidence lifecycle), `providers.py` (model boundary), `agents.py` and `mcp_server.py` (agent boundary), `decisions.py` (evaluation), `lab.py`, `demo.py`, FastAPI `api.py` |
| `frontend/` | React 19 and TypeScript interface with locally served fonts |
| `docs/` | `ARCHITECTURE.md`, `REFLECTION.md`, `MCP.md`, `VALIDATION.md`, `IMPLEMENTATION_PLAN.md`, notes |
| `scripts/` | helper scripts, including the opt-in real-model smoke check |
| `tests/` | Python tests |
| `faustus-plugin.json` | plugin manifest |
| `data/` | personal data (not tracked) |

## Tests

```powershell
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe -m pip check
```

Browser tests use Microsoft Edge in headless mode. Start a test server with `.\.venv\Scripts\python.exe -m selfhoard --port 8742 --data-dir '<temporary folder>'`, then run `npm.cmd run test:e2e` in `frontend`. With that isolated server and Ollama running, the optional check uses `.\.venv\Scripts\python.exe scripts/smoke_reflection_local.py --model '<name>' --output '<output file>'` from the project root. See [docs/VALIDATION.md](docs/VALIDATION.md) for what the tests cover.

## Licence

The repository contains no licence for the original project code. Dependencies retain their respective licences.
