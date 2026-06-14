import fs from "node:fs";
import type { RunAsConfig } from "../config/types.agents.js";

/**
 * Resolved OS identity to apply to a spawned child process. When null, the
 * caller must spawn with no uid/gid override (current process identity).
 */
export type ResolvedRunAs = {
  uid: number;
  gid: number;
};

export class RunAsConfigError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "RunAsConfigError";
    this.code = code;
  }
}

/** Injectable hooks for tests so they can avoid touching the host's passwd/group databases. */
export type ResolveRunAsOptions = {
  platform?: NodeJS.Platform;
  getuid?: () => number | undefined;
  getgid?: () => number | undefined;
  readFileSync?: (path: string, encoding: BufferEncoding) => string;
};

const NUMERIC_ID_RE = /^\d+$/;
const PASSWD_PATH = "/etc/passwd";
const GROUP_PATH = "/etc/group";

function parseNumericId(value: string): number | null {
  if (!NUMERIC_ID_RE.test(value)) {
    return null;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

type PasswdRecord = { uid: number; gid: number };

function lookupPasswd(
  name: string,
  readFileSync: NonNullable<ResolveRunAsOptions["readFileSync"]>,
): PasswdRecord | null {
  // /etc/passwd format: name:passwd:uid:gid:gecos:home:shell. NSS-backed users
  // (LDAP/AD) are not visible here; that limitation is documented in the help text.
  let contents: string;
  try {
    contents = readFileSync(PASSWD_PATH, "utf8");
  } catch {
    return null;
  }
  for (const line of contents.split("\n")) {
    if (!line || line.startsWith("#")) {
      continue;
    }
    const fields = line.split(":");
    if (fields[0] !== name) {
      continue;
    }
    const uid = parseNumericId(fields[2] ?? "");
    const gid = parseNumericId(fields[3] ?? "");
    if (uid === null || gid === null) {
      return null;
    }
    return { uid, gid };
  }
  return null;
}

function lookupGroup(
  name: string,
  readFileSync: NonNullable<ResolveRunAsOptions["readFileSync"]>,
): number | null {
  let contents: string;
  try {
    contents = readFileSync(GROUP_PATH, "utf8");
  } catch {
    return null;
  }
  for (const line of contents.split("\n")) {
    if (!line || line.startsWith("#")) {
      continue;
    }
    const fields = line.split(":");
    if (fields[0] !== name) {
      continue;
    }
    return parseNumericId(fields[2] ?? "");
  }
  return null;
}

/**
 * Resolves an agent's runAs config to concrete uid/gid for spawn options.
 *
 * Returns null when no spawn override is needed (config absent, or the resolved
 * identity matches the current process). Throws RunAsConfigError when the
 * config is present but cannot be honored — callers must fail-closed.
 */
export function resolveRunAs(
  config: RunAsConfig | undefined,
  options: ResolveRunAsOptions = {},
): ResolvedRunAs | null {
  if (!config) {
    return null;
  }
  const platform = options.platform ?? process.platform;
  if (platform === "win32") {
    throw new RunAsConfigError(
      "run_as_unsupported_platform",
      "agents.list[].runAs is not supported on Windows. Remove the field or run OpenClaw on a POSIX host.",
    );
  }
  const getuid =
    options.getuid ?? (() => (typeof process.getuid === "function" ? process.getuid() : undefined));
  const getgid =
    options.getgid ?? (() => (typeof process.getgid === "function" ? process.getgid() : undefined));
  const readFileSync =
    options.readFileSync ?? ((path, encoding) => fs.readFileSync(path, encoding));

  const userText = config.user.trim();
  if (!userText) {
    throw new RunAsConfigError(
      "run_as_invalid_user",
      "agents.list[].runAs.user must not be empty.",
    );
  }
  let uid: number;
  let primaryGid: number | null = null;
  const numericUid = parseNumericId(userText);
  if (numericUid !== null) {
    uid = numericUid;
  } else {
    const record = lookupPasswd(userText, readFileSync);
    if (record === null) {
      throw new RunAsConfigError(
        "run_as_user_not_found",
        `agents.list[].runAs.user "${userText}" was not found in ${PASSWD_PATH}.`,
      );
    }
    uid = record.uid;
    primaryGid = record.gid;
  }

  let gid: number;
  const groupText = config.group?.trim();
  if (groupText) {
    const numericGid = parseNumericId(groupText);
    if (numericGid !== null) {
      gid = numericGid;
    } else {
      const looked = lookupGroup(groupText, readFileSync);
      if (looked === null) {
        throw new RunAsConfigError(
          "run_as_group_not_found",
          `agents.list[].runAs.group "${groupText}" was not found in ${GROUP_PATH}.`,
        );
      }
      gid = looked;
    }
  } else if (primaryGid !== null) {
    gid = primaryGid;
  } else {
    // Numeric uid with no group requires explicit group: we cannot infer a
    // primary gid without a passwd record.
    throw new RunAsConfigError(
      "run_as_group_required",
      `agents.list[].runAs.group is required when runAs.user is a numeric uid (got "${userText}").`,
    );
  }

  const currentUid = getuid();
  const currentGid = getgid();
  if (currentUid === uid && currentGid === gid) {
    return null;
  }
  return { uid, gid };
}
