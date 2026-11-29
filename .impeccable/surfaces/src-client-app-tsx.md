---
version: 1
slug: "src-client-app-tsx"
primary_target: "src/client/App.tsx"
related_targets: ["src/client/components/Thread.tsx"]
---

# Surface brief: Reprise app shell and conversation

Scope: the whole client (sidebar, context bar, thread, evidence, composer, empty state). Visitor mode: Read inside Operate.
Audience and job: one person at a desk, returning over weeks to check what was decided and whether it still holds. They read answers for minutes and need to see where every claim came from and when.
Constraints: PRODUCT.md honesty rules (dates always visible, provenance by shape and words, checks never styled as proof, disclosures always visible), system fonts only (local, offline), no new product features; label rail restates server data only.

## Direction contract

THESIS: Every source and every memory is a museum label hung beside the answer: object, site, dates, provenance. Refuses the hidden-citation chat stream where evidence lives behind hover.

OWN-WORLD: Oxblood gallery-wall rail (#4b1d22) with pale text; cool museum-white reading ground; white label stock with hairline seams, no shadows except floating layers; one grotesk (system) with tabular dates; OBS numbers in small monospaced caps-like figures; ultramarine filled dot = searched now, oxblood ring = from the collection (earlier), dashed = demo.

STORY: The reader sees the question as the entry's title, reads the answer, and finds each cited observation labelled at its side with site, published and retrieved dates and what was checked; hovering a marker lifts its label.

FIRST VIEWPORT: 288px oxblood rail (wordmark, New conversation, dated groups); context bar with title and DEMO tag; thread grid of dateline 112px, answer 640px, label rail 280px at >= 1180px pane width; composer docked under the answer column.

FORM: Accession Labels, 4th of 7 grounded candidates (museum accession labels), seed:6f9d8d33a67de935. Raises: shared-baseline repeat observations (Botanical Folio); hairline seams, isolated delete (Developer Console); focused label lifts while others quiet (Title Card Wall).

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
