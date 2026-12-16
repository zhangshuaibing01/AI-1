import { it, expect } from "vitest";
import { DATA_STATUS, normalizeStatus, formatMetric, safeSum, statusBadge } from "../../public/data-status.js";

it("defines the 11 unified data statuses in Chinese labels", () => {
  expect(Object.keys(DATA_STATUS)).toEqual(["ok","insufficient","not_connected","pending_verify","partial","not_applicable","incomplete","stale","identity_conflict","unauthorized","upstream_error"]);
  expect(DATA_STATUS.not_connected.label).toBe("未接入");
  expect(normalizeStatus("unknown-code")).toMatchObject({ code: "upstream_error", label: "接口异常" });
});

it("never displays a fictional number for non-ok or missing values, but keeps a real zero", () => {
  expect(formatMetric(0, "ok")).toMatchObject({ displayable: true, value: 0, text: "0" });
  for (const status of ["not_connected","insufficient","unauthorized","stale","upstream_error"]) {
    const out = formatMetric(123, status);
    expect(out.displayable).toBe(false);
    expect(out.value).toBeNull();
    expect(out.text).toBe(DATA_STATUS[status].label);
  }
  expect(formatMetric(null, "ok")).toMatchObject({ displayable: false, code: "insufficient" });
  expect(formatMetric(Number.NaN, "ok").displayable).toBe(false);
});

it("rejects mixed currencies and incomplete status when summing", () => {
  expect(safeSum([])).toBeNull();
  expect(safeSum([{ value: 1, currency: "USD", status: "ok" }, { value: 2, currency: "CNY", status: "ok" }])).toBeNull();
  expect(safeSum([{ value: 1, currency: "USD", status: "ok" }, { value: 2, currency: "USD", status: "not_connected" }])).toBeNull();
  expect(safeSum([{ value: 1.1, currency: "USD", status: "ok" }, { value: 2.2, currency: "USD", status: "ok" }], { round: 2 })).toBe(3.3);
  expect(statusBadge("stale", "超过24小时")).toEqual({ code: "stale", label: "数据过期", detail: "超过24小时" });
});
