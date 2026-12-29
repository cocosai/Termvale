import { describe, expect, it } from "vitest";
import { rowRange, ROW_HEIGHT } from "../../components/sftp/useFileSelection";

describe("file selection", () => {
  it("includes rows outside the rendered virtual window in both directions", () => {
    const start = 101 * ROW_HEIGHT + 2;
    const end = 401 * ROW_HEIGHT + 15;
    expect(rowRange(start, end, 500)).toEqual({ first: 101, last: 401 });
    expect(rowRange(end, start, 500)).toEqual({ first: 101, last: 401 });
  });

  it("does not select the last row when dragging only in empty space", () => {
    const { first, last } = rowRange(8 * ROW_HEIGHT, 12 * ROW_HEIGHT, 4);
    expect(first).toBeGreaterThan(last);
    expect(rowRange(3 * ROW_HEIGHT, 9 * ROW_HEIGHT, 4)).toEqual({ first: 3, last: 3 });
  });
});
