import type { OpenClawConfig } from "../config/types.openclaw.js";
import { resolveAgentConfig } from "./agent-scope.js";
import { resolveRunAs, type ResolvedRunAs } from "./run-as-resolver.js";

/**
 * Resolves the OS identity for tool-spawned children of `agentId`. Returns null
 * when the agent has no runAs config or when the resolved identity matches the
 * current process. Throws RunAsConfigError when the config is present but
 * cannot be honored — callers should refuse to start the session.
 */
export function resolveAgentRunAs(
  cfg: OpenClawConfig,
  agentId: string | undefined,
): ResolvedRunAs | null {
  if (!agentId) {
    return null;
  }
  const agent = resolveAgentConfig(cfg, agentId);
  return resolveRunAs(agent?.runAs);
}
