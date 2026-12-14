import { expect, it } from "vitest";
import { handshake } from "../../src/mcp";

/**
 * 真实端点联调用例（不进 CI）：验证自研 Streamable HTTP 客户端
 * 能对 openmcp.lingxing.com 完成 initialize → initialized → tools/list → 鉴权探针，
 * 并在密钥无效时准确判定 AUTH_FAILED，而不是把 HTTP 200 当成功。
 */
it("真实领星端点：错误密钥必须被识别为认证失败", async () => {
  const r = await handshake(
    {
      url: "https://openmcp.lingxing.com/mcp-servers/lingxing-mcp",
      headerName: "X-Mcp-Key",
      headerValue: "invalid-probe-key-0000"
    },
    { minIntervalMs: 1100 }
  );
  console.log(
    "PROBE=" +
      JSON.stringify({
        ok: r.ok,
        code: r.error?.code,
        protocolVersion: r.protocolVersion,
        server: `${r.serverName ?? "-"} ${r.serverVersion ?? ""}`.trim(),
        toolNames: r.tools.map((t) => t.name),
        nextCursor: r.nextCursor,
        businessToolCount: r.businessToolCount,
        stages: r.stages.map((s) => ({ stage: s.stage, ok: s.ok, http: s.httpStatus, ms: s.latencyMs }))
      })
  );
  expect(r.error?.code).toBe("AUTH_FAILED");
  expect(r.protocolVersion).toBe("2025-06-18");
}, 60000);
