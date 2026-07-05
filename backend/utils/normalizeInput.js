// Normalizes different chat export formats (raw paste, JSON export, markdown) into
// a single plain-text transcript that's safe to feed into the extraction prompt.
//
// Also determines HOW confidently we know who said what:
//   - "structured-json"  → JSON export had explicit role/sender fields (100% reliable)
//   - "pattern-matched"  → raw paste had recognizable speaker labels (You:/AI:/etc.) that
//                          we parsed ourselves (highly reliable)
//   - "inferred"         → no explicit structure found; the LLM has to infer who's who
//                          from tone/content alone (best-effort, may be imperfect)
//
// The frontend surfaces this so the user knows how much to trust the role attribution.

// Builds a flexible regex that matches a speaker label at the start of a line, tolerating:
//   - an optional markdown heading prefix (#, ##, ###)  → "## Human (Feb 23, 2026):"
//   - an optional leading timestamp                      → "[10:30 AM] Human:"
//   - an optional trailing parenthetical (e.g. a date)    → "Human (10:30 AM):"
// before the required colon.
const buildLabelPattern = (words) =>
  new RegExp(
    `^(#{1,3}\\s*)?(\\[?\\d{1,2}:\\d{2}\\s?(am|pm)?\\]?\\s*)?(${words.join("|")})\\b\\s*(\\([^)]*\\))?\\s*:\\s*`,
    "i"
  );

const USER_WORDS = ["you", "user", "me", "human"];
const AI_WORDS = ["ai", "assistant", "bot", "claude", "chatgpt", "gpt", "gemini", "copilot"];

const SPEAKER_PATTERNS = [
  // ChatGPT web UI's own copy-paste format (label on its own line, no colon)
  { user: /^you said:?\s*$/i, ai: /^chatgpt said:?\s*$/i },
  // Bold markdown labels, e.g. **You:** hello / **Claude:** hi  (colon can be inside or outside **)
  { user: /^\*\*(you|user|me|human)\s*:?\*\*\s*:?\s*/i, ai: /^\*\*(ai|assistant|bot|claude|chatgpt|gpt|gemini|copilot)\s*:?\*\*\s*:?\s*/i },
  // Flexible: covers "You:", "Human:", "Claude:", "## Human (Feb 23, 2026):", "[10:30 AM] You:", etc.
  { user: buildLabelPattern(USER_WORDS), ai: buildLabelPattern(AI_WORDS) },
];

// Tries to split raw pasted text into alternating (role, content) turns using
// known label conventions. Returns null if no confident structure was found —
// callers should fall back to sending the raw text as-is.
const smartSplitTranscript = (text) => {
  const lines = text.split("\n");
  const turns = [];
  let currentRole = null;
  let currentContent = [];
  let matchedLabelCount = 0;

  const matchRole = (line) => {
    const trimmed = line.trim();
    for (const { user, ai } of SPEAKER_PATTERNS) {
      if (user.test(trimmed)) return { role: "user", stripped: trimmed.replace(user, "").trim() };
      if (ai.test(trimmed)) return { role: "assistant", stripped: trimmed.replace(ai, "").trim() };
    }
    return null;
  };

  for (const line of lines) {
    const match = matchRole(line);
    if (match) {
      matchedLabelCount++;
      if (currentRole) turns.push({ role: currentRole, content: currentContent.join("\n").trim() });
      currentRole = match.role;
      currentContent = match.stripped ? [match.stripped] : [];
    } else if (currentRole) {
      currentContent.push(line);
    }
    // lines before any label is detected are discarded (usually empty/preamble)
  }
  if (currentRole) turns.push({ role: currentRole, content: currentContent.join("\n").trim() });

  const validTurns = turns.filter((t) => t.content.length > 0);

  // Require at least 2 confidently-labeled turns before trusting this parse —
  // a single stray match (e.g. the word "you:" inside a sentence) shouldn't count.
  if (matchedLabelCount < 2 || validTurns.length < 2) return null;

  return validTurns;
};

export const normalizeInput = (raw, format) => {
  if (format === "json") {
    try {
      const parsed = JSON.parse(raw);
      const messages = Array.isArray(parsed) ? parsed : parsed.messages || parsed.chat || [];

      if (Array.isArray(messages) && messages.length) {
        const text = messages
          .map((m) => {
            const role = m.role || m.sender || m.author || "unknown";
            let content;

            if (typeof m.content === "string") {
              content = m.content;
            } else if (Array.isArray(m.content)) {
              content = m.content.map((c) => c.text || c.content || "").join("\n");
            } else if (Array.isArray(m.contents)) {
              // Claude chat-exporter format: message.contents = [{ type, content }, ...]
              // Skip "thinking" blocks — that's internal reasoning, not what was
              // actually said, and would just add noise to the extraction.
              content = m.contents
                .filter((c) => c.type !== "thinking")
                .map((c) => c.content || c.text || "")
                .join("\n");
            } else {
              content = m.text || "";
            }

            return `### ${role.toUpperCase()}\n${content}`;
          })
          .join("\n\n");
        return { text, detectionMethod: "structured-json" };
      }
      // Unknown JSON shape — no reliable role info, just stringify and let the LLM infer
      return { text: JSON.stringify(parsed, null, 2), detectionMethod: "inferred" };
    } catch {
      // Not valid JSON — fall through and treat as raw pasted text
    }
  }

  // paste / markdown / text — try to detect known speaker-label conventions first
  const parsedTurns = smartSplitTranscript(raw);
  if (parsedTurns) {
    const text = parsedTurns
      .map((t) => `### ${t.role.toUpperCase()}\n${t.content}`)
      .join("\n\n");
    return { text, detectionMethod: "pattern-matched" };
  }

  // No recognizable structure — pass through as-is, LLM will infer roles from context
  return { text: raw, detectionMethod: "inferred" };
};