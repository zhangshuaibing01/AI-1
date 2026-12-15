import { describe, expect, it } from "vitest";
import {
  classifyGatewayTool,
  decodeCursor,
  encodeCursor,
  exposedName,
  internalToolVisible,
  isLingxingProxyTool,
  parseBearer,
  permits,
  rpcError,
  rpcResult,
  upstreamToolVisible
} from "../../src/gateway";
import type { ToolPermission } from "../../src/gateway";
import { INTERNAL_TOOLS } from "../../src/operations-mcp";

describe("网关权限判定", () => {
  it("读取工具只受 Read 控制", () => {
    expect(permits("read", { canRead: true, canWrite: false })).toBe(true);
    expect(permits("read", { canRead: false, canWrite: true })).toBe(false);
  });

  it("写入与混合工具受 Write 控制", () => {
    expect(permits("write", { canRead: true, canWrite: false })).toBe(false);
    expect(permits("write", { canRead: false, canWrite: true })).toBe(true);
    expect(permits("mixed", { canRead: true, canWrite: false })).toBe(false);
    expect(permits("mixed", { canRead: false, canWrite: true })).toBe(true);
  });

  it("未确认行为的工具永不开放", () => {
    expect(permits("unknown", { canRead: true, canWrite: true })).toBe(false);
  });
});

describe("令牌解析", () => {
  it("解析 Bearer", () => {
    expect(parseBearer("Bearer ai1_abc")).toBe("ai1_abc");
    expect(parseBearer("bearer   ai1_abc  ")).toBe("ai1_abc");
  });
  it("缺失或格式错误返回 null", () => {
    expect(parseBearer(null)).toBeNull();
    expect(parseBearer("Basic x")).toBeNull();
    expect(parseBearer("Bearer")).toBeNull();
  });
});

describe("工具命名与分类", () => {
  it("领星网关工具分类", () => {
    expect(classifyGatewayTool("help")).toBe("read");
    expect(classifyGatewayTool("search")).toBe("read");
    expect(classifyGatewayTool("approval_status")).toBe("read");
    expect(classifyGatewayTool("action")).toBe("mixed");
    expect(classifyGatewayTool("delete_order")).toBe("unknown");
  });

  it("对外名称带服务前缀，避免多服务同名冲突", () => {
    expect(exposedName("help")).toBe("lingxing_help");
    expect(exposedName("Action-2")).toBe("lingxing_action_2");
  });
});

describe("分页游标", () => {
  it("编码后可解码", () => {
    expect(decodeCursor(encodeCursor(50))).toBe(50);
  });
  it("非法游标回退到 0", () => {
    expect(decodeCursor("xx")).toBe(0);
    expect(decodeCursor(null)).toBe(0);
  });
});

describe("JSON-RPC 信封", () => {
  it("成功响应保留 id", () => {
    expect(rpcResult(7, { ok: true })).toEqual({ jsonrpc: "2.0", id: 7, result: { ok: true } });
  });
  it("错误响应带 code/message/data", () => {
    const e = rpcError(1, -32003, "权限不足", { required: "read" }) as {
      error: { code: number; message: string; data: unknown };
    };
    expect(e.error.code).toBe(-32003);
    expect(e.error.message).toBe("权限不足");
    expect(e.error.data).toEqual({ required: "read" });
  });
  it("空 id 归一化为 null", () => {
    expect((rpcResult(undefined, 1) as { id: unknown }).id).toBeNull();
  });
});
describe("领星代理全局隔离（P07-002）", () => {
  const proxyNames = ["lingxing_help", "lingxing_search", "lingxing_action", "lingxing_approval_status"];

  it("四个 lingxing_* 与 ai1_live_product 全部识别为代理入口", () => {
    for (const name of proxyNames) expect(isLingxingProxyTool(name)).toBe(true);
    expect(isLingxingProxyTool("ai1_live_product")).toBe(true);
    // 未来同步出的新领星工具同样禁止
    expect(isLingxingProxyTool("lingxing_delete_order")).toBe(true);
  });

  it("AI-1 内部业务工具不受影响", () => {
    for (const name of ["ai1_product_search", "ai1_product_get", "ai1_calendar_list", "ai1_knowledge_search", "ai1_task_list", "ai1_operation_log_create"]) {
      expect(isLingxingProxyTool(name)).toBe(false);
    }
    expect(isLingxingProxyTool("")).toBe(false);
  });

  it("上游注册表工具对全部身份都不可见", () => {
    const rows = [
      ...proxyNames.map((n) => ({ exposed_name: n, upstream_name: n.replace("lingxing_", ""), kind: "read", available: 1, behavior_verified: 1 })),
      { exposed_name: "lingxing_action", upstream_name: "action", kind: "mixed", available: 1, behavior_verified: 1 }
    ];
    const identities: ToolPermission[] = [
      { canRead: true, canWrite: false },
      { canRead: true, canWrite: true },
      { canRead: false, canWrite: true }
    ];
    for (const perm of identities) {
      for (const row of rows) expect(upstreamToolVisible(row, perm)).toBe(false);
    }
  });

  it("内部工具列表对四种身份都不含代理入口", () => {
    const identities: ToolPermission[] = [
      { canRead: true, canWrite: false },
      { canRead: true, canWrite: true },
      { canRead: false, canWrite: true },
      { canRead: true, canWrite: true }
    ];
    for (const perm of identities) {
      const readNames = INTERNAL_TOOLS.filter((t) => internalToolVisible(t.name, t.kind, perm)).map((t) => t.name);
      expect(readNames).not.toContain("ai1_live_product");
      expect(readNames.filter((n) => n.startsWith("lingxing_"))).toEqual([]);
    }
  });

  it("只读身份仍看不到写工具，读写身份仍看不到不可用工具", () => {
    const readOnly = { canRead: true, canWrite: false };
    const writeOnly = { canRead: false, canWrite: true };
    expect(internalToolVisible("ai1_operation_log_create", "write", readOnly)).toBe(false);
    expect(internalToolVisible("ai1_operation_log_create", "write", writeOnly)).toBe(true);
    expect(internalToolVisible("ai1_product_search", "read", readOnly)).toBe(true);
    expect(internalToolVisible("ai1_product_search", "read", writeOnly)).toBe(false);
    expect(
      upstreamToolVisible({ exposed_name: "lingxing_x", upstream_name: "x", kind: "read", available: 0, behavior_verified: 1 }, readOnly)
    ).toBe(false);
  });
});
