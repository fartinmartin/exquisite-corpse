export * as Summary from "./summary.js";

import { Run } from "./run.js";

/** The end-of-run text: what happened per kind, what did not, and what to do next. */
export function format(report: Run.Report, options: { resume: string }): string[] {
  const lines: string[] = [];
  const verb = report.dryRun ? "would be" : "";
  lines.push(report.dryRun ? "== dry run: nothing was written ==" : "== summary ==");
  for (const kind of ["section", "corpse", "audit"] as const) {
    const row = report.counts[kind];
    const parts = Run.OUTCOMES.filter((outcome) => row[outcome] > 0).map(
      (outcome) => `${row[outcome]} ${outcome}`,
    );
    lines.push(`${kind.padEnd(8)} ${parts.length > 0 ? parts.join(", ") : "none"}`);
  }
  if (report.dryRun) lines.push(`(counts are what ${verb} done; ${report.writes} PDS writes)`);

  const skipped = report.results.filter((result) => result.outcome === "skipped");
  if (skipped.length > 0) {
    lines.push(`not imported (${skipped.length}):`);
    for (const result of skipped) lines.push(`  ${result.kind} ${result.id}: ${result.detail}`);
  }
  if (report.tombstones.length > 0) {
    lines.push(`corpses written with a tombstone panel (${report.tombstones.length}):`);
    for (const t of report.tombstones)
      lines.push(
        `  corpse ${t.corpse} ${t.type} panel (section ${t.sectionId || "?"}): ${t.reason}`,
      );
  }
  if (report.notes.length > 0) {
    lines.push(`imported with an adjustment (${report.notes.length}):`);
    for (const note of report.notes.slice(0, 20))
      lines.push(`  ${note.kind} ${note.id}: ${note.message}`);
    if (report.notes.length > 20)
      lines.push(`  … and ${report.notes.length - 20} more (see --report)`);
  }
  const failed = report.results.filter((result) => result.outcome === "failed");
  if (failed.length > 0) {
    lines.push(`FAILED (${failed.length}):`);
    for (const result of failed) lines.push(`  ${result.kind} ${result.id}: ${result.detail}`);
  }
  if (report.cidDrift)
    lines.push(
      "the PDS's CIDs differ from the locally computed ones: a re-run rewrites records instead of reporting them unchanged (harmless)",
    );

  switch (report.stopped) {
    case "rate-limited":
      lines.push(
        `RATE LIMITED: the PDS refused further writes. Wait up to an hour, then resume: ${options.resume} --skip-existing`,
      );
      break;
    case "budget":
      lines.push(
        `STOPPED at the write budget (${report.writes} writes this run). Wait for the hour to pass, then resume: ${options.resume} --skip-existing (or add --wait to sleep through it)`,
      );
      break;
    case "limit":
      lines.push(
        `stopped at --limit after ${report.writes} writes; resume: ${options.resume} --skip-existing`,
      );
      break;
    case "aborted":
      lines.push(
        `interrupted: finished the current item. Resume: ${options.resume} --skip-existing`,
      );
      break;
  }
  const notRun = report.results.filter((result) => result.outcome === "not-run").length;
  if (notRun > 0) lines.push(`${notRun} items were not reached`);
  return lines;
}
