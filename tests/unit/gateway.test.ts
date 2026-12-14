import { describe, expect, it } from "vitest";
import {
  classifyGatewayTool,
  decodeCursor,
  encodeCursor,
  exposedName,
  parseBearer,
  permits,
  rpcError,
  rpcResult
} from "../../src/gateway";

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