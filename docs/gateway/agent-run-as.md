---
summary: "Per-agent OS identity for tool-spawned child processes"
title: "Agent run-as identity"
sidebarTitle: "Agent run-as"
read_when: "You run multiple agents on one gateway and want OS-level filesystem isolation between them."
status: active
---

OpenClaw can spawn an agent's tool children under a specific OS user and group with `agents.list[].runAs`. This adds **defense in depth** to the existing workspace and tool-policy boundaries: even if an agent's prompt is steered into reading or writing outside its workspace, the operating system enforces filesystem permissions on the spawned process.

This is an **operator-only** field. It is only honored when set in `openclaw.json` on disk and cannot be overridden by channel bindings, prompts, or the model.

## When to use it

`runAs` is the right tool when:

- You run multiple agents on one gateway (one per human, or one per team) and want filesystem isolation between them.
- You have already created dedicated Linux users for each agent (`agent-a`, `agent-b`) and set workspace ownership accordingly.
- You want to fail closed: an unresolvable `runAs` should prevent the session from starting, not silently fall through.

`runAs` is **not** a replacement for sandboxing. It does not isolate network, syscalls, or mounts. For full containment, use the [sandboxing](/gateway/sandboxing) configuration alongside `runAs`.

## Configuration

```json5
{
  agents: {
    list: [
      { id: "main" },
      {
        id: "assistant-a",
        runAs: { user: "agent-a" },
      },
      {
        id: "assistant-b",
        runAs: { user: "agent-b", group: "agent-shared" },
      },
    ],
  },
}
```

| Field         | Type              | Notes                                                                                                                                         |
| ------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `runAs.user`  | string            | OS username, or a numeric uid as a decimal string. Looked up in `/etc/passwd` at session start.                                               |
| `runAs.group` | string (optional) | OS group name, or a numeric gid as a decimal string. Defaults to the user's primary group from passwd. Required when `user` is a numeric uid. |

## What gets spawned under `runAs`

When the agent calls one of these built-in OpenClaw tools, the spawned child process carries the `runAs` uid and gid:

- `bash` — the shell that runs the agent's command
- `find` — the underlying `fd` process
- `grep` — the underlying `ripgrep` process
- The `tool-search` code-mode child (runs agent-supplied JavaScript)

## What does not get `runAs`

By design, `runAs` is scoped to **agent-driven** tool calls. The following remain under the gateway user's identity:

- The OpenClaw gateway process itself, including the agent harness loop.
- MCP server subprocesses, provider services, shell snapshots, and other operator-controlled setup processes.
- Tool calls executed by an external ACP backend's own runtime (for example, codex's built-in bash). The OpenClaw layer cannot reach inside the harness to apply uid/gid to its internal tools. If you need this isolation for those tools today, run a separate OpenClaw process per agent under a distinct OS user.

## Platform support

- **Linux and macOS:** supported.
- **Windows:** not supported. OpenClaw rejects `runAs` at config load on Windows. Remove the field or run OpenClaw on a POSIX host.

## Required setup

The gateway process must be allowed to switch identity. In practice that means one of:

- Running the gateway as root and letting it drop to the target users.
- Granting `CAP_SETUID` and `CAP_SETGID` to the gateway binary on Linux.

If the gateway does not have permission, the agent session will fail to start with a clear error rather than fall back to the gateway identity.

You must also ensure the `runAs` user can read everything the agent needs to work:

- The agent workspace (`workspace`, `agentDir`).
- The agent state SQLite (`state/openclaw.sqlite`) and per-agent SQLite at `agents/<agentId>/agent/openclaw-agent.sqlite` if any tools need to write to them.
- Any auxiliary tool binaries you reference (for example, the path to `fd` and `ripgrep`).

## Error model

`runAs` is **fail-closed**. The agent session refuses to start when:

- The configured user or group is not present in `/etc/passwd` or `/etc/group`.
- A numeric uid is given without an explicit group (no primary gid to infer).
- The host platform is Windows.
- The gateway process lacks the privilege to drop identity at spawn time.

OpenClaw never falls back to the gateway identity when `runAs` is set but cannot be honored.

## Known limitations

- Users defined only in NSS-backed sources (LDAP, Active Directory, SSSD) are not visible. Only `/etc/passwd` and `/etc/group` are consulted.
- Supplementary groups are not applied; the agent only gets its primary group (or the explicit `runAs.group`).
- `chroot`, cgroups, and namespace isolation are out of scope. Use a sandbox backend for those guarantees.
- ACP backend internal tool calls keep the gateway identity; see above.
