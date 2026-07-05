// Central registry of supported LLM providers. Add a new provider here (and its
// API key in .env) to make it selectable from the frontend dropdown — no other
// code changes needed elsewhere.
//
// IMPORTANT: this is a function, not a static object. It reads process.env fresh
// on every call rather than capturing values at module-import time. A frozen
// top-level object would read env vars before dotenv.config() is guaranteed to
// have run (ES module imports are evaluated before the rest of server.js body),
// silently falling back to hardcoded defaults if that ordering ever changes.
export const getProviders = () => ({
  groq: {
    label: "Groq",
    baseURL: process.env.GROQ_BASE_URL || "https://api.groq.com/openai/v1",
    apiKeyEnvVar: "GROQ_API_KEY",
    defaultModel: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
    isReasoningModel: (model) => model.startsWith("openai/gpt-oss") || model.startsWith("qwen/"),
    // Conservative free-tier TPM (tokens/minute) budget — used to decide when a
    // transcript is too large for one request and needs chunking. Groq's actual
    // limit varies by model (8K-12K seen in practice); override via env if needed.
    tpmLimit: Number(process.env.GROQ_TPM_LIMIT) || 8000,
  },
  nim: {
    label: "NVIDIA NIM",
    baseURL: process.env.NIM_BASE_URL || "https://integrate.api.nvidia.com/v1",
    apiKeyEnvVar: "NIM_API_KEY",
    defaultModel: process.env.NIM_MODEL || "deepseek-ai/deepseek-v4-flash",
    isReasoningModel: () => false,
    tpmLimit: Number(process.env.NIM_TPM_LIMIT) || 40000,
  },
  cerebras: {
    label: "Cerebras",
    baseURL: process.env.CEREBRAS_BASE_URL || "https://api.cerebras.ai/v1",
    apiKeyEnvVar: "CEREBRAS_API_KEY",
    defaultModel: process.env.CEREBRAS_MODEL || "llama-3.3-70b",
    isReasoningModel: () => false,
    tpmLimit: Number(process.env.CEREBRAS_TPM_LIMIT) || 60000,
  },
  openrouter: {
    label: "OpenRouter",
    baseURL: process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1",
    apiKeyEnvVar: "OPENROUTER_API_KEY",
    // IMPORTANT: must end in ":free" — without this suffix OpenRouter routes
    // the request as a PAID call (billed against credits, or rejected outright
    // with no credits) instead of using the free-tier model + free rate limits.
    defaultModel: process.env.OPENROUTER_MODEL || "deepseek/deepseek-chat-v3-0324:free",
    isReasoningModel: () => false,
    tpmLimit: Number(process.env.OPENROUTER_TPM_LIMIT) || 20000,
  },
});

export const getDefaultProvider = () => process.env.LLM_PROVIDER || "groq";

// Only lists providers whose API key is actually set in .env — so the frontend
// dropdown never offers an option that would just fail with a missing-key error.
export const listConfiguredProviders = () =>
  Object.entries(getProviders())
    .filter(([, cfg]) => !!process.env[cfg.apiKeyEnvVar])
    .map(([key, cfg]) => ({ key, label: cfg.label, model: cfg.defaultModel }));