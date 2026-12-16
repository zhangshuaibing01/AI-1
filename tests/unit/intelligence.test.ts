import { describe, expect, it } from "vitest";
import { computeNextRun, KNOWLEDGE_CATEGORIES, INSPECTION_RESULTS } from "../../src/intelligence";
import { INTERNAL_TOOLS, internalToolsFor } from "../../src/operations-mcp";

const FROM = new Date("2026-12-15T00:00:00.000Z"); // 北京时间 2026-12-15 08:00

describe("任务调度时间（业务时区）", () => {
  it("每日 09:00 上海时区：当天未到点则当天执行", () => {
    expect(computeNextRun({ frequency: "daily", schedule_time: "09:00", timezone: "Asia/Shanghai" }, FROM)).toBe("2026-12-15T01:00:00.000Z");
  });
  it("每日 07:00 已过点则顺延到次日", () => {
    expect(computeNextRun({ frequency: "daily", schedule_time: "07:00", timezone: "Asia/Shanghai" }, FROM)).toBe("2026-12-15T23:00:00.000Z");
  });
  it("每周一 09:00：从周二算出下周一", () => {
    expect(computeNextRun({ frequency: "weekly", schedule_time: "09:00", schedule_day: 1, timezone: "Asia/Shanghai" }, FROM)).toBe("2026-12-21T01:00:00.000Z");
  });
  it("每月 1 日 09:00：已过则下月", () => {
    expect(computeNextRun({ frequency: "monthly", schedule_time: "09:00", schedule_day: 1, timezone: "Asia/Shanghai" }, FROM)).toBe("2027-01-01T01:00:00.000Z");
  });
  it("一次性任务：未来日期返回、过去日期返回 null", () => {
    expect(computeNextRun({ frequency: "once", schedule_time: "09:00", run_date: "2026-12-20", timezone: "Asia/Shanghai" }, FROM)).toBe("2026-12-20T01:00:00.000Z");
    expect(computeNextRun({ frequency: "once", schedule_time: "09:00", run_date: "2026-12-01", timezone: "Asia/Shanghai" }, FROM)).toBeNull();
  });
  it("非法时间返回 null，不猜默认值", () => {
    expect(computeNextRun({ frequency: "daily", schedule_time: "bad", timezone: "Asia/Shanghai" }, FROM)).toBeNull();
  });
});

describe("P06 巡检与知识库常量", () => {
  it("巡检结果只使用统一五级", () => {
    expect(INSPECTION_RESULTS).toEqual(["normal", "warning", "critical", "insufficient", "pending"]);
  });
  it("知识库初始分类覆盖价格/活动/广告/库存/SOP/经验/平台", () => {
    expect(KNOWLEDGE_CATEGORIES).toEqual(["price", "activity", "advertising", "inventory", "sop", "experience", "platform"]);
  });
});

describe("P06 MCP 工具边界", () => {
  it("新增任务/巡检/知识/计划工具均为 ai1_ 前缀", () => {
    const p06 = INTERNAL_TOOLS.filter((t) => /task|inspection|knowledge|plan|findings/.test(t.name));
    expect(p06.length).toBeGreaterThanOrEqual(9);
    expect(p06.every((t) => t.name.startsWith("ai1_"))).toBe(true);
  });
  it("只读账号无法调用计划确认和任务执行", () => {
    const readOnly = internalToolsFor(true, false).map((t) => t.name);
    expect(readOnly).not.toContain("ai1_plan_confirm");
    expect(readOnly).not.toContain("ai1_task_run");
    expect(readOnly).toContain("ai1_knowledge_search");
  });
  it("写入工具不包含修改程序/配置的语义", () => {
    const writes = INTERNAL_TOOLS.filter((t) => t.kind === "write");
    expect(writes.some((t) => /deploy|config|source|github|secret/.test(t.name))).toBe(false);
  });
  it("P06-002 实时读取工具只读，且只读账号不可调用写入工具", () => {
    const liveTool = INTERNAL_TOOLS.find((t) => t.name === "ai1_live_product");
    expect(liveTool?.kind).toBe("read");
    const readOnly = internalToolsFor(true, false).map((t) => t.name);
    expect(readOnly).toContain("ai1_live_product");
    const writeOnly = internalToolsFor(false, true).map((t) => t.name);
    expect(writeOnly).not.toContain("ai1_live_product");
  });
  it("实时读取工具不包含程序/配置/亚马逊写入语义", () => {
    const liveTool = INTERNAL_TOOLS.find((t) => t.name === "ai1_live_product");
    const text = `${liveTool?.name} ${liveTool?.description}`;
    expect(text).not.toMatch(/deploy|github|cloudflare|数据库结构|亚马逊改价|广告修改/);
  });
});

describe("IANA business dates", () => {
  const daily = { frequency: "daily", schedule_time: "01:30", timezone: "America/New_York" };
  it("executes only the first occurrence in the repeated hour", () => {
    expect(computeNextRun(daily, new Date("2026-11-01T05:00Z"))).toBe("2026-11-01T05:30:00.000Z");
    expect(computeNextRun(daily, new Date("2026-11-01T05:30Z"))).toBe("2026-11-02T06:30:00.000Z");
  });
  it("shifts spring gaps and observes London summer time", () => {
    expect(computeNextRun({...daily, schedule_time:"02:30"}, new Date("2026-03-08T05:00Z"))).toBe("2026-03-08T07:30:00.000Z");
    expect(computeNextRun({...daily, timezone:"Europe/London"}, new Date("2026-07-01T00:00Z"))).toBe("2026-07-01T00:30:00.000Z");
  });
  it("rejects nonexistent dates, times and zones", () => {
    expect(computeNextRun({...daily, frequency:"once", run_date:"2027-02-29"}, FROM)).toBeNull();
    expect(computeNextRun({...daily, schedule_time:"24:01"}, FROM)).toBeNull();
    expect(computeNextRun({...daily, timezone:"invalid"}, FROM)).toBeNull();
  });
});
