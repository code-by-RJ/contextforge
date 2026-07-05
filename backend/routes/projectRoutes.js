import express from "express";
import Project from "../models/Project.js";
import { protect } from "../middleware/authMiddleware.js";
import { normalizeInput } from "../utils/normalizeInput.js";
import { extractContext } from "../utils/claudeExtract.js";
import { listConfiguredProviders } from "../config/llmProviders.js";

const router = express.Router();
router.use(protect);

// Wraps an async route handler so any thrown/rejected error reaches a response
// instead of hanging the request forever (Express 4 does not auto-catch async
// errors). A malformed :id (Mongoose CastError) is treated as "not found" since
// that's what it means from the user's perspective.
const asyncHandler = (fn) => (req, res) => {
  Promise.resolve(fn(req, res)).catch((err) => {
    if (err.name === "CastError") {
      return res.status(404).json({ message: "Project not found" });
    }
    console.error(err);
    res.status(500).json({ message: "Something went wrong", error: err.message });
  });
};

// List which LLM providers are configured (have an API key set in .env)
router.get(
  "/meta/providers",
  asyncHandler(async (req, res) => {
    res.json(listConfiguredProviders());
  })
);

// List all projects for logged-in user
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const projects = await Project.find({ user: req.userId })
      .select("name description createdAt updatedAt entries")
      .sort({ updatedAt: -1 });

    // Return lightweight summary (entry count, not full markdown)
    const shaped = projects.map((p) => ({
      _id: p._id,
      name: p.name,
      description: p.description,
      entryCount: p.entries.length,
      updatedAt: p.updatedAt,
    }));
    res.json(shaped);
  })
);

// Create a project
router.post(
  "/",
  asyncHandler(async (req, res) => {
    const { name, description } = req.body;
    if (!name) return res.status(400).json({ message: "Project name is required" });

    const project = await Project.create({ user: req.userId, name, description });
    res.status(201).json(project);
  })
);

// Get single project with full entries
router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const project = await Project.findOne({ _id: req.params.id, user: req.userId });
    if (!project) return res.status(404).json({ message: "Project not found" });
    res.json(project);
  })
);

// Delete project
router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const result = await Project.deleteOne({ _id: req.params.id, user: req.userId });
    if (result.deletedCount === 0) return res.status(404).json({ message: "Project not found" });
    res.json({ message: "Deleted" });
  })
);

// Upload + extract a new chat into a project
router.post(
  "/:id/extract",
  asyncHandler(async (req, res) => {
    const { rawText, sourceFormat, title, provider } = req.body;
    if (!rawText) return res.status(400).json({ message: "rawText is required" });

    const project = await Project.findOne({ _id: req.params.id, user: req.userId });
    if (!project) return res.status(404).json({ message: "Project not found" });

    const normalized = normalizeInput(rawText, sourceFormat || "paste");
    const result = await extractContext(normalized.text, provider);

    project.entries.push({
      title: title || "Untitled Chat",
      sourceFormat: sourceFormat || "paste",
      summaryMarkdown: result.text,
      charCount: rawText.length,
      speakerDetection: normalized.detectionMethod,
      provider: result.providerUsed,
      model: result.modelUsed,
    });
    await project.save();

    res.status(201).json(project.entries[project.entries.length - 1]);
  })
);

// Delete a single entry from a project
router.delete(
  "/:id/entries/:entryId",
  asyncHandler(async (req, res) => {
    const project = await Project.findOne({ _id: req.params.id, user: req.userId });
    if (!project) return res.status(404).json({ message: "Project not found" });

    project.entries = project.entries.filter((e) => e._id.toString() !== req.params.entryId);
    await project.save();
    res.json({ message: "Entry deleted" });
  })
);

export default router;