import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../api/axios";

export default function Dashboard() {
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [providers, setProviders] = useState([]);
  const [selectedProvider, setSelectedProvider] = useState(
    localStorage.getItem("cf_llm_provider") || ""
  );

  const loadProviders = async () => {
    try {
      const { data } = await api.get("/projects/meta/providers");
      setProviders(data);
      // If nothing selected yet, or the saved selection is no longer configured,
      // fall back to the first available provider.
      if (data.length && !data.some((p) => p.key === selectedProvider)) {
        setSelectedProvider(data[0].key);
        localStorage.setItem("cf_llm_provider", data[0].key);
      }
    } catch (err) {
      // Non-fatal — dashboard still works, just without the model switcher.
      console.error("Couldn't load LLM providers", err);
    }
  };

  const handleProviderChange = (e) => {
    const key = e.target.value;
    setSelectedProvider(key);
    localStorage.setItem("cf_llm_provider", key);
  };

  const loadProjects = async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/projects");
      setProjects(data);
    } catch (err) {
      setError(err.response?.data?.message || "Couldn't load your projects. Try refreshing.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProjects();
    loadProviders();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    setError("");
    try {
      await api.post("/projects", { name: newName, description: newDesc });
      setNewName("");
      setNewDesc("");
      await loadProjects();
    } catch (err) {
      setError(err.response?.data?.message || "Couldn't create the project. Try again.");
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id) => {
    if (!confirm("Delete this project and all its saved context?")) return;
    try {
      await api.delete(`/projects/${id}`);
      loadProjects();
    } catch (err) {
      setError(err.response?.data?.message || "Couldn't delete this project. Try again.");
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold mb-1">Your Projects</h1>
          <p className="text-neutral-400 text-sm">Save chat context, pick up any project instantly.</p>
        </div>

        {providers.length > 0 && (
          <div className="flex flex-col gap-1">
            <label htmlFor="llm-provider" className="text-neutral-500 text-xs">
              Model
            </label>
            <select
              id="llm-provider"
              value={selectedProvider}
              onChange={handleProviderChange}
              className="bg-neutral-800 border border-neutral-700 rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
            >
              {providers.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label} ({p.model})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <form onSubmit={handleCreate} className="bg-neutral-900 border border-neutral-800 rounded-xl p-4 flex flex-col sm:flex-row gap-3">
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="Project name (e.g. SONAURA)"
          className="flex-1 bg-neutral-800 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-accent"
        />
        <input
          value={newDesc}
          onChange={(e) => setNewDesc(e.target.value)}
          placeholder="Short description (optional)"
          className="flex-1 bg-neutral-800 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-accent"
        />
        <button
          type="submit"
          disabled={creating}
          className="bg-accent text-neutral-950 font-semibold rounded-lg px-4 py-2 whitespace-nowrap disabled:opacity-50"
        >
          + New Project
        </button>
      </form>

      {error && <p className="text-red-400 text-sm">{error}</p>}

      {loading ? (
        <p className="text-neutral-500">Loading...</p>
      ) : projects.length === 0 ? (
        <p className="text-neutral-500">No projects yet — create one above.</p>
      ) : (
        <div className="grid gap-3">
          {projects.filter((p) => p._id).map((p) => (
            <div
              key={p._id}
              className="bg-neutral-900 border border-neutral-800 rounded-xl p-4 flex justify-between items-center hover:border-accent/50 transition"
            >
              <Link to={`/projects/${p._id}`} className="flex-1">
                <h3 className="font-semibold">{p.name}</h3>
                {p.description && <p className="text-neutral-400 text-sm">{p.description}</p>}
                <p className="text-neutral-500 text-xs mt-1">{p.entryCount} saved chat{p.entryCount !== 1 ? "s" : ""}</p>
              </Link>
              <button
                onClick={() => handleDelete(p._id)}
                className="text-neutral-500 hover:text-red-400 text-sm ml-4"
              >
                Delete
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}