import { expect, it } from "vitest";
import { recordedServices } from "../../src/adapters/recorded.js";
import { review } from "../../src/review.js";
import type { Card, Voice } from "../../src/types.js";
import {
  card,
  comparison,
  entry,
  finding,
  history,
  margotRecording,
  prior,
  voice,
} from "../helpers/ledger.js";

async function rerun(
  ids: string[],
  findings: Card["findings"] = [],
  outcome: Voice["outcome"] = "APPROVED",
) {
  const r = margotRecording("functional");
  r.facts = {
    ...(r.facts as object),
    history: history(
      prior([entry(), { ...entry(), card: "works-and-proven", key: "R1-F2", location: "b.ts:2" }]),
    ).history,
  };
  r.comparison = comparison();
  r.cards = { safety: card(findings), "works-and-proven": card([], "works-and-proven") };
  r.voice = {
    ...voice(),
    outcome,
    band: "MEDIUM",
    dispositions: ids.map((id) => ({
      id,
      status: outcome === "CHANGES_REQUESTED" ? "established" : "dismissed",
      reason: "Checked at the current head",
    })),
  };
  return review(r.request, r.config, recordedServices(r));
}

it("treats two verified fixes named by ledger key like their current IDs throughout review", async () => {
  const canonical = await rerun(["verify-R1-F1", "verify-R1-F2"]);
  expect(canonical.kind).toBe("reviewed");
  const result = await rerun(["R1-F1", "R1-F2"]);
  expect(result.kind).toBe("reviewed");
  if (result.kind !== "reviewed" || canonical.kind !== "reviewed") return;
  expect(result.report).toContain("Open: 0 · Closed: 2");
  expect(result.voice).toEqual(canonical.voice);
  expect(result.decision).toEqual(canonical.decision);
  expect(result.decision.mergeEligible).toBe(false);
  expect(result.ledger.entries.map((e) => e.status)).toEqual(["fixed", "fixed"]);
  expect(result.ledger.receipt?.review.voice).toEqual(canonical.voice);
});

it("keeps established verification issues standing", async () => {
  const result = await rerun(["R1-F1", "R1-F2"], [], "CHANGES_REQUESTED");
  expect(result).toMatchObject({
    kind: "reviewed",
    convergence: { standing: 2 },
    decision: { mergeEligible: false },
  });
});

it.each([
  ["missing", ["R1-F1"], []],
  ["unknown", ["R1-F1", "R2-F2"], []],
  ["duplicate", ["R1-F1", "verify-R1-F1", "R1-F2"], []],
  ["raised again", ["R1-F1", "R1-F2"], [finding("MAJOR", { ledger: "R1-F1" })]],
  ["current info ID", ["R1-F1", "R1-F2"], [finding("MAJOR", { tag: "info", id: "R1-F1" })]],
  ["current advisory ID", ["R1-F1", "R1-F2"], [finding("MINOR", { id: "R1-F1" })]],
  ["shared ledger key", ["R1-F1", "R1-F2"], [finding("MAJOR", { tag: "info", ledger: "R1-F1" })]],
] as [string, string[], Card["findings"]][])("fails closed for %s", async (_, ids, findings) => {
  expect(await rerun(ids, findings)).toMatchObject({ kind: "error", stage: "voice" });
});

it("does not reinterpret an error as confirmation of a fix", async () => {
  const result = await rerun(["R1-F1", "R1-F2"], [], "ERROR");
  expect(result).toMatchObject({
    kind: "reviewed",
    convergence: { fixed: 0 },
    decision: { mergeEligible: false },
  });
});
