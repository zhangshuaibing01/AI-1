import { describe, expect, it } from "vitest";
import { computeStatus } from "../../src/integrations";

describe("对接状态推导", () => {
  it("停用优先于其他状态", () => {
    expect(
      computeStatus({
        enabled: false,
        adapter: "github",
        hasActiveCredential: true,
        lastCheckOk: true,
        lastCheckStatus: "connected"
      })
    ).toBe("disabled");
  });

  it("无接口规范的适配器标记为待适配，永远不是已连接", () => {
    expect(
      computeStatus({
        enabled: true,
        adapter: "unsupported",
        hasActiveCredential: true,
        lastCheckOk: true,
        lastCheckStatus: "connected"
      })
    ).toBe("unadapted");
  });

  it("没有生效凭证为未配置", () => {
    expect(
      computeStatus({
        enabled: true,
        adapter: "github",
        hasActiveCredential: false,
        lastCheckOk: null,
        lastCheckStatus: null
      })
    ).toBe("unconfigured");
  });

  it("真实业务验证通过才是已连接", () => {
    expect(
      computeStatus({
        enabled: true,
        adapter: "github",
        hasActiveCredential: true,
        lastCheckOk: true,
        lastCheckStatus: "connected"
      })
    ).toBe("connected");
  });

  it("通用连通性检测不会升级为已连接", () => {
    expect(
      computeStatus({
        enabled: true,
        adapter: "generic",
        hasActiveCredential: true,
        lastCheckOk: true,
        lastCheckStatus: "pending_verify"
      })
    ).toBe("pending_verify");
  });

  it("凭证无效标记为凭证失效", () => {
    expect(
      computeStatus({
        enabled: true,
        adapter: "cloudflare",
        hasActiveCredential: true,
        lastCheckOk: false,
        lastCheckStatus: "credential_invalid"
      })
    ).toBe("credential_invalid");
  });

  it("其他失败为连接异常", () => {
    expect(
      computeStatus({
        enabled: true,
        adapter: "github",
        hasActiveCredential: true,
        lastCheckOk: false,
        lastCheckStatus: "error"
      })
    ).toBe("error");
  });

  it("未检测过为待验证", () => {
    expect(
      computeStatus({
        enabled: true,
        adapter: "github",
        hasActiveCredential: true,
        lastCheckOk: null,
        lastCheckStatus: null
      })
    ).toBe("pending_verify");
  });
});