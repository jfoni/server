const mongoose = require("mongoose");

const transactionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    artistId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    artworkId: { type: mongoose.Schema.Types.ObjectId, ref: "Artwork", default: null },
    type: { type: String, enum: ["purchase", "subscription"], required: true },
    tier: { type: String, default: null },
    amount: { type: Number, required: true },
    transactionId: { type: String, unique: true, sparse: true },
    stripeSessionId: { type: String, unique: true, sparse: true },
    status: { type: String, default: "completed" },
  },
  { timestamps: true }
);

transactionSchema.index(
  { artworkId: 1 },
  { unique: true, partialFilterExpression: { type: "purchase", artworkId: { $ne: null } } }
);

module.exports = mongoose.model("Transaction", transactionSchema);
