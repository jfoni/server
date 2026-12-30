const mongoose = require("mongoose");

const artworkSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, "Artwork title is required"],
      trim: true,
      maxlength: 120,
    },
    description: {
      type: String,
      required: [true, "Description is required"],
      trim: true,
      maxlength: 2000,
    },
    category: {
      type: String,
      required: [true, "Category is required"],
      enum: ["Painting", "Digital Art", "Sculpture", "Photography", "Illustration", "Other"],
      default: "Painting",
    },
    price: {
      type: Number,
      required: [true, "Price is required"],
      min: 0,
    },
    imageUrl: {
      type: String,
      required: [true, "Image URL is required"],
      trim: true,
    },
    imageDeleteUrl: {
      type: String,
      default: "",
      trim: true,
    },
    artist: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    status: {
      type: String,
      enum: ["available", "sold", "hidden"],
      default: "available",
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Artwork", artworkSchema);
