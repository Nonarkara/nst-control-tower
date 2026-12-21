# MSH — Massacre Spatial Hallucination

> **When you find SH, massacre.**
>
> Owner’s design law. Read before designing, building, or reviewing any interface.
> Applies to every agent, every viewport, and every visual surface.

## 1. The definition

**Spatial hallucination (SH) is when an interface invents a reason for things to occupy space, instead of arranging them around how people read, choose, and act.**

The layout looks composed at first glance but cannot explain its own geometry.
A container has room, so a control expands. A row has height, so every sibling
stretches. A header has little to say, so padding makes it look important.
The user pays for those decisions with scrolling, lost context, and effort.

MSH means finding and removing that invented spatial demand. Treat SH as a
root design failure, not cosmetic polish. A working system can still have bad
design when its geometry makes a small task expensive.

**The test for every region:**

> Why is this here? Why this size? Why this far from that?

“The grid put it there,” “the container had room,” and “it looks balanced”
without a reading or task purpose are failed answers.

## 2. SH is bureaucracy

**SH is bureaucracy, and it accretes the way bad bureaucracy accretes.** Good
bureaucracy works like a bento box: neat, full of variety of nutrients, easy
to transport, effective, economically resource-oriented. Bad bureaucracy grows
by accretion: "we need this department." "we need this meeting." "we need a new
working group." "we need a new committee." Each layer arrives because the last
one existed, not because anything needed it — and the whole becomes bloated,
unbalanced, hard to read, longer than it should be, ugly.

That is precisely how SH accretes in an interface:

| Bureaucratic move | SH move in the interface |
| --- | --- |
| "We need this department" | "We need this panel" |
| "We need this meeting" | "We need this row" |
| "We need a new working group" | "We need another control" |
| "We need a new committee" | "We need another band" |

Bureaucrats act like they know things — and they do, but they know them
**through other people, usually those before them.** In code that is
inheritance without re-derivation: the last agent added a control, so this one
keeps it, because nobody re-asked what task it serves.

**The provenance question.** For every element ask: *who decided this was
needed, and what task does it serve?* "The previous agent put it there" and
"it was already here" are the bureaucratic answer — which is the SH answer. An
element that cannot name its task is a committee that never met.

**The target is a bento box, not a long buffet.** Good bureaucracy is compact
and varied: every compartment holds one real thing, compartments differ in
size because their contents differ, and the whole box is cheap to carry and
easy to run. That is the standard for an interface too:

- Every compartment holds real content, never padding.
- Compartments differ in size because their contents differ — uniform sizes are
  the sign nobody looked.
- The whole thing fits one screen, because the reader has to carry it.
- Nothing is added without a task that names it.

**Trained eyes see this instantly.** For someone who has seen good design
globally, bad design is obvious at a glance: disorganized, bloated,
unbalanced, hard to read, longer than it should be, ugly. Do not argue with
that reading — measure it and fix it.

## 3. How the failure spreads

1. An element expands without a task reason.
2. Its row, header, or panel grows to accommodate it.
3. Useful content falls below the first screen.
4. Related information and actions lose their shared context.
5. The user scrolls to reconstruct a picture the layout should have provided.
6. Repeated equal-sized blocks flatten hierarchy and make the journey monotonous.

Fix the first unnecessary expansion. Do not decorate the consequences.

## 4. Recognize SH on sight

| Symptom | What failed | Repair |
| --- | --- | --- |
| Gigantic top bar | Identity and navigation consume space needed by the task | Fit the bar to its useful contents; combine redundant rows |
| Unjustified gaps | Space stretches to satisfy a container | Use deliberate group spacing; remove unused tracks |
| Orphan photo or block | An element sits beside an unexplained void | Recompose its relationship to the content |
| Scattered actions | Related controls occupy separate rows or distant edges | Place them together at the decision point |
| Equal-weight everything | Repetition replaces hierarchy | Establish a first, second, and third reading priority |
| Accidental wrapping | Navigation breaks wherever width happens to run out | Choose deliberate groups and a responsive transition |
| Expensive small decision | A short task requires a long scroll | Bring the evidence and action into one useful view |
| Inflated controls | Short labels inherit container-sized boxes | Size to label, padding, and usable interaction target |
| Stretched cards | Short content inherits the tallest sibling’s height | Let content size itself unless comparison requires alignment |
| Empty hero or spacer | A section exists to manufacture importance | Remove the section or give real content its place |
| Overlapping chrome | Fixed or sticky regions obscure the work | Account for their occupied area and reduce their footprint |

These are symptoms to investigate in the rendered interface. A CSS property
alone does not prove SH.

## 5. The laws

### Space must have a job

Every region must support reading, grouping, comparison, orientation, interaction,
or deliberate emphasis. Name the job. If the region has none, remove the wasted
geometry. Never invent filler to justify an empty area.

### Chrome earns its pixels

Headers, navigation, toolbars, footers, and sticky bands fit their useful contents.
A brand name does not earn a giant top bar. Avoid stacking identity, page title,
status, and controls into separate bands when they form one coherent group.
Measure their combined footprint, including gaps and sticky offsets.

### Content determines size; the task determines the composition

Controls fit their labels, padding, and usable targets. Reading columns fit a
comfortable measure. Maps, charts, canvases, tables, and editors receive the space
needed to operate and understand them. Their value is not measured by text area.

Inspect fixed heights, minimum heights, full-width controls, fractional tracks,
equal-height cards, `space-between`, and stretch alignment. Each needs a reason
in the actual task. They are tools, not automatic violations.

### Compose the first screen before extending the page

For a compact dashboard, tool, or panel, first make the useful task composition
work at 390 × 844 and 1440 × 900. Check the intermediate 1024 px width too.
The first screen must explain where the user is, what matters, and what to do.

If the task can fit one screen, make it fit. If the content earns scrolling,
organize that scroll around meaningful reading or work. Preserve orientation
and keep related evidence close to its action.

Never force a fit by hiding overflow, clipping content, shrinking readable text,
removing earned features, or moving everything into nested scroll areas.

### Hierarchy must survive the viewport

One thing wins, then a second, then a third. Use differences in scale, weight,
placement, and grouping that remain obvious when squinting at a screenshot.
Within the house type system, use meaningful scale steps where appropriate;
do not make every element shout. The important picture must remain understandable
before scrolling fragments it.

### Relationships determine distance

Related controls stay together. Labels stay with their values. Explanations stay
with the decision they support. Use less space within a group than between groups.
Alignment serves these relationships; the grid does not dictate them.

### Responsive layout is a composition decision

Do not let desktop geometry simply fall into a long phone-sized stack.
Choose what stays together, what changes arrangement, and how navigation adapts.
Test long labels, real data, text enlargement, and expanded states. Fix accidental
wrapping without truncating the information needed to act.

### Whitespace is allowed; unexplained space is not

Whitespace can separate meaningful groups, support reading, or establish emphasis.
It becomes SH when it asks the reader to supply an intention the designer never had.
Density is not the goal. A readable, calm composition may need generous space.
Every such choice must still answer the three questions.

## 6. Repair procedure for agents

1. **Read the current instructions.** Apply `anti-slop-design`, project design laws,
   and anti-regression rules. Inspect the existing product before editing.
2. **State the user’s task in one sentence.** Identify the information and action
   needed to complete it, then choose the dominant element.
3. **Inspect the rendered geometry.** Start with the top bar and the first point
   where useful content leaves the viewport. Trace the expansion that caused it.
4. **Name each failure precisely.** Record the element, viewport, wasted space,
   and the reading or interaction cost. Do not call a surface “slop” as a diagnosis.
5. **Repair the cause.** Remove redundant wrappers and spacers, reduce unjustified
   padding, regroup related controls, correct track sizing, and recompose priorities.
6. **Preserve the product.** Keep live maps, charts, canvases, tickers, HUDs, earned
   content, keyboard access, readable type, and usable interaction targets.
   MSH authorizes removing waste; it does not override anti-regression rules.
7. **Render again.** Exercise real content, open menus, expanded panels, error states,
   and keyboard focus. Check that the repair did not move the problem elsewhere.
8. **Record evidence.** Provide before/after screenshots and measured changes.
   Apply the project’s release and independent-review requirements for visual work.

Do not solve SH by adding another spacer, decorative panel, badge, slogan,
stock image, or row of identical cards.

## 7. Evidence required before declaring a pass

Capture the real interface at 390, 1024, and 1440 px wide. Use 390 × 844 and
1440 × 900 for the first-screen checks; record the height used at 1024 px.

For each tested viewport, record:

- **Chrome cost:** top/bottom chrome height and percentage of viewport height;
  include the combined height of stacked fixed or sticky regions.
- **Task visibility:** whether the primary information and action are visible
  together; if scrolling is required, explain what content earns it.
- **Geometry failures:** unexplained gaps, orphan elements, inflated boxes,
  accidental wraps, overlap, clipping, and unnecessary horizontal scrolling.
- **Hierarchy:** the intended first, second, and third reading priorities and
  whether the screenshot makes them apparent.
- **Preservation:** important content, features, readable text, focus visibility,
  and usable targets still work after the change.

A large footprint is a prompt to investigate, not a universal numeric failure.
Explain geometry in relation to the task. Source scans and successful builds
cannot prove a visual pass. If rendering was unavailable, report **unverified**.

## 8. The agent’s completion report

Keep the report short and concrete:

- **Found:** element, viewport, and the task cost caused by its geometry.
- **Changed:** the unnecessary spatial demand removed or relationship repaired.
- **Verified:** screenshot references, measured before/after geometry, exercised
  interactions, and any required independent review.
- **Remaining:** unresolved SH or unverified states. Never claim a clean pass
  while these remain.

## The standing order

**When you find SH, massacre.**

Remove the invented need for space. Restore the useful picture. Make the screen
help the human read, choose, and act.

## 9. Flood operations and shared evidence

- Lead the station view with the place and its reading. Keep the relation, value
  and unit in one phrase. Use the shared bank-reading formatter for Thai and
  English. A reading at the bank, an unknown bank reference and zero measured
  rainfall have distinct labels.
- Keep the official DWR warning and the dashboard's gauge screening distinct.
  Put uncertainty first when DWR is unreachable or retained. Show the previous
  warning with its observation time when available. Reserve “current” for
  evidence whose source and observation time qualify.
- Report coverage using words that identify the denominator. The count of
  recent reports out of known stations answers a different question from the
  count of reporting stations with a usable bank reference. Use ICT for
  observation, retrieval and report generation. Attach the applicable label
  to each time, including in copied and printed briefs.
- Keep map mode visible by the map. Distinguish point observations, historical
  evidence and the road-elevation comparison. Contour units describe terrain
  elevation. Retained or missing station readings use an open marker and
  carry a text status in the station inspector.
- Test what a reader can infer from one phone viewport, a grayscale print or
  a forwarded LINE message. Replay an incomplete feed, an official warning,
  stale and retained warnings, equality at the bank and a measured zero.
