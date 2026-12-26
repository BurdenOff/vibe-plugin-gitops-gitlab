/**
 * BOFF-23756: merge requests carry their source branch, the list can be
 * filtered by it, and GitLab's "opened" state maps to the contract's open.
 */
import { afterEach, describe, expect, mock, test } from "bun:test";

import { GitLabProvider } from "../src/provider.js";

const original = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = original;
});

const stubHost = {
  storage: {
    get: async () => null,
    set: async () => {},
    delete: async () => true,
  },
} as never;

const mr = (iid: number, state: string, source: string) => ({
  id: 100 + iid,
  iid,
  title: `MR ${iid}`,
  state,
  created_at: "2026-12-20T00:00:00Z",
  updated_at: "2026-12-21T00:00:00Z",
  merged_at: state === "merged" ? "2026-12-21T00:00:00Z" : null,
  closed_at: state === "closed" ? "2026-12-22T00:00:00Z" : null,
  web_url: `https://gitlab.com/g/p/-/merge_requests/${iid}`,
  source_branch: source,
  target_branch: "main",
  sha: `sha${iid}`,
});

function serve(body: unknown, urls: string[]) {
  globalThis.fetch = mock(async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input.toString();
    urls.push(url);
    const payload = url.endsWith("/user") ? { username: "u" } : body;
    return new Response(JSON.stringify(payload), {
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
}

describe("GitLab merge request head branch", () => {
  test("maps source/target branch, sha, closed time and states", async () => {
    const urls: string[] = [];
    serve(
      [
        mr(1, "opened", "a"),
        mr(2, "merged", "b"),
        mr(3, "closed", "c"),
        mr(4, "locked", "d"),
      ],
      urls,
    );
    const p = new GitLabProvider(stubHost);
    await p.saveCredentials({ kind: "pat", token: "glpat-abc" });
    const list = await p.listPullRequests("g/p", { state: "all" });
    expect(list.map((x) => x.state)).toEqual([
      "open",
      "merged",
      "closed",
      "open",
    ]);
    expect(list[0]?.headBranch).toBe("a");
    expect(list[0]?.baseBranch).toBe("main");
    expect(list[0]?.headSha).toBe("sha1");
    expect(list[1]?.closedAt).toBe("2026-12-21T00:00:00Z");
    expect(list[2]?.closedAt).toBe("2026-12-22T00:00:00Z");
    expect(list[0]?.closedAt).toBeUndefined();
  });

  test("sends source_branch and filters the result", async () => {
    const urls: string[] = [];
    serve([mr(1, "merged", "lane/x"), mr(2, "opened", "other")], urls);
    const p = new GitLabProvider(stubHost);
    await p.saveCredentials({ kind: "pat", token: "glpat-abc" });
    const list = await p.listPullRequests("g/p", {
      state: "all",
      headBranch: "lane/x",
    });
    expect(list.map((x) => x.number)).toEqual([1]);
    const listUrl = urls.find((u) => u.includes("/merge_requests?")) ?? "";
    expect(new URL(listUrl).searchParams.get("source_branch")).toBe("lane/x");
  });
});
