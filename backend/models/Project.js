import mongoose from "mongoose";

const contextEntrySchema = new mongoose.Schema(
  {
    title: { type: String, default: "Untitled Chat" },
    sourceFormat: { type: String, enum: ["paste", "json", "markdown", "text"], default: "paste" },
    summaryMarkdown: { type: String, required: true },
    charCount: { type: Number, default: 0 },
    speakerDetection: {
      type: String,
      enum: ["structured-json", "pattern-matched", "inferred"],
      default: "inferred",
    },
    provider: { type: String, default: "groq" },
    model: { type: String, default: "" },
  },
  { timestamps: true }
);

const projectSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    entries: [contextEntrySchema],
  },
  { timestamps: true }
);

export default mongoose.model("Project", projectSchema);