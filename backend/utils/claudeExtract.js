import OpenAI from "openai";
import { getProviders, getDefaultProvider } from "../config/llmProviders.js";

// One client per provider, created lazily on first use and cached — this way we
// never depend on import order in server.js (a top-level client construction
// would read process.env before dotenv.config() has necessarily run).
const clients = {};

const getClient = (providerKey) => {
  const cfg = getProviders()[providerKey];
  if (!cfg) throw new Error(`Unknown LLM provider: "${providerKey}"`);

  if (!clients[providerKey]) {
    const apiKey = process.env[cfg.apiKeyEnvVar];
    if (!apiKey) {
      throw new Error(`${cfg.label} is not configured — set ${cfg.apiKeyEnvVar} in your backend .env file.`);
    }
    clients[providerKey] = new OpenAI({
      apiKey,
      baseURL: cfg.baseURL,
      timeout: 30000, // fail fast and clearly instead of hanging indefinitely
      maxRetries: 2, // auto-retry transient network/5xx errors before surfacing to the user
    });
  }
  return clients[providerKey];
};

const FINAL_DOC_STRUCTURE = `# Project Context: <inferred project name>

## Overview
2-4 sentences: what the project is, its purpose, current phase.

## Tech Stack
Bullet list of languages, frameworks, libraries, and versions mentioned.

## Key Decisions & Reasoning
Bullet list of decisions that were ACTUALLY MADE/IMPLEMENTED (not just discussed as options). Each item: the decision + the "why" behind it (not just "used X" but "used X because Y"). If something was proposed, compared, or considered but never confirmed/implemented, it does NOT belong here — put it in "Important Details Not To Forget" instead, clearly marked as "considered but not adopted" or "still under discussion."

## Files / Components Touched
Bullet list of file names, components, or modules discussed or modified, with a one-line note on what changed in each.

## Current Status
What's done vs in-progress vs not started, as of the end of this transcript.

## Open Issues / Blockers
Anything unresolved, bugs still open, or questions left hanging, AS OF THE END of the transcript. If a component went through multiple problems in sequence (e.g. issue A was hit and worked around, then issue B appeared later), report only the CURRENT/latest blocker for that component, not an earlier one that was already superseded — mention the earlier one only in passing if it adds useful history, not as if it's still the active blocker. Say "None noted" if truly none.

## Next Steps
Concrete next actions, in the order they should likely be tackled.

## Important Details Not To Forget
Catch-all for specific values, gotchas, credentials-format (never actual secrets), edge cases, or constraints explicitly mentioned that don't fit above sections. Also include options that were discussed/compared but not adopted, clearly labeled as such.`;

const SHARED_RULES = `Rules:
- Never invent information not present in the transcript.
- Never include actual secret values (API keys, passwords) even if present in the transcript — write "[REDACTED]" instead.
- Be dense and concrete, not generic. Prefer specifics over summaries.
- Do NOT over-compress or generalize. If multiple distinct decisions are mentioned, output multiple distinct bullet points — do not merge them into 1-2 vague ones. Err on the side of including more specific detail rather than less.
- CRITICAL — distinguish "decided/implemented" from "discussed/considered/suggested": if the assistant suggested an option, listed alternatives, or the user asked "which is better X or Y" without a clear follow-through confirming it was actually adopted and used, that is NOT a decision — do not report it as one. Only report something as a decision if the transcript shows it was actually chosen and acted upon (e.g. code was written for it, a config was changed, the user explicitly confirmed "haan wahi karo" / "yes do that" / similar). When genuinely unsure whether something was adopted, describe it as still-under-consideration rather than stating it as fact.
- If an option (a model, library, tool, or approach) was actually tried and the transcript reports it failed, didn't work, or performed poorly, do NOT list it as a neutral/valid supported option anywhere in the document (including in Tech Stack) — explicitly note it as "tried, did not work" / "tried, [specific problem]" wherever it's mentioned, so a new chat doesn't waste time retrying something already ruled out.
- Be precise about status/lifecycle claims (e.g. "deprecated", "removed", "replaced") — only use these words if the transcript explicitly supports them; don't infer a stronger claim than what was actually said (e.g. "we stopped using X because of an issue" is not the same as "X was deprecated").
- When the same setting/value is mentioned more than once with different values over the course of the conversation (e.g. a port number, config value, or model name that changed), always report the LATEST value as of the end of the transcript, not an earlier one — a value stated early on may have been superseded later even if it isn't repeated again. This applies even if the earlier value was discussed at more length, in more detail, or with more enthusiasm than the later one — length/prominence of discussion does NOT indicate which one is current. Concrete example of this exact failure pattern: a tool/model/config is chosen and used early in the conversation; later, the conversation describes hitting a limit, error, or quality problem with it and switching to a different one — even if that switch is mentioned only once, briefly, near the end, the NEW one is current and the old one must NOT be reported as the active choice.
- Before finalizing any specific named value (model name, port, config, library version, etc.), mentally re-scan the transcript from that point forward — if the same setting is mentioned again anywhere later, use that later mention instead, regardless of which one you noticed first.`;

// Used when the whole transcript fits in one request.
const SINGLE_PASS_SYSTEM_PROMPT = `You are a technical project-context extraction engine. You will be given a raw chat transcript between a developer and an AI assistant, covering work on a software project.

Speaker attribution:
- If the transcript contains "### USER" / "### ASSISTANT" section headers, those are ALREADY confirmed accurate — trust them completely, do not second-guess who said what.
- If there are NO such headers, the transcript is unlabeled and you must infer who is speaking using context: the developer typically gives short instructions, asks questions, reports errors, or reacts briefly; the AI assistant typically gives longer explanations, writes code blocks, or proposes multi-step plans. When genuinely ambiguous, attribute the decision/action to whoever is contextually more likely and do not fabricate certainty — describe the outcome ("X was decided") rather than force-labeling a specific speaker if it's truly unclear.

Your job: produce a dense, structured Markdown "context handoff" document that lets a NEW chat session pick up the project instantly with zero loss of important detail. Do not summarize vaguely — extract concrete specifics: exact file names, function/variable names, package versions, config values, decisions made AND the reasoning behind them, bugs fixed AND their root cause, and anything explicitly marked as unresolved.

Output ONLY the markdown document, no preamble, no meta-commentary. Use this exact structure:

${FINAL_DOC_STRUCTURE}

${SHARED_RULES}
- If the transcript covers multiple unrelated topics, focus on the dominant software project thread.`;

// Used per-chunk when the transcript had to be split. Output here is raw dense
// notes, NOT the final formatted doc — that formatting happens once, at the end
// of the (possibly multi-level) merge/reduce process.
const CHUNK_SYSTEM_PROMPT = `You are extracting raw technical notes from PART ${"{n}"} OF ${"{total}"} of a single longer chat transcript between a developer and an AI assistant (the transcript was split only because of length — treat it as one continuous conversation).

Speaker attribution: if "### USER" / "### ASSISTANT" headers are present, trust them completely. Otherwise infer from context (developer = short instructions/questions/error reports; AI = longer explanations/code/plans) without forcing false certainty.

Extract, as compact bullet points, anything in THIS chunk that would matter for a project-context summary: tech stack mentions, decisions made and their stated reasoning, file/component names touched and what changed, bugs and their root causes, status updates, unresolved questions, and any other specific concrete detail. Do not format into sections or write prose — just dense, factual bullets preserving exact names/values. If this chunk has nothing substantive, say so briefly.

${SHARED_RULES}`;

// Used to condense multiple note-sets into one smaller note-set when there are
// too many chunks for their notes to fit in one final call. Output is still
// compact notes (not the final doc) — this may run more than once if needed.
const REDUCE_SYSTEM_PROMPT = `You are given raw extracted notes from several parts of ONE longer chat transcript. Condense them into a single, more compact set of bullet-point notes, merging duplicate mentions of the same file/topic/decision into one entry. Preserve every distinct fact, file name, decision, and specific value — condensing means removing redundancy, NOT losing information. Do not write prose or format into sections — output compact bullets only.

${SHARED_RULES}`;

// Used once, after all notes fit in one call, to produce the final formatted doc.
const MERGE_SYSTEM_PROMPT = `You are given raw extracted notes from multiple sequential parts of ONE longer chat transcript (a developer + AI assistant working on a software project). The notes were extracted part-by-part; your job is to merge, de-duplicate, and resolve them into a single coherent Markdown "context handoff" document.

When notes from different parts conflict (e.g. a decision was changed later), prefer the later part's version and note that it changed if relevant. Merge repeated mentions of the same file/topic into one entry rather than listing it multiple times.

Output ONLY the markdown document, no preamble, no meta-commentary. Use this exact structure:

${FINAL_DOC_STRUCTURE}

${SHARED_RULES}`;

const estimateTokens = (text) => Math.ceil(text.length / 4); // rough heuristic, ~4 chars/token

// Splits text into chunks up to maxChars each, breaking on paragraph boundaries
// (blank lines) where possible so a chunk doesn't cut a message in half.
const chunkText = (text, maxChars) => {
  if (text.length <= maxChars) return [text];

  const paragraphs = text.split(/\n\n+/);
  const chunks = [];
  let current = "";

  for (const para of paragraphs) {
    const candidate = current ? `${current}\n\n${para}` : para;
    if (candidate.length > maxChars && current) {
      chunks.push(current);
      current = para;
    } else {
      current = candidate;
    }
    // a single paragraph longer than maxChars on its own — hard-split it
    while (current.length > maxChars) {
      chunks.push(current.slice(0, maxChars));
      current = current.slice(maxChars);
    }
  }
  if (current) chunks.push(current);
  return chunks;
};

// Computes how many input tokens are safe to send given a provider's TPM limit
// and how many output tokens THIS SPECIFIC call will request — the two numbers
// must stay consistent, or the budget math silently under-reserves and the
// request can still get rejected for exceeding the real per-minute limit.
const computeInputBudget = (cfg, outputTokens) => {
  const PROMPT_OVERHEAD = 600;
  const SAFETY_MARGIN = 500;
  const inputTokenBudget = Math.max(500, cfg.tpmLimit - outputTokens - PROMPT_OVERHEAD - SAFETY_MARGIN);
  return { inputTokenBudget, inputCharBudget: inputTokenBudget * 4 };
};

// Quality ceiling — independent of any provider's TPM budget. Even providers
// with generous rate limits (Cerebras 60K, OpenRouter 20K) single-passing a
// large transcript in one giant context has empirically produced worse output
// (stale/superseded values reported as current, failed experiments listed as
// neutral options) than the forced chunk -> per-section extract -> explicit
// "prefer later part" merge pipeline. So we cap the effective chunk size at
// this ceiling regardless of how much headroom a provider's TPM would allow,
// trading a few extra LLM calls for meaningfully more reliable extraction.
const QUALITY_CHUNK_CEILING_TOKENS = 4000;

export const extractContext = async (transcriptText, providerKey = getDefaultProvider()) => {
  const cfg = getProviders()[providerKey];
  if (!cfg) throw new Error(`Unknown LLM provider: "${providerKey}"`);

  const client = getClient(providerKey);
  const model = cfg.defaultModel;
  const isReasoning = cfg.isReasoningModel(model);
  const reasoningParam = isReasoning ? { reasoning_effort: "low" } : {};

  // Output token budgets per call type — kept small enough to leave real room
  // for input even on tight free-tier limits (e.g. Groq's 8000 TPM), but capped
  // at reasonable maximums for providers with generous limits.
  const DOC_OUTPUT_TOKENS = Math.min(6000, Math.max(1000, Math.floor(cfg.tpmLimit * 0.5)));
  const CHUNK_OUTPUT_TOKENS = Math.min(1500, Math.max(400, Math.floor(cfg.tpmLimit * 0.2)));

  const docBudget = computeInputBudget(cfg, DOC_OUTPUT_TOKENS);
  const chunkBudget = computeInputBudget(cfg, CHUNK_OUTPUT_TOKENS);

  const HARD_CAP_CHARS = 2000000; // absolute guard against pathological input sizes
  const safeText =
    transcriptText.length > HARD_CAP_CHARS
      ? transcriptText.slice(0, HARD_CAP_CHARS) + "\n\n[...transcript truncated due to extreme length...]"
      : transcriptText;

  // Effective thresholds: whichever is smaller, the provider's real TPM-based
  // budget or the fixed quality ceiling — so a generous-TPM provider still
  // gets chunked for quality, while a tight-TPM provider is never pushed
  // *above* what it can safely accept in one call.
  const effectiveDocTokenBudget = Math.min(docBudget.inputTokenBudget, QUALITY_CHUNK_CEILING_TOKENS);
  let effectiveChunkTokenBudget = Math.min(chunkBudget.inputTokenBudget, QUALITY_CHUNK_CEILING_TOKENS);

  // Safety net: the quality ceiling trades TPM headroom for extra calls, which
  // is fine for moderate transcripts but can blow past a provider's total
  // REQUEST-COUNT quota (seen with NVIDIA NIM's shared free worker pool
  // rejecting with 503 "ResourceExhausted" well before any token limit was
  // hit) on very large transcripts. If the quality ceiling would produce more
  // than MAX_CHUNKS chunks, widen the chunk size (up to the provider's real
  // TPM-based budget) just enough to stay under that count.
  const MAX_CHUNKS = 12;
  const estimatedChunkCount = Math.ceil(estimateTokens(safeText) / effectiveChunkTokenBudget);
  if (estimatedChunkCount > MAX_CHUNKS) {
    const widenedBudget = Math.ceil(estimateTokens(safeText) / MAX_CHUNKS);
    effectiveChunkTokenBudget = Math.min(widenedBudget, chunkBudget.inputTokenBudget);
  }
  const effectiveChunkCharBudget = effectiveChunkTokenBudget * 4;

  const callModel = (systemPrompt, userContent, maxTokens) =>
    client.chat.completions
      .create({
        model,
        max_tokens: maxTokens,
        ...reasoningParam,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userContent },
        ],
      })
      .then((res) => res.choices[0]?.message?.content || "")
      .catch((err) => {
        // OpenAI-SDK-style errors carry `.status`; surface rate-limit errors
        // (daily quota or requests-per-minute) with an actionable message
        // instead of a generic "Something went wrong" — this matters more now
        // that quality-ceiling chunking means one extraction can fire several
        // calls, making free-tier daily/per-minute caps easier to hit.
        if (err?.status === 429) {
          const retryAfter = err?.headers?.["retry-after"] || err?.response?.headers?.["retry-after"];
          const waitHint = retryAfter ? ` Try again in about ${retryAfter}s.` : " Try again in a minute, or switch providers from the dropdown.";
          const rateLimitErr = new Error(`${cfg.label} rate limit hit (too many requests today or this minute).${waitHint}`);
          rateLimitErr.httpStatus = 429;
          throw rateLimitErr;
        }
        // Some providers (seen with NVIDIA NIM's shared free worker pool) return
        // 503 "ResourceExhausted" for a request-count quota rather than a 429 —
        // different status code, same "too many calls" meaning to the user, and
        // more likely to be hit now that one extraction can fire several calls.
        if (err?.status === 503 || err?.error?.type === "Service Unavailable" || err?.code === "503") {
          const quotaErr = new Error(`${cfg.label} is temporarily out of capacity (free-tier request quota likely exhausted). Try again later, or switch providers from the dropdown.`);
          quotaErr.httpStatus = 503;
          throw quotaErr;
        }
        throw err;
      });

  // Fast path: whole transcript fits in one request for this provider's budget
  // AND stays within the quality ceiling — small chats (e.g. a quick "hello
  // ai" test) still go single-pass with zero extra overhead.
  if (estimateTokens(safeText) <= effectiveDocTokenBudget) {
    const text = await callModel(SINGLE_PASS_SYSTEM_PROMPT, `Here is the chat transcript:\n\n${safeText}`, DOC_OUTPUT_TOKENS);
    return { text, providerUsed: providerKey, modelUsed: model };
  }

  // Chunked path: split, extract notes per chunk.
  const chunks = chunkText(safeText, effectiveChunkCharBudget);
  const chunkNotes = [];
  for (let i = 0; i < chunks.length; i++) {
    const chunkPrompt = CHUNK_SYSTEM_PROMPT.replace("{n}", String(i + 1)).replace("{total}", String(chunks.length));
    const notes = await callModel(chunkPrompt, chunks[i], CHUNK_OUTPUT_TOKENS);
    chunkNotes.push(`--- Notes from part ${i + 1}/${chunks.length} ---\n${notes}`);
  }

  // Reduce: if the combined notes are themselves too big for one final call
  // (many chunks on a very tight-TPM provider), condense them in batches,
  // repeatedly, until they fit — a proper hierarchical map-reduce rather than
  // assuming one merge pass is always enough.
  let notes = chunkNotes;
  let combined = notes.join("\n\n");
  let safetyRounds = 0;
  while (estimateTokens(combined) > docBudget.inputTokenBudget && safetyRounds < 5) {
    const groups = chunkText(combined, chunkBudget.inputCharBudget);
    const reduced = [];
    for (const group of groups) {
      reduced.push(await callModel(REDUCE_SYSTEM_PROMPT, group, CHUNK_OUTPUT_TOKENS));
    }
    notes = reduced;
    combined = notes.join("\n\n");
    safetyRounds++;
  }

  // Defensive fallback: if reduction genuinely couldn't shrink enough within the
  // safety-round cap (should be rare — condensation normally shrinks quickly),
  // truncate before the final call rather than risk it failing with the same
  // rate-limit error this whole chunking system exists to avoid.
  if (estimateTokens(combined) > docBudget.inputTokenBudget) {
    combined = combined.slice(0, docBudget.inputCharBudget) + "\n\n[...additional notes truncated to fit provider limits...]";
  }

  const finalText = await callModel(MERGE_SYSTEM_PROMPT, `Here are the extracted notes from all parts:\n\n${combined}`, DOC_OUTPUT_TOKENS);

  return { text: finalText, providerUsed: providerKey, modelUsed: model };
};