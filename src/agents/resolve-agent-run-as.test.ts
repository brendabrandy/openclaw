import { describe, expect, it, vi } from "vitest";

const passwd = ["agent-a:x:1100:1200:Agent A:/home/agent-a:/bin/bash", ""].join("\n");
const group = ["agent-a:x:1200:", ""].join("\n");

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const readFileSync = ((p: string, enc?: BufferEncoding) => {
    if (p === "/etc/passwd") return passwd;
    if (p === "/etc/group") return group;
    return actual.readFileSync(p, enc);
  }) as typeof actual.readFileSync;
  return { ...actual, readFileSync, default: { ...actual, readFileSync } };
});

vi.spyOn(process, "getuid").mockReturnValue(501);
vi.spyOn(process, "getgid").mockReturnValue(20);

describe("resolveAgentRunAs", () => {
  it("returns null when agentId is undefined", async () => {
    const { resolveAgentRunAs } = await import("./resolve-agent-run-as.js");
    expect(
      resolveAgentRunAs({ agents: { list: [{ id: "main" }] } } as never, undefined),
    ).toBeNull();
  });

  it("returns null when the agent has no runAs config", async () => {
    const { resolveAgentRunAs } = await import("./resolve-agent-run-as.js");
    const cfg = { agents: { list: [{ id: "main" }] } } as never;
    expect(resolveAgentRunAs(cfg, "main")).toBeNull();
  });

  it("returns resolved uid/gid when the agent's runAs names a user", async () => {
    const { resolveAgentRunAs } = await import("./resolve-agent-run-as.js");
    const cfg = {
      agents: { list: [{ id: "worker", runAs: { user: "agent-a" } }] },
    } as never;
    expect(resolveAgentRunAs(cfg, "worker")).toEqual({ uid: 1100, gid: 1200 });
  });
});
