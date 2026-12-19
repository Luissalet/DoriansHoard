# Persona sheet

[Castellano](PERSONA-SHEET.es.md) · [JSON Schema v1](persona-sheet.v1.schema.json)

## Using the screen

Open **Persona sheet**, choose an audience, and pick an own source. Select the text with a mouse, touch handles, or Shift and the arrow keys. Choose **Add selected excerpt** for each passage and review the selection before saving permission. Saving a new selection replaces the previous one.

The sheet displays reviewed traits and their evidence for the selected audience. When the sheet is disabled, open **The reflection → Portrait** to review consent. **Revoke** removes the excerpts for that audience and refreshes the sheet. You can switch audiences while the change is running. The affected view waits for it to finish before displaying its traits, permissions and history again. The history shows the action, date, and source identifier. The original remains in the archive.

A new demo includes reviewed synthetic examples of a criterion and verbal style. The sources start without permission and portrait consent starts off.

## Contract and provenance

`read_persona_sheet(audience)` returns a Dorian view for `owner` (the person alone) or `third_party`. The sheet carries `schema_version`, `version`, `fingerprint`, `status` and `provenance`. Provenance identifies the archive, Dorian and the `verified-excerpts-v1` extractor. For a third-party audience, `disclose_digital_double=true` tells the client to identify itself as a digital double.

`criterion`, `taste` and `decision` traits are excerpts from reviewed criterion cards. Set the optional `persona_trait` field on the existing card route to distinguish them. The default is `criterion`. `verbal_style` traits come from reviewed expression cards and carry a feature, register context, frequency and verbatim examples. Use `turn_of_phrase` or `register` for those features. The context is explicitly selected from `general`, `casual`, `formal`, `technical` and `intimate`.

Each trait carries Dorian card and source IDs, an authorized origin and a confidence level. Each example names its own `source_id`. This version verifies a reviewed literal from a single source. It leaves frequency and replica fidelity unmeasured. Unreviewed profile prose, third-party material, assistant reports, conversations and bulk memories are excluded from the sheet.

## Authorize a source

Dorian checks reflection consent on every read. The sheet becomes active with consent and stays empty until sources are authorized and cards reviewed. Grant `persona.owner.read` or `persona.third_party.read` through the owner route `POST /api/agents/grants`, and enable connections in that archive. The token determines the personal or demo archive.

The owner management routes use Dorian's local session and write protections. In the chosen archive, `PUT /api/persona/sources/{audience}/{source_id}` accepts `origin`, `owner_authored: true` and `spans`. Each span is a zero-based, inclusive start and exclusive end in Unicode code points of the stored text. The origin is `owner_text`, `owner_message` or `owner_microphone`. The owner attests that every approved span consists of their own words. In a mixed transcript, select only spans from their microphone track. If the speaker cannot be established, leave the source unapproved.

Dorian requires a source registered as an own statement by author `owner`. Each trait is checked against the source and the spans authorized for that audience. A style example must match verbatim, including case, accents and punctuation. A missing example or dependency omits the entire trait. Third-party output also requires the source card to allow that audience explicitly. The owner can inspect the result at `GET /api/persona/sheets/{audience}`.

## Revocation and memory

`DELETE /api/persona/sources/{audience}/{source_id}` withdraws permission. The next read rebuilds the view without that material. A change to one audience leaves the other audience's version and fingerprint intact unless its evidence is also affected. `GET /api/persona/sources/{audience}` returns current permissions and up to a hundred events carrying only ID, action and timestamp. Withdrawal removes the permitted spans and records a revocation. The original remains under Dorian's archive controls. Dorian stores each audience's current version and fingerprint without persisting the derived sheet.

The consumer checks authorization and refreshes the sheet before each use. Replace the cached view on fingerprint changes. Discard it after pauses, expiry, revocation, denial or loss of access. Agent calls are audited. Logging what the replica says belongs to the conversation phase.

`recall_persona_memory(audience, query)` queries current authorized evidence. It returns `evidence` with a literal quote and ID, or `unknown` with an empty list. On `unknown`, say “I don't remember.” Label inference and opinion as such. Both tools are available through MCP or the existing bearer-authenticated `POST /agent/call`.

## Blind style trial

`selfhoard/style_trial.py` prepares style comparisons independently of the decision lab's agreement and Brier scores. Each pair uses one prompt and context, with an authorized reply written by the person and an independent replica reply written before seeing the human answer. Require at least five pairs with distinct prompts, two contexts and forty words per reply. Smaller samples and duplicate prompts produce abstention.

Randomize the A/B positions per pair. The reviewer receives the unlabeled packet and compares catchphrases and their use, turns of phrase, sentence rhythm, humor and register. Keep the reveal key apart from the review. If identity is revealed before judgment or a dimension lacks enough material, abstain for that dimension. The proposed human rubric is `match`, `partial`, `mismatch` or `abstain` per dimension, followed by reveal. This phase prepares the packet and key in memory. It does not calculate scores or establish fidelity.

## Suggest style traits

Open **Memories**, select **Person alone** or **Third parties**, and choose **Suggest style traits**. The owner endpoint is `POST /api/persona/proposals/{audience}`. It requires reflection consent and uses individually authorized own sources for the selected audience. Authorized spans accept an optional `context` using the same values as the sheet. Older spans are `general`.

The proposer groups catchphrase markers, two- to four-word n-grams, connectors, and sentence lengths (up to 8 words, 9 to 18, or 19 and above). It looks for explicit humor markers such as “just kidding” or “haha” and register markers or annotated spans. A candidate needs two distinct occurrences. Grouping is case-insensitive and excerpts retain their original spelling. Humor and register markers are cues for review. Each feature contributes up to twelve groups, ranked by source count, then occurrence count, with a fixed tie-break. The proposer uses local rules and counts.

Candidates appear as `proposed` in the expression review queue. Occurrences show the source ID, inclusive start and exclusive end in Unicode code points, verbatim text, and context. Dorian stores a span index and a digest of the literal. It reconstructs citations from currently authorized text and checks them again on approval and publication. Rerunning updates pending proposals under the same ID and preserves existing approval and rejection decisions. The owner can return an approved card to review. For HTTP approval, send the review revision as proposal_revision with state=confirmed. If the evidence has changed, Dorian asks for another review. Revoked evidence stops supporting a proposal. Deleting the original source of the review row removes it. The remaining sources can be scanned again.

Confidence describes literal support. A single source gives **low** confidence. **High** needs at least three sources and two distinct explicit contexts. Other cases with at least two sources give **moderate**. The general context does not count as explicit. Conflicting explicit annotations covering an occurrence count as general. Withdrawn, altered or partially authorized literals do not count. Manual expression cards have one source and low confidence. Nonverbal traits keep their prior rule. The v1 schema adds `low`. Published sheets include approved proposals for their audience and show up to eight examples, prioritizing different sources.
