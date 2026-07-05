import { useEffect, useState, useRef } from "react";
import { useParams, Link, Navigate } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import api from "../api/axios";

const detectFormat = (filename, content) => {
  if (filename?.endsWith(".json")) return "json";
  if (filename?.endsWith(".md")) return "markdown";
  const trimmed = content.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      JSON.parse(trimmed);
      return "json";
    } catch {
      /* not json */
    }
  }
  return "paste";
};

const SPEAKER_BADGE_CONFIG = {
  "structured-json": { label: "Speakers: confirmed", className: "bg-emerald-900/40 text-emerald-400" },
  "pattern-matched": { label: "Speakers: auto-detected", className: "bg-emerald-900/40 text-emerald-400" },
  inferred: { label: "Speakers: AI-inferred, review recommended", className: "bg-amber-900/40 text-amber-400" },
};

const SpeakerBadge = ({ method }) => {
  const config = SPEAKER_BADGE_CONFIG[method];
  if (!config) return null;
  return (
    <span className={`text-[11px] px-2 py-0.5 rounded-full ${config.className}`}>
      {config.label}
    </span>
  );
};

export default function ProjectDetail() {
  const { id } = useParams();
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [rawText, setRawText] = useState("");
  const [title, setTitle] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState("");
  const [openEntry, setOpenEntry] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const fileInputRef = useRef(null);

  const [notFound, setNotFound] = useState(false);
  const [providers, setProviders] = useState([]);
  const [selectedProvider, setSelectedProvider] = useState(
    localStorage.getItem("cf_llm_provider") || ""
  );

  const load = async () => {
    if (!id || id === "undefined") return;
    setLoading(true);
    setNotFound(false);
    try {
      const { data } = await api.get(`/projects/${id}`);
      setProject(data);
    } catch (err) {
      setProject(null);
      setNotFound(true);
    } finally {
      setLoading(false);
    }
  };

  const loadProviders = async () => {
    if (!id || id === "undefined") return;
    try {
      const { data } = await api.get("/projects/meta/providers");
      setProviders(data);
      if (data.length && !data.some((p) => p.key === selectedProvider)) {
        setSelectedProvider(data[0].key);
        localStorage.setItem("cf_llm_provider", data[0].key);
      }
    } catch {
      // non-critical — extraction will just fall back to the backend's default provider
    }
  };

  useEffect(() => {
    load();
    loadProviders();
  }, [id]);

  const handleFile = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setRawText(ev.target.result);
    reader.readAsText(file);
    if (!title) setTitle(file.name.replace(/\.(json|md|txt)$/, ""));
  };

  const handleExtract = async () => {
    if (!rawText.trim()) return;
    setError("");
    setExtracting(true);
    try {
      const format = detectFormat(fileInputRef.current?.files[0]?.name, rawText);
      const { data } = await api.post(`/projects/${id}/extract`, {
        rawText,
        sourceFormat: format,
        title: title || "Untitled Chat",
        provider: selectedProvider || undefined,
      });
      setProject((prev) => ({ ...prev, entries: [...prev.entries, data] }));
      setOpenEntry(data._id);
      setRawText("");
      setTitle("");
      if (fileInputRef.current) fileInputRef.current.value = "";
    } catch (err) {
      setError(err.response?.data?.message || "Extraction failed. Try a different provider or check the backend logs.");
    } finally {
      setExtracting(false);
    }
  };

  const handleDeleteEntry = async (entryId) => {
    if (!confirm("Delete this saved context?")) return;
    try {
      await api.delete(`/projects/${id}/entries/${entryId}`);
      setProject((prev) => ({ ...prev, entries: prev.entries.filter((e) => e._id !== entryId) }));
    } catch (err) {
      setError(err.response?.data?.message || "Couldn't delete this entry. Try again.");
    }
  };

  const handleCopy = (entry) => {
    navigator.clipboard
      .writeText(entry.summaryMarkdown)
      .then(() => {
        setCopiedId(entry._id);
        setTimeout(() => setCopiedId(null), 1500);
      })
      .catch(() => {
        setError("Couldn't access clipboard — try selecting and copying the text manually.");
      });
  };

  const handleDownload = (entry) => {
    const blob = new Blob([entry.summaryMarkdown], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${entry.title.replace(/\s+/g, "_")}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!id || id === "undefined") {
    return <Navigate to="/" replace />;
  }

  if (loading) return <p className="text-neutral-500 text-center py-10">Loading...</p>;
  if (!project) {
    return (
      <div className="text-center py-10 space-y-2">
        <p>{notFound ? "This project doesn't exist or was deleted." : "Project not found."}</p>
        <Link to="/" className="text-accent hover:underline">
          &larr; Back to projects
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-8">
      <div>
        <Link to="/" className="text-neutral-400 text-sm hover:text-accent">&larr; Back to projects</Link>
        <h1 className="text-2xl font-bold mt-1">{project.name}</h1>
        {project.description && <p className="text-neutral-400 text-sm">{project.description}</p>}
      </div>

      <div className="bg-neutral-900 border border-neutral-800 rounded-xl p-4 space-y-3">
        <h2 className="font-semibold">Upload a chat</h2>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Entry title (optional, e.g. 'Phase 4 - Navbar & Hero')"
          className="w-full bg-neutral-800 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-accent"
        />
        <textarea
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder="Paste your chat transcript here (raw text, JSON export, or markdown)..."
          rows={8}
          className="w-full bg-neutral-800 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-accent font-mono text-sm"
        />
        <p className="text-neutral-500 text-xs">
          Tip: JSON exports are always 100% accurate. For raw pasted text, label turns as{" "}
          <code className="bg-neutral-800 px-1 rounded">Human:</code> /{" "}
          <code className="bg-neutral-800 px-1 rounded">Claude:</code> (or{" "}
          <code className="bg-neutral-800 px-1 rounded">You:</code> /{" "}
          <code className="bg-neutral-800 px-1 rounded">AI:</code>) for guaranteed-accurate speaker
          detection. Claude.ai's own copy-paste has no built-in labels, so unlabeled pastes fall back
          to AI-inferred detection — usually right, but worth a quick check.
        </p>
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.md,.json"
              onChange={handleFile}
              className="text-sm text-neutral-400"
            />
            {providers.length > 0 && (
              <select
                value={selectedProvider}
                onChange={(e) => {
                  setSelectedProvider(e.target.value);
                  localStorage.setItem("cf_llm_provider", e.target.value);
                }}
                className="bg-neutral-800 text-sm rounded-lg px-2 py-1.5 outline-none focus:ring-2 focus:ring-accent"
                title="Which AI model to use for extraction"
              >
                {providers.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label} ({p.model})
                  </option>
                ))}
              </select>
            )}
          </div>
          <button
            onClick={handleExtract}
            disabled={extracting || !rawText.trim()}
            className="bg-accent text-neutral-950 font-semibold rounded-lg px-5 py-2 disabled:opacity-50"
          >
            {extracting ? "Extracting..." : "Extract Context"}
          </button>
        </div>
        {error && <p className="text-red-400 text-sm">{error}</p>}
      </div>

      <div className="space-y-3">
        <h2 className="font-semibold text-neutral-300">Saved Context ({project.entries.length})</h2>
        {project.entries.length === 0 && (
          <p className="text-neutral-500 text-sm">No context saved yet — upload a chat above.</p>
        )}
        {[...project.entries].reverse().map((entry) => {
          const isOpen = openEntry === entry._id;
          return (
            <div key={entry._id} className="bg-neutral-900 border border-neutral-800 rounded-xl overflow-hidden">
              <button
                onClick={() => setOpenEntry(isOpen ? null : entry._id)}
                className="w-full flex justify-between items-center px-4 py-3 text-left"
              >
                <div>
                  <p className="font-medium">{entry.title}</p>
                  <p className="text-neutral-500 text-xs flex items-center gap-2 flex-wrap">
                    <span>
                      {new Date(entry.createdAt).toLocaleString()} &middot; {entry.sourceFormat}
                      {entry.provider && <> &middot; {entry.provider}{entry.model ? ` (${entry.model})` : ""}</>}
                    </span>
                    <SpeakerBadge method={entry.speakerDetection} />
                  </p>
                </div>
                <span className="text-neutral-500">{isOpen ? "−" : "+"}</span>
              </button>
              {isOpen && (
                <div className="px-4 pb-4 border-t border-neutral-800">
                  <div className="flex gap-2 my-3">
                    <button
                      onClick={() => handleCopy(entry)}
                      className="text-xs bg-accent text-neutral-950 font-semibold rounded-lg px-3 py-1.5"
                    >
                      {copiedId === entry._id ? "Copied!" : "Copy Markdown"}
                    </button>
                    <button
                      onClick={() => handleDownload(entry)}
                      className="text-xs bg-neutral-800 rounded-lg px-3 py-1.5"
                    >
                      Download .md
                    </button>
                    <button
                      onClick={() => handleDeleteEntry(entry._id)}
                      className="text-xs bg-neutral-800 text-red-400 rounded-lg px-3 py-1.5 ml-auto"
                    >
                      Delete
                    </button>
                  </div>
                  {entry.speakerDetection === "inferred" && (
                    <p className="text-amber-400/90 text-xs bg-amber-900/20 border border-amber-900/40 rounded-lg px-3 py-2 mb-3">
                      No explicit speaker labels (like "You:" / "AI:") were found in this paste, so who-said-what
                      below was inferred from context — worth a quick skim before trusting it fully.
                    </p>
                  )}
                  <div className="markdown-body">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{entry.summaryMarkdown}</ReactMarkdown>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}