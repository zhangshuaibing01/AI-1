/* P08-UI-001 统一数据状态（44/48 号规范）。纯函数，无 DOM 依赖，可在 Worker 静态测试与前端复用。 */
export const DATA_STATUS = Object.freeze({
  ok: { code: "ok", label: "正常" },
  insufficient: { code: "insufficient", label: "数据不足" },
  not_connected: { code: "not_connected", label: "未接入" },
  pending_verify: { code: "pending_verify", label: "待验证" },
  partial: { code: "partial", label: "部分支持" },
  not_applicable: { code: "not_applicable", label: "不适用" },
  incomplete: { code: "incomplete", label: "数据不完整" },
  stale: { code: "stale", label: "数据过期" },
  identity_conflict: { code: "identity_conflict", label: "身份冲突" },
  unauthorized: { code: "unauthorized", label: "未授权" },
  upstream_error: { code: "upstream_error", label: "接口异常" }
});

/** 把任意状态归一化为规范状态；未知状态按接口异常处理（不伪装正常）。 */
export function normalizeStatus(status) {
  return DATA_STATUS[status] || DATA_STATUS.upstream_error;
}

/** 展示一个指标：只有正常状态且为有限数值时展示数值；缺失/零/非数值严格区分。 */
export function formatMetric(value, status = "ok", options = {}) {
  const st = normalizeStatus(status);
  if (st.code !== "ok") {
    return { ...st, value: null, displayable: false, text: options.fallback || st.label };
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return { ...DATA_STATUS.insufficient, value: null, displayable: false, text: options.fallback || DATA_STATUS.insufficient.label };
  }
  const unit = options.unit || "";
  const text = (options.format ? options.format(value) : String(value)) + unit;
  return { ...DATA_STATUS.ok, value, displayable: true, text };
}

/** 只有全部项状态正常、且币种一致时才允许求和；混合币种或非正常项一律返回 null。 */
export function safeSum(items, options = {}) {
  if (!Array.isArray(items) || items.length === 0) return null;
  const currencies = new Set(items.map((x) => x.currency).filter(Boolean));
  if (currencies.size > 1) return null;
  if (items.some((x) => normalizeStatus(x.status).code !== "ok")) return null;
  if (items.some((x) => typeof x.value !== "number" || !Number.isFinite(x.value))) return null;
  const total = items.reduce((s, x) => s + x.value, 0);
  return options.round ? Math.round(total * 10 ** options.round) / 10 ** options.round : total;
}

/** 供页面构造状态展示对象。 */
export function statusBadge(status, detail = "") {
  const st = normalizeStatus(status);
  return { code: st.code, label: st.label, detail: detail || "" };
}
