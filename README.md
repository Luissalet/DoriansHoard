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
1. **Preserve the words.** Add sources and memory cards with literal excerpts and attribution. Use **Add to the reflection** on a confirmed claim to open its linked memory card for review. Owner statements, family recollections and AI interpretations remain distinguishable.
2. **Review the person being represented.** Confirm memories, criteria and expression examples. Catchphrases, humor, rhythm and described gestures can specify relationship, language, period, frequency, when to use them and when to avoid them.
   Under **Memories and expression → Analyze transcript rhythm**, load a timed JSON transcript, pick a speaker and save up to eight excerpts with estimated pace and pauses as an attributed card for review.
   **Download cadence (JSON)** exports measurements across that speaker's samples without text or identifiers.
   In **My archive**, **Review pending claims** opens the first item and advances after confirmation or correction. **Next pending claim** lets you skip a claim for now.
3. **Ask a situated question.** "Would they enjoy this?", "Which option would they choose?", "How would they analyse it?" or "Tell me an anecdote." **Discuss this memory** opens a new conversation and prioritizes the selected memory in its preview.
4. **Inspect the exact model input.** Evidence, instructions, destination and configured limits are previewed before sending. Local inference is the default.
5. **Read an attributed simulation.** The app requires evidence citations for responses returned as documented memories, predictions, simulated analyses or simulated advice. Predictions and simulated analyses must express uncertainty. Withdrawing evidence invalidates the context and dialogue that depend on it.
   Search the conversation history by question or answer to open the matching turn.

**Areas**

| Area | What it offers | Boundary |
| --- | --- | --- |
| Personal archive | SQLite sources, literal quotes, review, attribution, dependency invalidation, JSON/Markdown export and JSON restore into an empty archive under **My data** | Literal lexical retrieval. JSON and Markdown exports omit the portrait, expression metadata and conversations |
| Reflection | Portrait, reviewed memory and expression cards, guided questions, exact input preview, cited conversation, Spanish/English interface | Uses existing models and written evidence for expression. Personal model fine-tuning, audio style extraction and voice cloning are outside the scope of the prototype |
| [Persona sheet](docs/PERSONA-SHEET.md) | Select and authorise excerpts from own sources per audience, review traits and their evidence, and revoke access | Uses reviewed literal excerpts |
| Model connections | Ollama, local OpenAI-compatible servers, OpenAI Responses and Anthropic Messages adapters | Local-only mode is the default for a new data directory. Changes to the policy persist across restarts |
| AI interoperability | MCP tools with scoped reads, change polling, an attributed update inbox, expiry and revocation | AI clients cannot approve evidence or grant themselves access |
| Decisions laboratory | Bilingual example editor, explicit review, local pairwise preference fitting, sealed blind trials, result comparison | Human-supplied feature ratings; uncalibrated estimates; no validated personality fidelity |
| Visual laboratory | Activity scenarios, manual priorities, hidden predictions, revealed comparisons | A manual-policy demonstration, not a learned digital twin |

**Decisions laboratory.** Under **Laboratory → Your decisions**, describe alternatives and rate shared criteria from 0 to 5. Review your examples, then fit a local statistical model on the CPU from at least three confirmed choices with comparable criteria in one domain. Prepare a new situation, seal the prediction and model version, then record your own choice and reason. Reveal the result to see whether the choices agree when the model predicts an option. When you report a preference, the result includes a Brier score against a uniform reference even if the model abstains. Held-out labels are excluded from conversational retrieval. Reopen saved trials and download answered trials as JSON. **Manual demonstration** sits beside this workflow, with All/Pending/Answered filters and paged history. The selected trial stays open while another answer is being saved. Pending predictions stay sealed. A lower Brier score is better for that case. These estimates are uncalibrated.

The research question behind it: can a reflection preserve a person's choices, explanations and expression while making its evidence and uncertainty inspectable? Sounding familiar is not evidence of choosing accurately, and choosing correctly does not show that a stated reason is the person's reason. The [neuroscience notes](docs/Neurociencia_y_mundos_del_gemelo.md) look at connectomes and embodied simulation as inspiration for testing behaviour; the app does not run those simulators.

## How to run it

Use Python 3.11+ to prepare the Windows environment. Building the interface requires Node.js with npm. Node.js 22 is recommended for the build. The launcher installs Python dependencies when the environment is missing and runs npm when the compiled interface is missing. Conversations need a separately configured model service.

```powershell
& '.\Iniciar Self Hoard.cmd'
```

The launcher prepares Python, builds the interface when missing and opens **http://127.0.0.1:8741**. Choose English or Español in the header. Switch from **Personal archive** to **Synthetic example** to explore a separate archive with sample data. Both spaces share the model configuration. **Detener Self Hoard.cmd** stops the server started by the launcher.

Prepare and authorize the portrait under **The reflection → Portrait** and review the memory and expression cards before talking. Under **The reflection → Memories and expression**, **Guide me with a question** suggests a prompt from a set of bilingual questions based on reviewed cards and recent prompts. Save the answer as a card for review or choose another question.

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

Save a report from **AI connections** to the archive to work with it as an assistant source. The saved source keeps the report text, original reference and agent's name. You can open it from the inbox and use it in the archive's evidence workflow.

**Find sources across the family** searches personal central memory by words or a family address. From a result you can open the original or save its reference and available excerpt to the archive as attributed evidence.

In **Sources**, search by title, author or text to open the saved original. A newly saved source opens its detail, where **Back to your sources** returns to the search with the previous query. Select a passage and choose **Use selection as quote** to fill the proposed claim's verbatim quote.

In **Claims from this source**, check each claim's status and open its review. A newly saved proposal links to its review, and each claim links back to the source.

With a verbatim quote in the Sources form, **Create reflection card** opens a memory for review with the source's attribution and author. The card links back to the original.

On a confirmed reflection card, **File card in Kafka** saves the text with a link back to the card. Open the resulting document from the reflection.

In **Memories and expression**, search by title, text, author or topic and combine the query with the card type filter.

In a reflection conversation, **Save reply as a source** files the generated text and its uncertainty note as an assistant source. The saved source opens with a link back to the exact turn.

In **See the supporting memories**, select a citation to open its card. **Back to the turn** returns to the reply that cited it.

On a confirmed card, **Compare replies** gathers its verbatim examples and turns citing the same source. Select two replies, see which cite another item from the same source, and open their turns.

The same panel opens style comparisons received for that card. Each entry keeps the choice, reason and reference to the comparison file.

After choosing two replies, **Record my judgment** saves your A, B or tie decision on the card with its reason and source examples. The owner's judgment opens from the comparison list with the replies in their original order.

**Compare with an external judgment** shows the two choices and reasons for the same pair on the card. It aligns the choice when the external comparison received the replies in reverse order and links to the external receipt.

**Reuse these replies** fills the comparison form from the owner's saved judgment. It restores the replies and question, keeps the selected project, and leaves the draft ready to edit.

**File judgment in Kafka** saves an owner or completed external judgment in an attributed report with its question and links to the receipt, replies and source. An external report also links to the original judgment file in Atlas. **Open report in Kafka** remains available after reopening the receipt.

**Find replies** filters the reply selectors by question or answer text. Replies already chosen stay selected.

After choosing two replies and an Atlas project, **Compare style in Hyde** sends the card examples and the two replies in the chosen order. The panel retains the delivery and lets you check or open its result.

Neither comparison needs an agent grant or extra Atlas members. Hyde and Pygmalion read the request's replies and Atlas files, and file their result in its project, through Dorian's loopback family route (`POST /family/comparisons/call`). The route answers only for the references and the project of a request Dorian sent, files with Dorian's own Atlas membership and records each call in the space's agent audit as `family.<tool>` with the calling app.

**Read judgment here** retrieves the choice and reason from the saved Atlas revision when the receipt only includes a file reference. **Attach judgment to card** saves the result's choice and reason on the card that sent it. The attachment keeps its Atlas address, revision and locator and is reused if attached again. **View compared replies** opens the pair in the order saved in the received judgment, with the original Dorian text and direct links to external variants. The sent and received receipts link to each other when they refer to the same file, revision and locator on the card.

**Find projects in Atlas** lets you choose by name and fills the address. It uses the revision from the catalogue or an earlier delivery from the card when available. You can enter the address and revision manually.

On a saved delivery, **View sent variants** shows both submitted revisions and any locators, in order. Open local replies at their turns and external variants in the app that owns them.

Results and pending deliveries appear above the form, with separate actions to open a received judgment, style comparison or evaluation. Sending or checking a delivery moves focus to its receipt. Reloading a direct link restores focus to that receipt or to its selected evaluation case.

**Reflection → Comparisons** collects deliveries from all cards. Search by card or comparison type and filter by status. Pending and failed deliveries appear before completed ones. From the list you can check a pending delivery, retry a recoverable failure or open the finished result. **Open receipt** goes directly to that entry on its card. **Back to Comparisons** restores the search, status filter and focus to the entry in the list. **Copy address** gives you a family address that opens the same receipt.

From a confirmed memory cited in a conversation, **Compare this reply** opens the card with the current reply selected as A. Choose B from the replies that cite the same source, or use **Back to the turn** to return to the conversation.

**Reuse settings** restores the delivery's project and variants in an editable draft. For an evaluation, it also restores all cases and criteria.

In **Evaluate procedures in Pygmalion**, enter the two procedure references, cases and success criterion. With an Atlas project selected, find a registered file by name for either procedure, a case input or its expected output. Selecting a file fills its address and current revision, which you can also edit manually. The receipt shows how many cases each variant passes and which cases are missing an outcome. **Issues only** shows cases with a failure or a missing result. **Find cases** filters by case key, with the case opened from a direct link kept visible. Each case links to its input, expected output and returned outputs.

In **Comparisons**, give a saved evaluation a name and search by that name, card, comparison type or case key. The name appears in the receipt, the earlier evaluation selector and the links to archived comparisons. Results link directly to the matching cases when the evaluation is complete. Returning to the list restores the search and row. **Archived comparisons** on each result opens the exact contrast or its report in Kafka. **With archived comparisons** combines with the search, status and issues filters and stays active when you return to the list.

**Preview case files** reads the saved revision of a case input, expected output or result registered in Atlas. Partial previews are marked, and the original file links remain available.

**Compare with an earlier evaluation** shows changes for cases that used the same project, procedures, criteria, inputs and expected results. Each comparison links to the exact earlier and current cases. **File comparison in Kafka** saves the selected comparison with both receipts and their linked cases. That pair keeps its own report address. **Copy comparison address** opens both evaluations directly from a family link, and new reports include the same address. **Changes only** filters to cases with a different outcome for A or B and stays active when you choose another earlier evaluation. Choose a change type to distinguish starts and stops passing from outcomes gained or missing. **Prepare visible cases** opens a draft for the cases shown by the current comparison filters.

**File evaluation in Kafka**, available from the list and the receipt, files a report with the cases, criteria and results, with links to the original evaluation and the exact receipt. The receipt remembers the saved document so you can open it later.

Select cases from the receipt, then choose **Prepare selected cases** to open an editable draft with just those cases, in their original order. The selection survives searches and the issues filter.

**Rerun cases with issues** prepares an editable draft with the failed and unreported cases, in their original order. It retains the procedures, project and criteria. Sending the draft creates a new evaluation.

**Copy case address** shares a family address that opens the receipt and focuses the exact case. Newly filed reports also link to each case.

The comparison list shows how many cases in a finished evaluation have issues. **With issues** combines with the search and status filters to show evaluations with failures or unreported results.

In **Sources**, use **Import original** on a family search result or after pasting its address. You can import the saved text of a Links article, a Kafka document page, meeting minutes stored in Talos or a People profile's description, notes and facts. Kafka imports the page from the result or address and defaults to the first page. The saved source opens with a link back to the original.

On a source with a family origin, **Related across the family** looks up connections to that origin by address. Private source text stays in the archive.

In the same section, add your own family links to any source. Open or remove a link from that source. The JSON archive keeps the saved links.

On a reflection card, **Related across the family** looks up connections to its source. Links added or removed from the card are updated on the source as well.

**Publish reference to memory** indexes a family source's address with a generic title and a link back to its saved copy. You can withdraw that reference from the source detail. Deleting the source also withdraws its reference.

**Schedule a review** on a saved source creates a family deadline in Kafka with a link back to the source. Scheduling the same source again updates its deadline.

On a source from a People profile, **Create reminder in People** adds a reminder with the chosen text, date and a link back to the source. Open the saved reminder from the source detail.

**File quote in Kafka** on a claim files the literal quote with a link back to the claim. The resulting document opens directly and an identical quote and address reuse the existing copy.

On a claim from a Links source, **Highlight in Links** saves its literal quote in the original article with a link back to the claim and opens the saved highlight.

In **AI connections**, choose the scopes and expiry when you create a credential for the personal or demo archive. You can view the expiry, pause connections for the current archive, review submissions and revoke credentials. Import the app's local stdio MCP configuration into the client and keep the credential private. The adapter uses `SELFHOARD_URL` (defaults to `http://127.0.0.1:8741`) and `SELFHOARD_TOKEN`, or a JSON file supplied with `--credential-file`. Consult `connection_status` first. Use `read_context` and `get_changes` to poll for reviewed context, `read_evidence` for permitted sources and `read_reflection` for the portrait and cards with independent `reflection.read` permission. `submit_update` and `list_my_updates` handle attributed submissions. `list_scenarios`, `start_trial`, `read_trial` and `list_trials` work with the manual demonstration. See [MCP setup, tools and trust boundaries](docs/MCP.md).

**Faustus connector.** The plugin uses Dorian’s stdio MCP adapter with the credential file configured in the manifest. The owner setup in `scripts/connect_faustus.py` creates a personal credential with `context.read` and `updates.write`. To read the reflection, use a credential created with `reflection.read`.

**Faustus assistant.** The app includes the shared Hoard Link launcher with a floating button for the Faustus panel. Faustus runs the conversation, model and tools. The app provides the current view. The panel URL can be set with `DORIAN_FAUSTUS_URL` or the shared `HOARD_FAUSTUS_URL`.
- The panel receives the active page and space, the reflection section when open, and references to the active objects. Context lookups use `X-Hoard-Space`. A `claim` includes a text preview of up to 80 characters, which can include the entire text when it is short, plus state, kind, subject and source ID. Other references are `source`, `persona` (name, life status and consent) and `conversation` (title and turn count). Saved quotes have no dedicated field in these references.
- Open forms offer unsaved fields through `dorian:context-request`. The form identifiers are `persona-form`, `claim-correction`, `claim-new`, `source-new`, `card-new`, `reflection-question`, `decision-episode-draft` and `decision-case-draft`. Provider keys and connection credentials are excluded from the panel context.
- When the assistant finishes a turn the archive reloads in place and open forms and search results stay as they are. The portrait form sends only changed fields to `PATCH /api/reflection/persona`, which merges them in the same transaction that reads the stored portrait; derived dialogue is forgotten only when something actually changed.
- `create_app` installs the copilot before the static catch-all and `faustus-plugin.json` declares `x-family.copilot`. The relay (`/api/copilot/proxy`) follows the same `X-Hoard-Request` rule as every other write, and the content security policy has no `'unsafe-inline'`.

**Open by URI.** The manifest's `x-family.open` maps addresses such as `hoard://dorian/source/<id>` to the item in the archive. Claims, sources, reviews, subjects, the owner, the portrait, cards, conversations and laboratory items have routes. A family address focuses and highlights the item when it exists and offers a return to the list when it is missing. **Copy address** is available on item details, and family addresses in sources and reflection text can open their original app.

**Skills.** The manifest requests `personal-context-consult` and `pretask-interview` from the family library. Manage assignment in the Hub’s **Skills** tab. When the local skill collection is populated, the MCP bridge exposes `skills_list`, `skill_read`, `skills_library`, `skills_assign` and skill prompts. `DORIAN_DATA_DIR` points this bridge to an alternate data directory for skills. Set `HOARD_SKILLS=0` to disable the skills integration.

## Data and trust boundaries

Personal data uses the ignored `data/` directory by default. To run a separate instance on loopback, use `python -m selfhoard` with `--port` and `--data-dir`. `DORIAN_ALLOWED_HOSTS` accepts additional HTTP Host names for loopback requests. There is no telemetry. Model requests send approved context to the selected destination. External MCP clients have their own providers and retention. Local destinations are loopback-only, remote endpoints are fixed, and there are no automatic retries, tool calls or fallback providers.

DPAPI protects cloud-provider keys on Windows. **The archive is unencrypted and anyone using the same Windows account can access the local application.** Origin checks apply to HTTP requests. A process with access to that account can still read local files or use the owner's session. Revocation blocks future reads. Previously downloaded or retained copies remain with their recipients. The prototype is designed for local, single-owner use.

**Central memory comparison (off by default).** The owner setting `knowledge.backend` (`PATCH /api/settings` from the owner's local session only; no agent tool can change it) is `local` by default, and then nothing leaves the app. With `shadow` (`mopple` is accepted and, for now, behaves the same) the agent reads `read_context` (keyword searches, first page), `read_evidence` and `read_reflection` (keyword searches, first page, only while the portrait consent is on) still answer exactly from the local archive, after every local check. Afterwards a bounded background queue asks the family's central memory, through the hub on this machine, the same question within this archive's scope, and compares item ids. What leaves the app: the query text of those searches or the requested source id. Nothing leaves for a read refused by any check, for a read in the demo space, or for any request whose audience is not the archive's full view (counted as `skipped_audience`). Listings without a query and later pages are not compared. The local log `data/mopple-shadow.jsonl` (capped at about 2,000 lines) holds only opaque ids, counts, overlap, timings, error codes, a 12-character query digest (`query_sha`) and the query length, never query text, source text or titles. `GET /api/status` shows the `knowledge` block. A slow, down or missing central memory never delays or changes an answer.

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

Browser tests use Microsoft Edge in headless mode. Start a test server with `.\.venv\Scripts\python.exe -m selfhoard --port 8742 --data-dir '<temporary folder>'`, then run `npm.cmd run test:e2e` in `frontend`. With that isolated server and Ollama running, the optional check uses `.\.venv\Scripts\python.exe scripts/smoke_reflection_local.py --model '<name>' --output '<output file>'` from the project root. These tests use synthetic data to verify the software and its integrations. See [docs/VALIDATION.md](docs/VALIDATION.md).

## Licence

The repository contains no licence for the original project code. Dependencies retain their respective licences.
