// server/src/controllers/commentController.js
const mongoose = require("mongoose");
const Comment = require("../../models/Comment");
const Artwork = require("../../models/Artwork");

// GET /api/comments/:artworkId (Public)
exports.getCommentsByArtwork = async (req, res) => {
  try {
    const { artworkId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(artworkId)) {
      return res.status(400).json({ message: "Invalid artwork ID" });
    }

    const comments = await Comment.find({ artwork: artworkId })
      .populate("user", "name avatar role")
      .sort({ createdAt: -1 });

    return res.json({ comments });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

// POST /api/comments/:artworkId (Auth required)
exports.createComment = async (req, res) => {
  try {
    const { artworkId } = req.params;
    const { text } = req.body;

    if (!mongoose.Types.ObjectId.isValid(artworkId)) {
      return res.status(400).json({ message: "Invalid artwork ID" });
    }
    if (!text || !text.trim()) {
      return res.status(400).json({ message: "Comment text is required" });
    }

    const artwork = await Artwork.findById(artworkId);
    if (!artwork) {
      return res.status(404).json({ message: "Artwork not found" });
    }

    const comment = await Comment.create({
      artwork: artworkId,
      user: req.user._id,
      text: text.trim(),
    });

    const populated = await comment.populate("user", "name avatar role");
    return res.status(201).json({ comment: populated });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

// DELETE /api/comments/:commentId (Owner or Admin)
exports.deleteComment = async (req, res) => {
  try {
    const { commentId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(commentId)) {
      return res.status(400).json({ message: "Invalid comment ID" });
    }

    const comment = await Comment.findById(commentId);
    if (!comment) {
      return res.status(404).json({ message: "Comment not found" });
    }

    const isOwner = comment.user.toString() === req.user._id.toString();
    const isAdmin = req.user.role === "admin";
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ message: "Not authorized" });
    }

    await comment.deleteOne();
    return res.json({ message: "Comment deleted" });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};
