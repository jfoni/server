// server/routes/commentRoutes.js
const express = require("express");
const router = express.Router();
const {
  getCommentsByArtwork,
  createComment,
  deleteComment,
} = require("../src/controllers/commentController");
const { verifyToken } = require("../src/middleware/auth");

router.get("/:artworkId", getCommentsByArtwork);
router.post("/:artworkId", verifyToken, createComment);
router.delete("/:commentId", verifyToken, deleteComment);

module.exports = router;
