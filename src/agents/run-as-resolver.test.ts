import { describe, expect, it } from "vitest";
import { RunAsConfigError, resolveRunAs } from "./run-as-resolver.js";

const FIXTURE_PASSWD = [
  "root:x:0:0:root:/root:/bin/bash",
  "agent-a:x:1100:1200:Agent A:/home/agent-a:/bin/bash",
  "agent-b:x:1101:1201:Agent B:/home/agent-b:/bin/bash",
  "# comment line",
  "",
].join("\n");

const FIXTURE_GROUP = [
  "root:x:0:",
  "agent-shared:x:1500:agent-a,agent-b",
  "agent-a:x:1200:",
  "",
].join("\n");

function readFixture(path: string): string {
  if (path === "/etc/passwd") return FIXTURE_PASSWD;
  if (path === "/etc/group") return FIXTURE_GROUP;
  throw Object.assign(new Error(`ENOENT ${path}`), { code: "ENOENT" });
}

const HOST = {
  platform: "linux" as NodeJS.Platform,
  getuid: () => 501,
  getgid: () => 20,
  readFileSync: readFixture,
};

describe("resolveRunAs", () => {
  it("returns null when config is absent", () => {
    expect(resolveRunAs(undefined, HOST)).toBeNull();
  });

  it("resolves a username to uid + primary gid via /etc/passwd", () => {
    expect(resolveRunAs({ user: "agent-a" }, HOST)).toEqual({ uid: 1100, gid: 1200 });
  });

  it("uses an explicit group name when provided", () => {
    expect(resolveRunAs({ user: "agent-a", group: "agent-shared" }, HOST)).toEqual({
      uid: 1100,
      gid: 1500,
    });
  });

  it("accepts numeric uid when paired with explicit group", () => {
    expect(resolveRunAs({ user: "1100", group: "1200" }, HOST)).toEqual({ uid: 1100, gid: 1200 });
  });

  it("rejects a numeric uid without a group (no passwd record to infer from)", () => {
    expect(() => resolveRunAs({ user: "1100" }, HOST)).toThrow(RunAsConfigError);
  });

  it("rejects an unknown user", () => {
    expect(() => resolveRunAs({ user: "ghost" }, HOST)).toThrow(/was not found in/);
  });

  it("rejects an unknown group", () => {
    expect(() => resolveRunAs({ user: "agent-a", group: "ghost" }, HOST)).toThrow(
      /was not found in/,
    );
  });

  it("returns null when resolved identity matches current process (no-op skip)", () => {
    const same = { ...HOST, getuid: () => 1100, getgid: () => 1200 };
    expect(resolveRunAs({ user: "agent-a" }, same)).toBeNull();
  });

  it("hard-rejects on Windows", () => {
    const win = { ...HOST, platform: "win32" as NodeJS.Platform };
    expect(() => resolveRunAs({ user: "agent-a" }, win)).toThrow(/Windows/);
  });

  it("rejects an empty user string", () => {
    expect(() => resolveRunAs({ user: "   " }, HOST)).toThrow(/must not be empty/);
  });
});
