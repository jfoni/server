const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    role: { type: String, enum: ["user", "artist", "admin"], default: "user" },
    avatar: { type: String, default: "" },
    subscriptionTier: { type: String, enum: ["free", "pro", "premium"], default: "free" },
    purchasesCount: { type: Number, default: 0 },
    wishlist: [{ type: mongoose.Schema.Types.ObjectId, ref: "Artwork" }],
  },
  { timestamps: true }
);

module.exports = mongoose.model("User", userSchema);
