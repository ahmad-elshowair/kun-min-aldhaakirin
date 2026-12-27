// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  diffV1Snapshots,
  parseComparePath,
  type ISnapshotRow,
  type IV1Snapshot,
} from "../../scripts/export-v1-snapshot";

// ───── V1 SNAPSHOT COMPARE ──────────────────────────────

const ROW_A = "00000000-0000-4000-8000-00000000000a";
const ROW_B = "00000000-0000-4000-8000-00000000000b";

const snapshotRow = (overrides: Partial<ISnapshotRow> = {}): ISnapshotRow => ({
  id: ROW_A,
  dhikr: "سُبْحَانَ اللَّهِ وَبِحَمْدِهِ",
  translation: "Glory be to Allah and praise Him",
  transliteration: "Subhanallah wa bihamdihi",
  bless: null,
  repeat: 100,
  audio: "https://example.com/audio.mp3",
  memberships: [{ name: "morning", order: 1, is_daily_routine: true }],
  ...overrides,
});

const snapshot = (rows: ISnapshotRow[]): IV1Snapshot => ({
  exported_at: "2026-12-20T00:00:00.000Z",
  rows,
});

describe("diffV1Snapshots", () => {
  it("reports nothing when every pinned row is identical", () => {
    const before = snapshot([
      snapshotRow(),
      snapshotRow({
        id: ROW_B,
        memberships: [
          { name: "morning", order: 3, is_daily_routine: true },
          { name: "evening", order: 5, is_daily_routine: true },
        ],
      }),
    ]);
    expect(diffV1Snapshots(before, snapshot(structuredClone(before.rows)))).toEqual(
      [],
    );
  });

  it("reports each changed core field with its before and after values", () => {
    const before = snapshot([snapshotRow()]);
    const after = snapshot([
      snapshotRow({ translation: "Edited translation", repeat: 33 }),
    ]);

    expect(diffV1Snapshots(before, after)).toEqual([
      `${ROW_A} translation: ${JSON.stringify(snapshotRow().translation)} -> "Edited translation"`,
      `${ROW_A} repeat: 100 -> 33`,
    ]);
  });

  it("reports a changed Daily-routine link or order", () => {
    const before = snapshot([snapshotRow()]);
    const after = snapshot([
      snapshotRow({
        memberships: [{ name: "morning", order: 2, is_daily_routine: true }],
      }),
    ]);

    expect(diffV1Snapshots(before, after)).toEqual([
      `${ROW_A} daily_routine: [morning#1] -> [morning#2]`,
    ]);
  });

  it("ignores Situational links added later and rows first seen after the export", () => {
    const before = snapshot([snapshotRow()]);
    const after = snapshot([
      snapshotRow({
        memberships: [
          { name: "protection", order: 1, is_daily_routine: false },
          { name: "morning", order: 1, is_daily_routine: true },
        ],
      }),
      snapshotRow({ id: ROW_B, dhikr: "أعوذ بالله السميع العليم من الشيطان الرجيم" }),
    ]);

    expect(diffV1Snapshots(before, after)).toEqual([]);
  });

  it("reports a pinned row that disappeared", () => {
    const before = snapshot([snapshotRow(), snapshotRow({ id: ROW_B })]);
    const after = snapshot([snapshotRow()]);

    expect(diffV1Snapshots(before, after)).toEqual([`${ROW_B}: row is missing`]);
  });
});

describe("parseComparePath", () => {
  it("returns null for a plain export", () => {
    expect(parseComparePath([])).toBeNull();
  });

  it("accepts --compare with a path, spaced or joined by =", () => {
    expect(parseComparePath(["--compare", "before.json"])).toBe("before.json");
    expect(parseComparePath(["--compare=before.json"])).toBe("before.json");
  });

  it("tolerates the -- separator that pnpm forwards after script arguments", () => {
    expect(parseComparePath(["--", "--compare", "before.json"])).toBe(
      "before.json",
    );
    expect(parseComparePath(["--"])).toBeNull();
  });

  it.each([
    [["--compar", "before.json"]],
    [["--compare"]],
    [["--force"]],
    [["--compare", "--", "before.json"]],
  ])(
    "rejects arguments that are not a plain export or a full --compare: %j",
    (args) => {
      expect(() => parseComparePath(args)).toThrow(/Usage/);
    },
  );
});
