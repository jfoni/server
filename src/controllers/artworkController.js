const mongoose = require("mongoose");
const Artwork = require("../../models/Artwork");
const Transaction = require("../../models/Transaction");

// GET /api/artworks (Public feed with optional category & search)
exports.getArtworks = async (req, res) => {
  try {
    const { category, search, artistId, includeAll } = req.query;
    const filter = {};

    if (!includeAll) {
      filter.status = { $ne: "hidden" };
    }
    if (category && category !== "All") {
      filter.category = category;
    }
    if (artistId) {
      filter.artist = artistId;
    }
    if (search?.trim()) {
      filter.$or = [
        { title: { $regex: search.trim(), $options: "i" } },
        { description: { $regex: search.trim(), $options: "i" } },
      ];
    }

    const artworks = await Artwork.find(filter)
      .populate("artist", "name avatar role")
      .sort({ createdAt: -1 });

    return res.json({ artworks });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

// GET /api/artworks/top-artists
exports.getTopArtists = async (req, res) => {
  try {
    const topSales = await Transaction.aggregate([
      {
        $match: {
          type: "purchase",
          status: "completed",
          artistId: { $ne: null },
        },
      },
      {
        $group: {
          _id: "$artistId",
          salesCount: { $sum: 1 },
          totalRevenue: { $sum: "$amount" },
        },
      },
      { $sort: { salesCount: -1, totalRevenue: -1 } },
      { $limit: 3 },
      {
        $lookup: {
          from: "users",
          localField: "_id",
          foreignField: "_id",
          as: "artist",
        },
      },
      { $unwind: "$artist" },
      {
        $project: {
          _id: "$artist._id",
          name: "$artist.name",
          avatar: "$artist.avatar",
          salesCount: 1,
        },
      },
    ]);

    return res.json({ artists: topSales });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

// GET /api/artworks/category-counts
exports.getCategoryCounts = async (req, res) => {
  try {
    const counts = await Artwork.aggregate([
      { $match: { status: { $ne: "hidden" } } },
      { $group: { _id: "$category", count: { $sum: 1 } } },
    ]);

    const map = {};
    for (const item of counts) {
      if (item._id) map[item._id] = item.count;
    }

    return res.json({ counts: map });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

// GET /api/artworks/:id
exports.getArtworkById = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid artwork ID" });
    }

    const artwork = await Artwork.findById(req.params.id).populate(
      "artist",
      "name avatar role"
    );
    if (!artwork) {
      return res.status(404).json({ message: "Artwork not found" });
    }
    return res.json({ artwork });
  } catch (err) {
    return res.status(400).json({ message: "Invalid artwork ID" });
  }
};

// POST /api/artworks (Artist or Admin)
exports.createArtwork = async (req, res) => {
  try {
    const {
      title,
      description,
      category,
      price,
      imageUrl,
      imageDeleteUrl,
      status,
    } = req.body;

    if (!title?.trim() || !description?.trim() || !imageUrl?.trim()) {
      return res
        .status(400)
        .json({ message: "Title, description, and imageUrl are required" });
    }

    const numericPrice = Number(price);
    if (Number.isNaN(numericPrice) || numericPrice < 0) {
      return res
        .status(400)
        .json({ message: "Valid non-negative price is required" });
    }

    const artwork = await Artwork.create({
      title: title.trim(),
      description: description.trim(),
      category: category || "Painting",
      price: numericPrice,
      imageUrl: imageUrl.trim(),
      imageDeleteUrl:
        typeof imageDeleteUrl === "string" ? imageDeleteUrl.trim() : "",
      status: ["available", "sold", "hidden"].includes(status)
        ? status
        : "available",
      artist: req.user._id,
    });

    const populated = await artwork.populate("artist", "name avatar role");
    return res.status(201).json({ artwork: populated });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

// PATCH /api/artworks/:id (Owner Artist or Admin)
exports.updateArtwork = async (req, res) => {
  try {
    const artwork = await Artwork.findById(req.params.id);
    if (!artwork) {
      return res.status(404).json({ message: "Artwork not found" });
    }

    const isOwner = artwork.artist.toString() === req.user._id.toString();
    const isAdmin = req.user.role === "admin";
    if (!isOwner && !isAdmin) {
      return res
        .status(403)
        .json({ message: "Not authorized to update this artwork" });
    }

    const {
      title,
      description,
      category,
      price,
      imageUrl,
      imageDeleteUrl,
      status,
    } = req.body;

    if (title?.trim()) artwork.title = title.trim();
    if (description?.trim()) artwork.description = description.trim();
    if (category) artwork.category = category;
    if (price !== undefined) {
      const numericPrice = Number(price);
      if (Number.isNaN(numericPrice) || numericPrice < 0) {
        return res.status(400).json({ message: "Invalid price" });
      }
      artwork.price = numericPrice;
    }
    if (imageUrl?.trim()) artwork.imageUrl = imageUrl.trim();
    if (typeof imageDeleteUrl === "string") {
      artwork.imageDeleteUrl = imageDeleteUrl.trim();
    }
    if (status && ["available", "sold", "hidden"].includes(status)) {
      artwork.status = status;
    }

    await artwork.save();
    const populated = await artwork.populate("artist", "name avatar role");
    return res.json({ artwork: populated });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

// DELETE /api/artworks/:id (Owner Artist or Admin)
exports.deleteArtwork = async (req, res) => {
  try {
    const artwork = await Artwork.findById(req.params.id);
    if (!artwork) {
      return res.status(404).json({ message: "Artwork not found" });
    }

    const isOwner = artwork.artist.toString() === req.user._id.toString();
    const isAdmin = req.user.role === "admin";
    if (!isOwner && !isAdmin) {
      return res
        .status(403)
        .json({ message: "Not authorized to delete this artwork" });
    }

    await artwork.deleteOne();
    return res.json({ message: "Artwork deleted successfully" });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};
