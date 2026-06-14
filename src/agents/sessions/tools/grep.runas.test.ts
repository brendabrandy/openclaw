import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const spawnSpy = vi.fn();

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return {
    ...actual,
    spawn: (...args: unknown[]) => spawnSpy(...args),
  };
});

function makeFakeChild() {
  const child = new EventEmitter() as EventEmitter & {
    stdout: Readable;
    stderr: Readable;
    killed: boolean;
    kill: () => boolean;
  };
  child.stdout = new Readable({ read() {} });
  child.stderr = new Readable({ read() {} });
  child.killed = false;
  child.kill = () => {
    child.killed = true;
    return true;
  };
  queueMicrotask(() => {
    child.stdout.push(null);
    child.stderr.push(null);
    child.emit("close", 0);
  });
  return child;
}

beforeEach(() => {
  spawnSpy.mockReset();
  spawnSpy.mockImplementation(() => makeFakeChild());
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createGrepToolDefinition + runAs", () => {
  it("threads runAs uid/gid into ripgrep spawn options", async () => {
    const { createGrepToolDefinition } = await import("./grep.js");
    const tool = createGrepToolDefinition("/tmp", { runAs: { uid: 1100, gid: 1200 } });
    await tool.execute("call-1", { pattern: "needle" });
    expect(spawnSpy).toHaveBeenCalledTimes(1);
    const options = spawnSpy.mock.calls[0]![2] as Record<string, unknown>;
    expect(options.uid).toBe(1100);
    expect(options.gid).toBe(1200);
  });

  it("does not set uid/gid when runAs is omitted", async () => {
    const { createGrepToolDefinition } = await import("./grep.js");
    const tool = createGrepToolDefinition("/tmp");
    await tool.execute("call-1", { pattern: "needle" });
    expect(spawnSpy).toHaveBeenCalledTimes(1);
    const options = spawnSpy.mock.calls[0]![2] as Record<string, unknown>;
    expect(options).not.toHaveProperty("uid");
    expect(options).not.toHaveProperty("gid");
  });
});
