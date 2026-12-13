# Demo notes for the current dashboard

Use the values shown on the dashboard at recording time. The dataset may change before submission.

1. Open the atlas. Explain that EpiPDF reconstructs structured outbreak series from WHO AFRO bulletin tables. The map sums increases in cumulative case totals across diseases over six weeks through the last week in the dataset. It includes first reports. Select List to see the country totals. Grey indicates no numeric value in that window.
2. Choose Ghana, then cholera. Switch between total cases, new cases and deaths. Move the slider to show how the chart and report identifier change together. Gaps in the chart indicate missing weeks.
3. Open Ghana story and choose Latest. Select View report to compare Ghana’s last two cholera reports. In this snapshot the total falls from 7,098 to 7,086 across a seven-week gap. This is a revision to a reported total. Extracted rows opens the bulletin’s JSON in GitHub. WHO archive opens the source collection.
4. Open Verification. Identify the arithmetic pass rate as a percentage of rows checked. The independent parser agreement is a separate measure. Show the excluded rows and the limitations, including incomplete source coverage and the skipped live WHO cross-check in this snapshot.
5. Finish with the source archive and repository. Data includes bulletin identifiers and page numbers where available.

Before recording, reconcile the figures and claims in `docs/demo-script.md` with the latest dataset and audit. In particular, the current snapshot does not establish that every flagged row was excluded or that every figure has a PDF page. It should not be presented as a live map of active outbreaks.
