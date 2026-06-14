import { EventEmitter } from "node:events";
import { Readable, Writable } from "node:stream";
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
    stdin: Writable;
    pid: number;
  };
  child.stdout = new Readable({ read() {} });
  child.stderr = new Readable({ read() {} });
  child.stdin = new Writable({
    write(_c, _e, cb) {
      cb();
    },
  });
  child.pid = 12345;
  queueMicrotask(() => {
    child.stdout.push(null);
    child.stderr.push(null);
    child.emit("exit", 0, null);
    child.emit("close", 0, null);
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

describe("createLocalBashOperations + runAs", () => {
  it("does not set uid/gid when runAs is omitted", async () => {
    const { createLocalBashOperations } = await import("./bash.js");
    const ops = createLocalBashOperations();
    await ops.exec("echo hi", "/tmp", { onData: () => {} });
    expect(spawnSpy).toHaveBeenCalledTimes(1);
    const options = spawnSpy.mock.calls[0]![2] as Record<string, unknown>;
    expect(options).not.toHaveProperty("uid");
    expect(options).not.toHaveProperty("gid");
  });

  it("threads runAs uid/gid into spawn options when provided", async () => {
    const { createLocalBashOperations } = await import("./bash.js");
    const ops = createLocalBashOperations({ runAs: { uid: 1100, gid: 1200 } });
    await ops.exec("echo hi", "/tmp", { onData: () => {} });
    expect(spawnSpy).toHaveBeenCalledTimes(1);
    const options = spawnSpy.mock.calls[0]![2] as Record<string, unknown>;
    expect(options.uid).toBe(1100);
    expect(options.gid).toBe(1200);
  });
});
