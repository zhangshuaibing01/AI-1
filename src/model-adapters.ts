/**
 * P08-005-A02：内置模型官方 API 适配层（协议可扩展）
 *
 * - 仅允许注册表中的官方 HTTPS 地址，杜绝任意 URL + 密钥外发（SSRF / 密钥外泄）。
 * - 密钥只放在请求头，绝不进入 URL 查询参数、日志或错误信息。
 * - 不做任何供应商假定：用户需提供 provider / protocol / base_url / model。
 */

export type ModelProtocol = "openai-chat" | "anthropic-messages" | "gemini-generate";

export type ModelProviderInfo = {
  id: string;
  label: string;
  protocols: ModelProtocol[];
  hosts: string[];
  /** 允许的路径前缀，必须以该前缀开头 */
  pathPrefix: string;
  docs: string;
};

export const MODEL_PROVIDERS: Record<string, ModelProviderInfo> = {
  openai: {
    id: "openai",
    label: "OpenAI",
    protocols: ["openai-chat"],
    hosts: ["api.openai.com"],
    pathPrefix: "/v1",
    docs: "https://platform.openai.com/docs/api-reference"
  },
  anthropic: {
    id: "anthropic",
    label: "Anthropic Claude",
    protocols: ["anthropic-messages"],
    hosts: ["api.anthropic.com"],
    pathPrefix: "/v1",
    docs: "https://docs.anthropic.com/en/api/messages"
  },
  "google-gemini": {
    id: "google-gemini",
    label: "Google Gemini",
    protocols: ["gemini-generate"],
    hosts: ["generativelanguage.googleapis.com"],
    pathPrefix: "/v1beta",
    docs: "https://ai.google.dev/api/generate-content"
  },
  deepseek: {
    id: "deepseek",
    label: "DeepSeek",
    protocols: ["openai-chat"],
    hosts: ["api.deepseek.com"],
    pathPrefix: "/",
    docs: "https://api-docs.deepseek.com/"
  },
  "volcengine-ark": {
    id: "volcengine-ark",
    label: "火山方舟（豆包模型官方 API）",
    protocols: ["openai-chat"],
    hosts: ["ark.cn-beijing.volces.com"],
    pathPrefix: "/api/v3",
    docs: "https://www.volcengine.com/docs/82379"
  }
};

/** 新增供应商必须经代码审查加入注册表，禁止接受任意用户输入主机名 */
export function listModelProviders(): ModelProviderInfo[] {
  return Object.values(MODEL_PROVIDERS);
}

export type ModelErrorCode =
  | "MODEL_REQUEST_INVALID"
  | "MODEL_PROVIDER_UNSUPPORTED"
  | "MODEL_URL_REJECTED"
  | "MODEL_CONFIG_INVALID"
  | "MODEL_CREDENTIAL_MISSING"
  | "MODEL_KEY_DECRYPT_FAILED"
  | "MODEL_NOT_CONFIGURED"
  | "MODEL_DISABLED"
  | "MODEL_TIMEOUT"
  | "MODEL_ABORTED"
  | "MODEL_AUTH_FAILED"
  | "MODEL_NOT_FOUND"
  | "MODEL_RATE_LIMITED"
  | "MODEL_UNAVAILABLE"
  | "INVALID_MODEL_RESPONSE"
  | "MODEL_BUDGET_NOT_CONFIGURED"
  | "MODEL_BUDGET_EXCEEDED"
  | "MODEL_DAILY_REQUEST_LIMIT"
  | "MODEL_CONCURRENCY_LIMIT"
  | "MODEL_KEY_REPLACEMENT_FAILED";

export class ModelGatewayError extends Error {
  code: ModelErrorCode;
  status: number;
  retryable: boolean;
  constructor(code: ModelErrorCode, message: string, opts?: { status?: number; retryable?: boolean }) {
    super(message);
    this.name = "ModelGatewayError";
    this.code = code;
    this.status = opts?.status ?? 400;
    this.retryable = opts?.retryable ?? false;
  }
}

export function validateModelBaseUrl(provider: string, baseUrl: string): string {
  const info = MODEL_PROVIDERS[provider];
  if (!info) throw new ModelGatewayError("MODEL_PROVIDER_UNSUPPORTED", "未注册的模型供应商，需先纳入官方适配注册表");
  let parsed: URL;
  const raw = String(baseUrl || "").trim();
  if (/\.\./.test(raw) || /\s/.test(raw)) {
    throw new ModelGatewayError("MODEL_URL_REJECTED", "模型 API 地址格式不合法");
  }
  try {
    parsed = new URL(raw);
  } catch {
    throw new ModelGatewayError("MODEL_URL_REJECTED", "API 地址格式无效");
  }
  if (parsed.protocol !== "https:") {
    throw new ModelGatewayError("MODEL_URL_REJECTED", "模型 API 地址必须使用 HTTPS");
  }
  if (parsed.username || parsed.password) {
    throw new ModelGatewayError("MODEL_URL_REJECTED", "模型 API 地址不得包含用户凭据");
  }
  if (parsed.port && parsed.port !== "443") {
    throw new ModelGatewayError("MODEL_URL_REJECTED", "模型 API 地址只允许默认 HTTPS 端口");
  }
  if (parsed.search || parsed.hash) {
    throw new ModelGatewayError("MODEL_URL_REJECTED", "模型 API 地址不得包含查询参数或片段");
  }
  const host = parsed.hostname.toLowerCase();
  if (!info.hosts.includes(host)) {
    throw new ModelGatewayError("MODEL_URL_REJECTED", `主机 ${host} 不在 ${info.label} 官方白名单内`);
  }
  const path = parsed.pathname.replace(/\/+$/, "");
  if (path.includes("..") || path.includes("//") || path.includes("%2e")) {
    throw new ModelGatewayError("MODEL_URL_REJECTED", "模型 API 路径不合法");
  }
  const prefix = info.pathPrefix.replace(/\/+$/, "");
  if (prefix && prefix !== "/" && path !== prefix && !path.startsWith(prefix + "/")) {
    throw new ModelGatewayError("MODEL_URL_REJECTED", `模型 API 路径必须位于 ${info.pathPrefix} 下`);
  }
  return `https://${host}${path}`;
}

export type ModelConfigInput = {
  name?: unknown;
  provider?: unknown;
  protocol?: unknown;
  base_url?: unknown;
  model?: unknown;
  api_key?: unknown;
  timeout_ms?: unknown;
  max_output_tokens?: unknown;
  daily_budget?: unknown;
  monthly_budget?: unknown;
  max_requests_per_day?: unknown;
  max_concurrency?: unknown;
  currency?: unknown;
  price_input_per_mtok?: unknown;
  price_output_per_mtok?: unknown;
  price_source?: unknown;
};

export type NormalizedModelConfigInput = {
  name: string;
  provider: string;
  protocol: ModelProtocol;
  base_url: string;
  model: string;
  api_key: string | null;
  timeout_ms: number;
  max_output_tokens: number;
  daily_budget: number | null;
  monthly_budget: number | null;
  max_requests_per_day: number | null;
  max_concurrency: number;
  currency: string;
  price_input_per_mtok: number | null;
  price_output_per_mtok: number | null;
  price_source: "official" | "user_config" | null;
};

function optNumber(value: unknown, field: string, min: number, max: number): number | null {
  if (value === undefined || value === null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) {
    throw new ModelGatewayError("MODEL_CONFIG_INVALID", `${field} 必须在 ${min} 到 ${max} 之间`);
  }
  return n;
}

export function validateModelConfigInput(input: ModelConfigInput, opts?: { requireKey?: boolean }): NormalizedModelConfigInput {
  const name = String(input.name ?? "").trim();
  if (!name || name.length > 60) throw new ModelGatewayError("MODEL_CONFIG_INVALID", "配置名称长度需在 1-60 之间");
  const provider = String(input.provider ?? "").trim();
  const info = MODEL_PROVIDERS[provider];
  if (!info) throw new ModelGatewayError("MODEL_PROVIDER_UNSUPPORTED", "未注册的模型供应商");
  const protocol = String(input.protocol ?? "").trim() as ModelProtocol;
  if (!info.protocols.includes(protocol)) {
    throw new ModelGatewayError("MODEL_CONFIG_INVALID", `供应商 ${info.label} 不支持协议 ${protocol || "(空)"}`);
  }
  const base_url = validateModelBaseUrl(provider, String(input.base_url ?? ""));
  const model = String(input.model ?? "").trim();
  if (!model || model.length > 120 || /[\s\u0000-\u001f]/.test(model)) {
    throw new ModelGatewayError("MODEL_CONFIG_INVALID", "模型名称/ID 不合法");
  }
  let api_key: string | null = null;
  if (input.api_key !== undefined && input.api_key !== null && input.api_key !== "") {
    const raw = String(input.api_key).trim();
    if (raw.length < 8 || raw.length > 512 || !/^[\x21-\x7e]+$/.test(raw)) {
      throw new ModelGatewayError("MODEL_CONFIG_INVALID", "API Key 格式不合法（8-512 位可见 ASCII 字符，无空格）");
    }
    api_key = raw;
  }
  if (opts?.requireKey && !api_key) {
    throw new ModelGatewayError("MODEL_CREDENTIAL_MISSING", "首次创建必须提供 API Key");
  }

  const timeout_ms = optNumber(input.timeout_ms, "timeout_ms", 1000, 60000) ?? 20000;
  const max_output_tokens = optNumber(input.max_output_tokens, "max_output_tokens", 16, 8192) ?? 1024;
  const daily_budget = optNumber(input.daily_budget, "daily_budget", 0, 1_000_000);
  const monthly_budget = optNumber(input.monthly_budget, "monthly_budget", 0, 10_000_000);
  const max_requests_per_day = optNumber(input.max_requests_per_day, "max_requests_per_day", 1, 100000);
  const max_concurrency = optNumber(input.max_concurrency, "max_concurrency", 1, 10) ?? 2;
  const currency = String(input.currency ?? "USD").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new ModelGatewayError("MODEL_CONFIG_INVALID", "币种需为 3 位 ISO 代码");
  const price_input_per_mtok = optNumber(input.price_input_per_mtok, "price_input_per_mtok", 0, 100000);
  const price_output_per_mtok = optNumber(input.price_output_per_mtok, "price_output_per_mtok", 0, 100000);
  const sourceRaw = input.price_source === undefined || input.price_source === null ? null : String(input.price_source);
  if (sourceRaw !== null && !["official", "user_config"].includes(sourceRaw)) {
    throw new ModelGatewayError("MODEL_CONFIG_INVALID", "price_source 仅支持 official 或 user_config");
  }

  return {
    name,
    provider,
    protocol,
    base_url,
    model,
    api_key,
    timeout_ms,
    max_output_tokens,
    daily_budget,
    monthly_budget,
    max_requests_per_day,
    max_concurrency,
    currency,
    price_input_per_mtok,
    price_output_per_mtok,
    price_source: sourceRaw as "official" | "user_config" | null
  };
}

export type ModelMessage = { role: "system" | "user" | "assistant"; content: string };

export function validateMessages(messages: unknown): ModelMessage[] {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new ModelGatewayError("MODEL_REQUEST_INVALID", "messages 必须是非空数组");
  }
  if (messages.length > 50) throw new ModelGatewayError("MODEL_REQUEST_INVALID", "单次请求消息数量过多");
  const out: ModelMessage[] = [];
  let totalChars = 0;
  for (const raw of messages) {
    const m = raw as { role?: unknown; content?: unknown };
    const role = String(m?.role ?? "");
    const content = typeof m?.content === "string" ? m.content : "";
    if (!["system", "user", "assistant"].includes(role)) {
      throw new ModelGatewayError("MODEL_REQUEST_INVALID", "消息角色仅支持 system/user/assistant");
    }
    if (!content.trim() || content.length > 24000) {
      throw new ModelGatewayError("MODEL_REQUEST_INVALID", "单条消息内容不能为空或超过 24000 字符");
    }
    totalChars += content.length;
    out.push({ role: role as ModelMessage["role"], content });
  }
  if (totalChars > 60000) throw new ModelGatewayError("MODEL_REQUEST_INVALID", "单次请求总内容超过 60000 字符");
  return out;
}

export type ChatRequestConfig = {
  protocol: ModelProtocol;
  base_url: string;
  model: string;
  max_output_tokens: number;
};

export type BuiltHttpRequest = {
  url: string;
  method: "POST";
  headers: Record<string, string>;
  body: string;
};

export function buildChatRequest(
  config: ChatRequestConfig,
  apiKey: string,
  messages: ModelMessage[],
  opts?: { max_output_tokens?: number; temperature?: number }
): BuiltHttpRequest {
  if (!apiKey) throw new ModelGatewayError("MODEL_CREDENTIAL_MISSING", "模型 API Key 未配置");
  const base = config.base_url.replace(/\/+$/, "");
  const maxTokens = Math.max(16, Math.min(opts?.max_output_tokens ?? config.max_output_tokens, 8192));
  const headers: Record<string, string> = { "content-type": "application/json" };

  if (config.protocol === "openai-chat") {
    headers.authorization = `Bearer ${apiKey}`;
    const body: Record<string, unknown> = {
      model: config.model,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      max_tokens: maxTokens
    };
    if (typeof opts?.temperature === "number") body.temperature = opts.temperature;
    return { url: `${base}/chat/completions`, method: "POST", headers, body: JSON.stringify(body) };
  }

  if (config.protocol === "anthropic-messages") {
    headers["x-api-key"] = apiKey;
    headers["anthropic-version"] = "2023-06-01";
    const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const dialog = messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role, content: m.content }));
    if (dialog.length === 0) throw new ModelGatewayError("MODEL_REQUEST_INVALID", "至少需要一条 user 消息");
    const body: Record<string, unknown> = { model: config.model, max_tokens: maxTokens, messages: dialog };
    if (system) body.system = system;
    if (typeof opts?.temperature === "number") body.temperature = opts.temperature;
    return { url: `${base}/messages`, method: "POST", headers, body: JSON.stringify(body) };
  }

  if (config.protocol === "gemini-generate") {
    headers["x-goog-api-key"] = apiKey;
    const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const contents = messages
      .filter((m) => m.role !== "system")
      .map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));
    if (contents.length === 0) throw new ModelGatewayError("MODEL_REQUEST_INVALID", "至少需要一条 user 消息");
    const body: Record<string, unknown> = {
      contents,
      generationConfig: { maxOutputTokens: maxTokens }
    };
    if (system) body.systemInstruction = { parts: [{ text: system }] };
    if (typeof opts?.temperature === "number") body.generationConfig = { maxOutputTokens: maxTokens, temperature: opts.temperature };
    return {
      url: `${base}/models/${encodeURIComponent(config.model)}:generateContent`,
      method: "POST",
      headers,
      body: JSON.stringify(body)
    };
  }

  throw new ModelGatewayError("MODEL_CONFIG_INVALID", "不支持的模型协议");
}

export type ParsedChatResponse = {
  content: string;
  model: string;
  provider_request_id: string | null;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  total_tokens: number | null;
};

function tokenNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
}

export function parseChatResponse(protocol: ModelProtocol, payload: unknown): ParsedChatResponse {
  if (!payload || typeof payload !== "object") {
    throw new ModelGatewayError("INVALID_MODEL_RESPONSE", "模型返回不是合法 JSON 对象", { status: 502, retryable: true });
  }
  const data = payload as Record<string, any>;
  try {
    if (protocol === "openai-chat") {
      const choice = Array.isArray(data.choices) ? data.choices[0] : null;
      const msg = choice?.message;
      let content = "";
      if (typeof msg?.content === "string") content = msg.content;
      else if (Array.isArray(msg?.content)) content = msg.content.map((p: any) => (typeof p?.text === "string" ? p.text : "")).join("");
      if (!content.trim()) throw new ModelGatewayError("INVALID_MODEL_RESPONSE", "模型响应缺少文本内容", { status: 502, retryable: true });
      const prompt = tokenNumber(data.usage?.prompt_tokens);
      const completion = tokenNumber(data.usage?.completion_tokens);
      return {
        content,
        model: typeof data.model === "string" && data.model ? data.model : "",
        provider_request_id: typeof data.id === "string" ? data.id : null,
        prompt_tokens: prompt,
        completion_tokens: completion,
        total_tokens: tokenNumber(data.usage?.total_tokens) ?? (prompt !== null && completion !== null ? prompt + completion : null)
      };
    }
    if (protocol === "anthropic-messages") {
      const blocks = Array.isArray(data.content) ? data.content : [];
      const content = blocks.filter((b: any) => b?.type === "text" && typeof b.text === "string").map((b: any) => b.text).join("");
      if (!content.trim()) throw new ModelGatewayError("INVALID_MODEL_RESPONSE", "模型响应缺少文本内容", { status: 502, retryable: true });
      const prompt = tokenNumber(data.usage?.input_tokens);
      const completion = tokenNumber(data.usage?.output_tokens);
      return {
        content,
        model: typeof data.model === "string" ? data.model : "",
        provider_request_id: typeof data.id === "string" ? data.id : null,
        prompt_tokens: prompt,
        completion_tokens: completion,
        total_tokens: prompt !== null && completion !== null ? prompt + completion : null
      };
    }
    if (protocol === "gemini-generate") {
      const cand = Array.isArray(data.candidates) ? data.candidates[0] : null;
      const parts = Array.isArray(cand?.content?.parts) ? cand.content.parts : [];
      const content = parts.map((p: any) => (typeof p?.text === "string" ? p.text : "")).join("");
      if (!content.trim()) throw new ModelGatewayError("INVALID_MODEL_RESPONSE", "模型响应缺少文本内容", { status: 502, retryable: true });
      const prompt = tokenNumber(data.usageMetadata?.promptTokenCount);
      const completion = tokenNumber(data.usageMetadata?.candidatesTokenCount);
      return {
        content,
        model: typeof data.modelVersion === "string" ? data.modelVersion : "",
        provider_request_id: typeof data.responseId === "string" ? data.responseId : null,
        prompt_tokens: prompt,
        completion_tokens: completion,
        total_tokens: tokenNumber(data.usageMetadata?.totalTokenCount) ?? (prompt !== null && completion !== null ? prompt + completion : null)
      };
    }
  } catch (err) {
    if (err instanceof ModelGatewayError) throw err;
    throw new ModelGatewayError("INVALID_MODEL_RESPONSE", "模型响应结构无法解析", { status: 502, retryable: true });
  }
  throw new ModelGatewayError("MODEL_CONFIG_INVALID", "不支持的模型协议");
}

export function mapUpstreamStatus(status: number): ModelGatewayError {
  if (status === 401 || status === 403) return new ModelGatewayError("MODEL_AUTH_FAILED", "模型供应商鉴权失败（API Key 无效或无权限）", { status: 400, retryable: false });
  if (status === 404) return new ModelGatewayError("MODEL_NOT_FOUND", "模型名称或接口路径不存在", { status: 400, retryable: false });
  if (status === 429) return new ModelGatewayError("MODEL_RATE_LIMITED", "模型供应商限流，请稍后重试", { status: 429, retryable: true });
  if (status === 400 || status === 422) return new ModelGatewayError("MODEL_REQUEST_INVALID", "模型供应商拒绝了请求参数", { status: 400, retryable: false });
  if (status === 408 || status === 504) return new ModelGatewayError("MODEL_TIMEOUT", "模型供应商响应超时", { status: 504, retryable: true });
  return new ModelGatewayError("MODEL_UNAVAILABLE", `模型供应商服务不可用（HTTP ${status}）`, { status: 502, retryable: true });
}
