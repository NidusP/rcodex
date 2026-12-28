import { describe, expect, it } from "vitest";
import type { ProviderConnectivityReport } from "./app-model";
import {
  channelCanAddToWorkspace,
  channelShowsGptCodexReferenceHint,
  connectivityStatusHint,
  GPT_CODEX_REFERENCE_CHANNEL_HINT,
  isGptCodexReferenceProbe,
  providerProtocolReady,
  providerWorkspaceProbeAdmissible,
  workspaceChannelBlockReason,
} from "./workspace-provider-eligibility";

type Probe = Pick<
  ProviderConnectivityReport,
  "status" | "modelsCheck" | "textCheck" | "errorCode" | "wireApi"
>;

const exposedGpt = [
  {
    providerId: "p",
    upstreamModelId: "gpt-4o",
    exposed: true,
    imageProbeState: "unknown" as const,
    imageProbeCheckedAt: null,
    imageProbeErrorCode: null,
    referencedBy: [],
  },
];

const joinInput = (report: Probe | null) => ({
  configured: true,
  report,
  exposures: exposedGpt,
  exposureError: undefined as string | undefined,
  exposuresLoaded: true,
});

describe("workspace-provider-eligibility", () => {
  it("rejects degraded upstream even when gpt is exposed", () => {
    const report: Probe = {
      status: "degraded",
      modelsCheck: "ready",
      textCheck: "failed",
      errorCode: "upstream_http_error",
      wireApi: null,
    };
    expect(providerWorkspaceProbeAdmissible(report)).toBe(false);
    expect(channelCanAddToWorkspace(joinInput(report))).toBe(false);
    expect(workspaceChannelBlockReason(joinInput(report))).toContain("上游 HTTP");
    expect(connectivityStatusHint(report)).toContain("503");
  });

  it("admits full protocol ready", () => {
    const report: Probe = {
      status: "ready",
      modelsCheck: "ready",
      textCheck: "ready",
      errorCode: null,
      wireApi: "responses",
    };
    expect(providerProtocolReady(report)).toBe(true);
    expect(channelCanAddToWorkspace(joinInput(report))).toBe(true);
  });

  it("admits gpt codex reference probe with exposed gpt", () => {
    const report: Probe = {
      status: "ready",
      modelsCheck: "ready",
      textCheck: "failed",
      errorCode: "gpt_codex_client_required",
      wireApi: "responses",
    };
    expect(isGptCodexReferenceProbe(report)).toBe(true);
    expect(providerWorkspaceProbeAdmissible(report)).toBe(true);
    expect(channelCanAddToWorkspace(joinInput(report))).toBe(true);
    expect(channelShowsGptCodexReferenceHint(report)).toBe(true);
    expect(GPT_CODEX_REFERENCE_CHANNEL_HINT).toContain("Codex 客户端");
  });

  it("does not admit reference probe without wire", () => {
    const report: Probe = {
      status: "ready",
      modelsCheck: "ready",
      textCheck: "failed",
      errorCode: "gpt_codex_client_required",
      wireApi: null,
    };
    expect(isGptCodexReferenceProbe(report)).toBe(false);
    expect(channelCanAddToWorkspace(joinInput(report))).toBe(false);
  });
});