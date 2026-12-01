import { describe, expect, it } from "vite-plus/test";
import {
  applyVisibleOrder,
  mergeClosingKeys,
  moveItem,
  neighborKey,
  orderTabKeys,
  resolveRenameCommit,
  adjacentTab,
  EMPTY_TAB_HISTORY,
  forgetTabs,
  pinnedFirst,
  projectRuns,
  renameTabKey,
  stepTabHistory,
  tabForJump,
  tabsToClose,
  visitTab,
} from "./ThreadTabs.logic";

describe("orderTabKeys", () => {
  it("keeps the saved order and appends unseen tabs", () => {
    expect(orderTabKeys(["c", "a", "gone"], ["a", "b", "c", "d"])).toEqual(["c", "a", "b", "d"]);
  });
});

describe("applyVisibleOrder", () => {
  it("leaves hidden tabs in their slots", () => {
    expect(applyVisibleOrder(["a", "hidden", "b", "c"], ["c", "a", "b"])).toEqual([
      "c",
      "hidden",
      "a",
      "b",
    ]);
  });
});

describe("moveItem", () => {
  it("moves forward and back", () => {
    expect(moveItem(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
  });
});

describe("mergeClosingKeys", () => {
  it("keeps a closing tab after its old left neighbor", () => {
    expect(mergeClosingKeys(["a", "b", "c"], ["a", "c"], new Set(["b"]))).toEqual(["a", "b", "c"]);
  });

  it("puts a closing first tab back at the front", () => {
    expect(mergeClosingKeys(["a", "b"], ["b"], new Set(["a"]))).toEqual(["a", "b"]);
  });

  it("ignores keys that are not closing", () => {
    expect(mergeClosingKeys(["a", "b"], ["b"], new Set())).toEqual(["b"]);
  });
});

describe("neighborKey", () => {
  it("prefers the left neighbor", () => {
    expect(neighborKey(["a", "b", "c"], "b")).toBe("a");
    expect(neighborKey(["a", "b"], "a")).toBe("b");
    expect(neighborKey(["a"], "a")).toBeNull();
  });
});

describe("tabsToClose", () => {
  it("splits around the tab", () => {
    expect(tabsToClose(["a", "b", "c"], "b", "left")).toEqual(["a"]);
    expect(tabsToClose(["a", "b", "c"], "b", "right")).toEqual(["c"]);
    expect(tabsToClose(["a", "b", "c"], "b", "others")).toEqual(["a", "c"]);
  });
});

describe("resolveRenameCommit", () => {
  it("commits a trimmed changed title", () => {
    expect(resolveRenameCommit({ title: "  New title ", originalTitle: "Old" })).toEqual({
      action: "commit",
      title: "New title",
    });
  });

  it("rejects empty and whitespace-only titles", () => {
    expect(resolveRenameCommit({ title: "   ", originalTitle: "Old" })).toEqual({
      action: "reject-empty",
    });
  });

  it("no-ops when the trimmed title is unchanged", () => {
    expect(resolveRenameCommit({ title: " Old ", originalTitle: "Old" })).toEqual({
      action: "noop",
    });
  });
});

describe("tabsToClose with pins", () => {
  it("never takes pinned tabs, and all takes every other tab", () => {
    const pinned = new Set(["a"]);
    expect(tabsToClose(["a", "b", "c"], "c", "left", pinned)).toEqual(["b"]);
    expect(tabsToClose(["a", "b", "c"], null, "all", pinned)).toEqual(["b", "c"]);
  });
});

describe("pinnedFirst", () => {
  it("moves pinned tabs to the front in their own order", () => {
    expect(pinnedFirst(["a", "b", "c", "d"], new Set(["d", "b"]))).toEqual(["b", "d", "a", "c"]);
  });
});

describe("tabForJump", () => {
  it("takes positions 1-8 and makes 9 the last tab", () => {
    expect(tabForJump(["a", "b", "c"], 1)).toBe("b");
    expect(tabForJump(["a", "b", "c"], 5)).toBeNull();
    expect(tabForJump(["a", "b", "c"], 8)).toBe("c");
    expect(tabForJump([], 0)).toBeNull();
  });
});

describe("adjacentTab", () => {
  it("wraps at both ends", () => {
    expect(adjacentTab(["a", "b", "c"], "c", 1)).toBe("a");
    expect(adjacentTab(["a", "b", "c"], "a", -1)).toBe("c");
    expect(adjacentTab(["a", "b"], null, 1)).toBe("a");
  });
});

describe("tab history", () => {
  const visit = (keys: string[]) => keys.reduce(visitTab, EMPTY_TAB_HISTORY);

  it("walks visits back and forward, and a new visit drops forward", () => {
    const history = visit(["a", "b", "c"]);
    const back = stepTabHistory(history, -1)!;
    expect(back.key).toBe("b");
    expect(stepTabHistory(back.history, 1)!.key).toBe("c");
    const branched = visitTab(back.history, "d");
    expect(branched.entries).toEqual(["a", "b", "d"]);
    expect(stepTabHistory(branched, 1)).toBeNull();
  });

  it("ignores a repeat visit to the current tab", () => {
    const history = visit(["a"]);
    expect(visitTab(history, "a")).toBe(history);
  });

  it("forgets closed tabs and merges neighbors that become equal", () => {
    const history = visit(["a", "b", "a", "c"]);
    const forgotten = forgetTabs({ ...history, index: 2 }, new Set(["b"]));
    expect(forgotten.entries).toEqual(["a", "c"]);
    expect(forgotten.index).toBe(0);
  });
});

describe("renameTabKey", () => {
  it("swaps a draft key for its thread in place without duplicates", () => {
    expect(renameTabKey(["a", "draft:1", "b"], "draft:1", "t")).toEqual(["a", "t", "b"]);
    expect(renameTabKey(["t", "draft:1"], "draft:1", "t")).toEqual(["t"]);
  });
});

describe("projectRuns", () => {
  it("groups consecutive tabs of one project", () => {
    const runs = projectRuns([
      { key: "1", projectKey: "p" },
      { key: "2", projectKey: "p" },
      { key: "3", projectKey: "q" },
      { key: "4", projectKey: "p" },
    ]);
    expect(runs.map((run) => [run.projectKey, run.items.length])).toEqual([
      ["p", 2],
      ["q", 1],
      ["p", 1],
    ]);
  });
});
