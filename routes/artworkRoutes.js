const express = require("express");
const router = express.Router();
const {
  getArtworks,
  getArtworkById,
  getTopArtists,
  getCategoryCounts,
  createArtwork,
  updateArtwork,
  deleteArtwork,
} = require("../src/controllers/artworkController");
const { verifyToken } = require("../src/middleware/auth");

const authorizeArtistOrAdmin = (req, res, next) => {
  if (!req.user || !["artist", "admin"].includes(req.user.role)) {
    return res
      .status(403)
      .json({ message: "Only artists or admins can manage artworks" });
  }
  next();
};

// Static routes MUST stay above "/:id"
router.get("/", getArtworks);
router.get("/top-artists", getTopArtists);
router.get("/category-counts", getCategoryCounts);
router.get("/:id", getArtworkById);

router.post("/", verifyToken, authorizeArtistOrAdmin, createArtwork);
router.patch("/:id", verifyToken, authorizeArtistOrAdmin, updateArtwork);
router.delete("/:id", verifyToken, authorizeArtistOrAdmin, deleteArtwork);

module.exports = router;
