# ContextForge

Chat context extractor — upload any old chat (paste/JSON/markdown/txt), get a structured Markdown "handoff" doc so a new chat session can continue the project instantly.

## Stack
- Backend: Node + Express + MongoDB (Mongoose) + JWT (httpOnly refresh cookie + access token in memory)
- Frontend: React + Vite + Tailwind
- Extraction: multi-provider (switchable per-extraction via dropdown) — Groq (`llama-3.3-70b-versatile`, default), NVIDIA NIM, Cerebras, and OpenRouter (`deepseek/deepseek-chat`). Only providers with a configured API key show up in the dropdown.
- Large transcripts that exceed a provider's free-tier TPM limit are automatically chunked and merged (map-reduce) instead of failing.

## Setup

### 1. Backend
```bash
cd backend
cp .env.example .env
# edit .env: set MONGO_URI, JWT secrets, and at least one provider's API key (GROQ_API_KEY recommended)
npm install
npm run dev
```
Runs on `http://localhost:5050`.

### 2. Frontend
```bash
cd frontend
npm install
npm run dev
```
Runs on `http://localhost:5173`.

### 3. MongoDB
Local Mongo needed (or use MongoDB Atlas free tier and paste the connection string into `MONGO_URI`).

```bash
# if you don't have mongo running locally (macOS example)
brew tap mongodb/brew
brew install mongodb-community
brew services start mongodb-community
```

## How it works
1. Register/login → creates a project (e.g. "SONAURA", "VAULT")
2. Paste or upload a chat (raw text / `.json` export / `.md`) into a project
3. Backend normalizes the input (detecting speaker labels where possible) and sends it to the selected LLM provider with a strict extraction prompt
4. Get back a structured Markdown doc: Overview, Tech Stack, Key Decisions & Reasoning, Files Touched, Current Status, Open Issues, Next Steps, Important Details
5. Copy or download it, paste into a new chat to continue the project with full context

## Notes
- All chat entries per project are saved — you can build up context over multiple sessions.
- Secrets/API keys found in transcripts are auto-redacted by the extraction prompt, but double-check before sharing/copy-pasting anywhere.
- Multiple projects supported (VAULT, SONAURA, MockAPI, etc.) — each keeps its own history.

## Next steps / ideas (not built yet)
- PDF/screenshot (OCR) upload support
- "Combine all entries" → single mega-context doc per project
- Netlify deploy (frontend as static site + serverless functions for backend, or Render/Railway for backend)