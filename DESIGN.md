# Dorian's Hoard: how the window is laid out

Colours, type, spacing and components come from the family theme, `frontend/src/hoard-theme.css`, which is a generated copy: do not edit it here. `frontend/src/app.css` only says how Dorian lays those pieces out, and `frontend/src/Shell.tsx` holds the window that every page shares.

## Window

- **Bar:** the name with its channel mark, the search that opens Ctrl K, **New source**, light or dark, and the language.
- **Side panel, in groups:** The reflection (Talk, Portrait, Memories and expression, Comparisons, Model), Archive (My archive, Sources, Persona sheet), Study (Laboratory, Neuroscience), and Access and backups (AI connections, My data). The demo space is below them.
- **Page:** `Frame` draws the title and its tools, what the page has to say above its content, the content, and the detail on the right.
- **Status bar:** sources, confirmed statements, what is waiting for review, and which archive is open.
- **Phone (up to 760 px):** four tabs at the bottom, the side panel behind the first button of the bar, and the detail over the list with its way back. Nothing scrolls sideways.

## Patterns

- **List and detail** (My archive, Sources, Memories and expression): rows with one thing each; the first one opens on a wide window. The detail keeps the main action of the thing.
- **Two columns** (`d-two`: Laboratory, Persona sheet, AI connections): what there is on the left, what you prepare on the right. They stack on a phone.
- **Conversation:** the turns, the question below them, and the saved conversations on the right.
- **Forms:** the label on the left; long text goes under its label.

## Rules

- Amber is for the main action, the selection and what waits for a decision. Greys for everything else.
- A state always carries its name; the colour only accompanies it.
- No text explains the page. A short line stays where an action has a consequence that is not visible.
- Original words are shown on paper (`source-original`) and are never translated.
- Cards already opened stay mounted, so what was typed in one survives looking at another.
