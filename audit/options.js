/* The improvement options the auditor scores, round by round.
   make(base, built) gets the metrics of the audited release (base) and of the branch with the
   round-2 fixes built (built). An option built on the branch takes its effect from what the
   auditor MEASURED there; the others carry an ESTIMATE, with the reasoning in "basis".
   group: options in the same group exclude each other (pick one or none). */
"use strict";
function make(base, built, reg) {
  const C = reg.costs, I = reg.inbox, A = reg.accuracy;
  const th = C.share.thinking, inp = C.share.input, readHalf = C.shareByPath.readNightQueue;
  const thinkTok = C.perPageRead.thinkTokens * C.requestsPerScanMedian;
  const thinkCut = function (keep) {
    return {
      inrPerScan: { mul: 1 - th * (1 - keep) },
      thinkingShare: { set: th * keep / (1 - th * (1 - keep)) },
      tokensPerScan: { add: -thinkTok * (1 - keep) }
    };
  };
  const meas = function (m) { return { set: built[m] }; };
  return [
    // ---------- round 2: built on the branch and measured ----------
    { id: "fix-dups", round: 2, status: "built", factors: ["accuracy", "efficiency"], effort: "S", risk: "none",
      title: "Fix the two functions defined twice",
      what: "14.03's bill-check list had the same name as the Scan accuracy page's \u201cPossible errors in saved cases\u201d list, so that page showed \u201cNo patient waiting for a bill\u201d instead. Renamed the bill one; removed a second copy of b64ToBytes.",
      basis: "Measured: duplicate functions 2 \u2192 0.", effects: { majorBugs: meas("majorBugs"), codeSmells: meas("codeSmells") } },
    { id: "contrast", round: 2, status: "built", factors: ["aesthetics", "clarity"], effort: "S", risk: "none",
      title: "Readable grey for hints and notes",
      what: "The hint grey (#9a9ea8) is too faint on white (2.6:1). Darkened to #646a76 (5:1), which passes the WCAG AA reading standard everywhere.",
      basis: "Measured: text failing contrast " + base.contrastFails + " \u2192 " + built.contrastFails + " places.", effects: { contrastFails: meas("contrastFails") } },
    { id: "type-scale", round: 2, status: "built", factors: ["clarity", "aesthetics", "interface"], effort: "S", risk: "low",
      title: "No text under 12 px, one type scale",
      what: "Hints, labels and table text at 9.5\u201311.5 px raised to 12 px; half sizes (12.5, 13.5, 14.5, 17) folded into 13, 14, 18. Small badges keep their size.",
      basis: "Measured: share of text under 12 px " + Math.round(base.tinyTextShare * 100) + "% \u2192 " + Math.round(built.tinyTextShare * 100) + "%; text sizes on one screen " + base.fontSizesMax + " \u2192 " + built.fontSizesMax + ".",
      effects: { tinyTextShare: meas("tinyTextShare"), fontSizesMax: meas("fontSizesMax") } },
    { id: "banner", round: 2, status: "built", factors: ["clarity"], effort: "S", risk: "none",
      title: "Retire the \u201cREQUESTS (FREE TIER)\u201d banner",
      what: "It showed 0/15 per minute on every scan, check, costs and accuracy page. Inbox cases are read by the sheet through the paid half-price queue, so it meant nothing there. Now it shows only while a case is read on this phone, labelled \u201cThis phone's Gemini requests\u201d.",
      basis: "Measured: untrue labels 1 \u2192 0.", effects: { misleadingLabels: meas("misleadingLabels") } },
    { id: "labels", round: 2, status: "built", factors: ["clarity", "ease"], effort: "S", risk: "none",
      title: "Name every input; fingertip-size price boxes",
      what: "The Costs page's price boxes had no names (a screen reader or voice typing can't find them) and were under 24 px tall; scrolling tables can now be reached by keyboard.",
      basis: "Measured: unnamed controls " + base.unlabelled + " \u2192 " + built.unlabelled + "; small controls " + base.smallTargets + " \u2192 " + built.smallTargets + ".",
      effects: { unlabelled: meas("unlabelled"), smallTargets: meas("smallTargets") } },
    { id: "next-case", round: 2, status: "built", estimate: true, factors: ["ease"], effort: "S", risk: "none",
      title: "\u201cNext case to check \u2192\u201d on every inbox case",
      what: "After checking a case the resident goes straight to the oldest case still waiting (same kind first), with a count of how many are left, instead of going back to the list.",
      basis: "Estimate: " + I.waitingToBeChecked + " of " + I.casesSince1Dec + " December cases are unchecked; removing the trip back to the list is expected to clear about a third of that backlog (38% \u2192 25%). Will show in the registry after a week of use.",
      effects: { waitingShare: { set: 0.25 } } },

    // ---------- round 3: scored, not built ----------
    { id: "think-low", round: 3, status: "setting", group: "thinking", factors: ["cost", "efficiency"], effort: "none (a setting)", risk: "test first",
      title: "Thinking: medium \u2192 low",
      what: "Every one of the 647 sheets read since 13.62 went with thinking \u201cmedium\u201d. Thinking is " + Math.round(th * 100) + "% of the spend. Switch it on the Costs page; no code.",
      basis: "Estimate: low halves the thinking tokens (Google publishes no ratio). Cost per case \u20b9" + C.inrPerScanMedian.toFixed(2) + " \u2192 \u20b9" + (C.inrPerScanMedian * (1 - th * 0.5)).toFixed(2) + ". Accuracy assumed 5% worse until the 30-case test set (PR #11) says otherwise.",
      effects: Object.assign(thinkCut(0.5), { fieldErrorRate: { mul: 1.05 } }) },
    { id: "think-minimal", round: 3, status: "setting", group: "thinking", factors: ["cost", "efficiency"], effort: "none (a setting)", risk: "test first",
      title: "Thinking: medium \u2192 minimal",
      what: "Almost no thinking: the cheapest and fastest reading. Most likely to slip on messy handwriting and tick boxes.",
      basis: "Estimate: thinking tokens \u221285%. Cost per case \u2192 \u20b9" + (C.inrPerScanMedian * (1 - th * 0.85)).toFixed(2) + ". Accuracy assumed 25% worse until tested.",
      effects: Object.assign(thinkCut(0.15), { fieldErrorRate: { mul: 1.25 } }) },
    { id: "prompt-cache", round: 3, status: "not built", factors: ["cost", "efficiency"], effort: "S (sheet script)", risk: "test first",
      title: "Send the fixed instructions as a system instruction",
      what: "Each page read sends ~" + C.perPageRead.inTokens + " tokens in, of which ~2,350 are the same instructions every time. Sent as a system instruction they form a repeated prefix that Google's automatic cache bills at a tenth.",
      basis: "Estimate: input spend \u221261% if the cache hits (it needs requests close together, which the night queue does). Cost \u00d7" + (1 - inp * 0.61).toFixed(2) + ".",
      effects: { inrPerScan: { mul: 1 - inp * 0.61 } } },
    { id: "read-at-once", round: 3, status: "not built", group: "reading", factors: ["speed", "cost"], effort: "S (sheet script)", risk: "cost",
      title: "Read daytime uploads at once (full price)",
      what: "Cases uploaded 8 am\u20138 pm are read straight away instead of going through the half-price queue; night uploads still queue.",
      basis: "Estimate: turnaround " + Math.round(I.turnaroundMinMedian) + " \u2192 ~3 min; ~70% of reads at double price, so cost \u00d7" + (1 + readHalf * 0.7).toFixed(2) + ".",
      effects: { turnaroundMin: { set: 3 }, inrPerScan: { mul: 1 + readHalf * 0.7 } } },
    { id: "read-now", round: 3, status: "not built", group: "reading", factors: ["speed", "cost"], effort: "S", risk: "none",
      title: "\u201cRead now\u201d button for urgent cases only",
      what: "The upload stays in the half-price queue unless someone taps Read now on the case (full price, ~2 min).",
      basis: "Estimate: ~15% of cases use it; median turnaround barely moves (25 \u2192 22 min), cost \u00d7" + (1 + readHalf * 0.15).toFixed(2) + ".",
      effects: { turnaroundMin: { set: 22 }, inrPerScan: { mul: 1 + readHalf * 0.15 } } },
    { id: "poll-faster", round: 3, status: "not built", factors: ["speed"], effort: "S (setting + trigger)", risk: "quota",
      title: "Check the inbox every 5 min instead of 10",
      what: "Halves the wait before an upload is sent and before its answer is collected.",
      basis: "Estimate: turnaround \u22125 min. Doubles the scanner trigger's run time, which counts against Apps Script's daily trigger quota.",
      effects: { turnaroundMin: { add: -5 } } },
    { id: "boot-call", round: 3, status: "not built", factors: ["speed", "efficiency"], effort: "M (app + script)", risk: "low",
      title: "One request on opening instead of ten",
      what: "Models, rosters, prompts, learned fixes, scan map, thinking level and ECG counts come back in one answer.",
      basis: "Estimate: separate requests on opening " + base.sheetCallsOnOpen + " \u2192 2.",
      effects: { sheetCallsOnOpen: { set: 2 } } },
    { id: "lazy-load", round: 3, status: "not built", factors: ["speed", "efficiency"], effort: "L", risk: "low",
      title: "Load billing, stock, echo and the Word templates only when opened",
      what: "The app is one 1.4 MB file; residents checking scans download the billing, stock and report-template code every time.",
      basis: "Estimate: download " + base.gzipKB + " \u2192 ~250 KB compressed; cold open over 4G " + base.coldOpenMs + " \u2192 ~" + Math.round(base.coldOpenMs * 0.68) + " ms (download time scales with size).",
      effects: { gzipKB: { set: 250 }, coldOpenMs: { mul: 0.68 } } },
    { id: "review-focus", round: 3, status: "not built", factors: ["ease", "interface"], effort: "L", risk: "low",
      title: "Checking page opens on what needs a look",
      what: "Fields marked \u201c?\u201d, app-check warnings and the sections that are most often wrong (Plan, Utilization grid, Patient details) open first; the rest fold under \u201cn values look fine\u201d.",
      basis: "Estimate: buttons on the checking page 232 \u2192 ~70; average screen 63 \u2192 ~45; backlog a further 25% \u2192 18%.",
      effects: { maxButtons: { set: 70 }, avgButtons: { set: 45 }, waitingShare: { min: 0.18 } } },
    { id: "label-gate", round: 3, status: "not built", factors: ["accuracy"], effort: "M", risk: "slower saves",
      title: "No \u201clooks right\u201d on a \u201c?\u201d field; full check 1 case in 10",
      what: "A case can't be saved until every \u201c?\u201d value is confirmed or changed, and one case in ten asks a doctor to tick every section. Makes the accuracy log trustworthy again.",
      basis: "Estimate: cases saved with no change " + Math.round(A.savedWithNoChangeShare * 100) + "% \u2192 ~50%. Checks take a little longer (backlog +3 points).",
      effects: { savedNoChangeShare: { set: 0.5 }, waitingShare: { add: 0.03 } } },
    { id: "rule-checks", round: 3, status: "not built", factors: ["accuracy"], effort: "M", risk: "none",
      title: "Offline rule checks on the worst sections",
      what: "Without Gemini: PTCA-to ticks must match the final-diagnosis vessels (Plan, " + Math.round(A.hotSpots[0].rate * 100) + "% wrong), device sizes must be real catalogue sizes (Utilization grid), dates must fit the upload day (Patient details).",
      basis: "Estimate: catches about a third of the errors in those three sections; field error rate " + (A.fieldErrorRate * 100).toFixed(1) + "% \u2192 ~3.7%.",
      effects: { fieldErrorRate: { mul: 0.88 } } },
    { id: "second-read", round: 3, status: "not built", factors: ["accuracy", "cost"], effort: "M", risk: "cost",
      title: "Second reading of doubtful pages by another model",
      what: "Pages with \u201c?\u201d values are read again by a second model; where the two disagree the value is flagged for the resident.",
      basis: "Estimate: field error rate \u00d70.8; cost \u00d71.15.",
      effects: { fieldErrorRate: { mul: 0.8 }, inrPerScan: { mul: 1.15 } } },
    { id: "quiet-cag", round: 3, status: "not built", factors: ["ease"], effort: "S (sheet script)", risk: "safety check",
      title: "Quiet note, not a warning, for a CAG no. taken from the diagram",
      what: "Half the warnings are \u201cthe proforma has no CAG number \u2014 taken from the diagram\u201d. When the diagram's number is clean (digits, right year) it becomes a grey note.",
      basis: "Estimate: cases arriving with a warning " + Math.round(I.warningShare * 100) + "% \u2192 ~19%. Removes a prompt to check the number against the paperwork, so it is your call.",
      effects: { warningShare: { set: 0.19 } } },
    { id: "nav-group", round: 3, status: "not built", factors: ["interface"], effort: "S", risk: "none",
      title: "PC menu: put Costs, Accuracy, ECG upload and the Sheet under \u201cAdmin\u201d",
      what: "The PC menu has 11 items; residents use four of them.",
      basis: "Estimate: menu items 11 \u2192 8.",
      effects: { navItems: { set: 8 } } }
  ];
}
module.exports = { make };
