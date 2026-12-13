# EpiPDF demo script

**Maximum length:** 2 minutes. Narration only. Screen-record the live dashboard and the source bulletin. The timings are targets, with room for clicks and a short pause at the end.

## 0:00–0:16 · The problem

**Visual:** Show a WHO AFRO weekly bulletin PDF and zoom into its outbreak table. Highlight a row.

**Narration:**

> When an outbreak leaves the headlines, the need to understand it remains. WHO Africa's weekly bulletins contain vital information, but following one outbreak means piecing together PDF tables.

## 0:16–0:32 · The solution

**Visual:** Open the EpiPDF atlas. Show the map and country selector.

**Narration:**

> EpiPDF turns those bulletins into structured, explorable data. In our current snapshot, we've turned 110 bulletins into 265 country and disease series. Researchers can move from a regional view to one outbreak.

## 0:32–1:04 · Show Ghana

**Visual:** Open Ghana’s cholera chart. Drag the slider and point to the changing bulletin ID. Choose Ghana story, then Latest and View report. Show the two totals and the seven missing weeks.

**Narration:**

> Take Ghana's cholera outbreak. The available series begins with 24 suspected cases in August 2024 and reaches a reported peak of 7,098 cases and 51 deaths. Select the latest report. The total drops by 12 after seven missing weeks. EpiPDF keeps both figures and shows which bulletin each comes from.

## 1:04–1:37 · Show the audit

**Visual:** Open Verification. Point to arithmetic consistency, independent agreement, manual checks, and excluded rows. Open the audit link briefly if time permits.

**Narration:**

> Public-health data needs more than a clean chart. EpiPDF checks every extracted figure and publishes the audit. 95.9 percent of rows pass arithmetic checks. Two independent extraction engines are compared cell by cell. Five hand-verified ground-truth checks pass — and the whole thing is cross-checked live against WHO's own cholera dashboard. We exclude 268 error rows publicly. Uncertainty is visible, not hidden.

## 1:37–1:52 · What the world missed

**Visual:** Go to the Ebola evidence artwork — the dithered DR Congo row (8,978 cases / 4,336 deaths) beside its structured extraction, then the Kenya row (1 case, 1 death) and the exportation pathway. Alternatively, in the atlas: click DR Congo on the map first (the disease dropdown populates per country), then choose Ebola — the whole map repaints and the 15-week series ends at 8,978 cases / 4,336 deaths, bulletin oew-2026-w41 attached.

**Narration:**

> And one more thing. Right now, the second-largest Ebola outbreak in history is burning through the Democratic Republic of Congo — 8,978 cases, 4,336 dead — and it has already crossed a border: one case, one death, in Kenya. It never made your feed. It is row one of this dataset, with the source page attached.

## 1:52–2:00 · Close

**Visual:** Return to the Ghana chart. Repository URL on screen.

**Narration:**

> The pipeline, the dataset, and the audit are public — including everything we excluded. After the headlines fade, EpiPDF keeps the record.

## Recording checklist

- Rehearse with a timer. Leave room for page transitions and stay below the two-minute cap.
- Open the [live dashboard](https://nikolas-sapa.github.io/epipdf/) and a WHO bulletin before recording. Use the country selector and slider to keep the demo predictable.
- Confirm all figures against the latest dashboard and `web/data/audit.json` before recording. This script reflects the snapshot generated on December 13, 2026, at 04:24 UTC.
- The 95.9% value describes arithmetic checks on rows, not the share of all cells proven correct. Independent agreement is a separate metric. The build excludes rows with arithmetic errors and retains the audit flags.
- Source identifiers are shown for chart points. Page numbers are shown where available. Do not imply that every point links directly to a PDF page.
- The map covers a six-week window ending at the latest week in the dataset. It is not a live map of all active outbreaks.
- The Ebola figures are the bulletin snapshot through week 41, 2026 — say exactly that if asked; do not present them as today's count.
- If the Ebola evidence artwork fails to load, fall back to the atlas: click DR Congo on the map → disease dropdown → Ebola. (Verified working on the live site.)
- Add captions if time allows. Record a backup take and keep a still image of the Ghana chart available in case connectivity fails.
