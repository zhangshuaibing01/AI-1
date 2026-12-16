/**
 * P08-005-A04：内置模型费用与预算（纯函数，可单测）
 *
 * - 供应商确认的实际费用（actual）只会在接入官方账单后产生；当前仅支持按已知价格计算的估算费用（estimated）与未知（unknown）。
 * - 未配置价格或预算时拒绝发起模型请求，避免无限制调用。
 * - 请求前先按「估算输入 Token + max_output_tokens」做预算预检，并检查每日次数与并发占用。
 */

export type BudgetConfig = {
  price_input_per_mtok: number | null;
  price_output_per_mtok: number | null;
  daily_budget: number | null;
  monthly_budget: number | null;
  max_requests_per_day: number | null;
  max_concurrency: number;
  currency: string;
};

export type BudgetSpend = {
  dailyCost: number;
  monthlyCost: number;
  todayRequests: number;
  inFlight: number;
};

export type BudgetDecision =
  | { allowed: true; estimated_cost: number; currency: string }
  | { allowed: false; code: "MODEL_BUDGET_NOT_CONFIGURED" | "MODEL_BUDGET_EXCEEDED" | "MODEL_DAILY_REQUEST_LIMIT" | "MODEL_CONCURRENCY_LIMIT"; message: string };

export function estimatePromptTokens(messages: Array<{ role: string; content: string }>): number {
  let total = 0;
  for (const m of messages) {
    // 粗略估算：4 字符 ≈ 1 token，另加每条消息结构与角色开销
    total += Math.ceil(m.content.length / 4) + 4;
  }
  return Math.max(1, total);
}

export function checkBudgetPolicy(
  config: BudgetConfig,
  spend: BudgetSpend,
  estimate: { promptTokens: number; maxOutputTokens: number }
): BudgetDecision {
  const { price_input_per_mtok: inPrice, price_output_per_mtok: outPrice, daily_budget, monthly_budget } = config;
  if (
    inPrice === null || inPrice === undefined ||
    outPrice === null || outPrice === undefined ||
    daily_budget === null || daily_budget === undefined ||
    monthly_budget === null || monthly_budget === undefined
  ) {
    return {
      allowed: false,
      code: "MODEL_BUDGET_NOT_CONFIGURED",
      message: "模型单价或每日/每月预算未配置，禁止发起模型请求（避免无限制费用）"
    };
  }
  if (config.max_requests_per_day !== null && config.max_requests_per_day !== undefined && spend.todayRequests >= config.max_requests_per_day) {
    return { allowed: false, code: "MODEL_DAILY_REQUEST_LIMIT", message: `已达到每日调用次数上限（${config.max_requests_per_day}）` };
  }
  if (spend.inFlight >= Math.max(1, config.max_concurrency)) {
    return { allowed: false, code: "MODEL_CONCURRENCY_LIMIT", message: `已达到并发上限（${config.max_concurrency}），请稍后重试` };
  }
  const estimatedCost =
    (Math.max(0, estimate.promptTokens) / 1_000_000) * inPrice +
    (Math.max(0, estimate.maxOutputTokens) / 1_000_000) * outPrice;
  if (spend.dailyCost + estimatedCost > daily_budget) {
    return { allowed: false, code: "MODEL_BUDGET_EXCEEDED", message: "预计本次调用将超出每日预算，已停止调用" };
  }
  if (spend.monthlyCost + estimatedCost > monthly_budget) {
    return { allowed: false, code: "MODEL_BUDGET_EXCEEDED", message: "预计本次调用将超出每月预算，已停止调用" };
  }
  return { allowed: true, estimated_cost: Number(estimatedCost.toFixed(8)), currency: config.currency || "USD" };
}

export type CostResult = { cost_status: "estimated" | "unknown" | "actual"; cost_amount: number | null; currency: string };

export function computeUsageCost(
  usage: { prompt_tokens: number | null; completion_tokens: number | null },
  config: Pick<BudgetConfig, "price_input_per_mtok" | "price_output_per_mtok" | "currency">
): CostResult {
  const currency = config.currency || "USD";
  if (
    usage.prompt_tokens === null || usage.completion_tokens === null ||
    config.price_input_per_mtok === null || config.price_output_per_mtok === null
  ) {
    return { cost_status: "unknown", cost_amount: null, currency };
  }
  const amount =
    (usage.prompt_tokens / 1_000_000) * config.price_input_per_mtok +
    (usage.completion_tokens / 1_000_000) * config.price_output_per_mtok;
  return { cost_status: "estimated", cost_amount: Number(amount.toFixed(8)), currency };
}

export type UsageRow = {
  status: string;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  total_tokens: number | null;
  cost_status: string;
  cost_amount: number | null;
  duration_ms: number | null;
};

export function summarizeUsage(rows: UsageRow[]): {
  requests: number;
  succeeded: number;
  failed: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  estimated_cost: number;
  unknown_cost_requests: number;
  avg_duration_ms: number | null;
} {
  let succeeded = 0;
  let failed = 0;
  let prompt = 0;
  let completion = 0;
  let total = 0;
  let cost = 0;
  let unknownCost = 0;
  let durationSum = 0;
  let durationCount = 0;
  for (const r of rows) {
    if (r.status === "success") succeeded += 1;
    else if (r.status === "error" || r.status === "rejected") failed += 1;
    prompt += r.prompt_tokens ?? 0;
    completion += r.completion_tokens ?? 0;
    total += r.total_tokens ?? 0;
    if (r.cost_amount === null || r.cost_amount === undefined) {
      if (r.status === "success") unknownCost += 1;
    } else {
      cost += r.cost_amount;
    }
    if (typeof r.duration_ms === "number" && r.duration_ms >= 0) {
      durationSum += r.duration_ms;
      durationCount += 1;
    }
  }
  return {
    requests: rows.length,
    succeeded,
    failed,
    prompt_tokens: prompt,
    completion_tokens: completion,
    total_tokens: total,
    estimated_cost: Number(cost.toFixed(8)),
    unknown_cost_requests: unknownCost,
    avg_duration_ms: durationCount > 0 ? Math.round(durationSum / durationCount) : null
  };
}
