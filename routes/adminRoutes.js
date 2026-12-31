const express = require("express");
const router = express.Router();
const { verifyToken, authorize } = require("../src/middleware/auth");
const User = require("../models/User");
const Artwork = require("../models/Artwork");
const Transaction = require("../models/Transaction");

// GET /api/admin/users
router.get("/users", verifyToken, authorize("admin"), async (req, res) => {
  try {
    const users = await User.find().select("-password").sort({ createdAt: -1 });
    res.json({ users });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// PATCH /api/admin/users/:id/role
router.patch(
  "/users/:id/role",
  verifyToken,
  authorize("admin"),
  async (req, res) => {
    try {
      const { role } = req.body;
      if (!["user", "artist", "admin"].includes(role)) {
        return res.status(400).json({ message: "Invalid role" });
      }
      const user = await User.findByIdAndUpdate(
        req.params.id,
        { role },
        { new: true }
      ).select("-password");
      if (!user) return res.status(404).json({ message: "User not found" });
      res.json({ user });
    } catch (err) {
      res.status(500).json({ message: err.message });
    }
  }
);

// GET /api/admin/analytics
router.get("/analytics", verifyToken, authorize("admin"), async (req, res) => {
  try {
    const [totalUsers, totalArtists, transactions, artworks] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ role: "artist" }),
      Transaction.find(),
      Artwork.find(),
    ]);

    const purchaseTx = transactions.filter((t) => t.type === "purchase");
    const totalSold = purchaseTx.length;
    const totalRevenue = transactions.reduce(
      (sum, t) => sum + (Number(t.amount) || 0),
      0
    );

    const categoryMap = {};
    artworks.forEach((a) => {
      const cat = a.category || "Other";
      categoryMap[cat] = (categoryMap[cat] || 0) + 1;
    });
    const categorySeries = Object.entries(categoryMap).map(([name, value]) => ({
      name,
      value,
    }));

    const salesMap = {};
    purchaseTx.forEach((t) => {
      const label = new Date(t.createdAt).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      });
      salesMap[label] = (salesMap[label] || 0) + (Number(t.amount) || 0);
    });
    const salesSeries = Object.entries(salesMap).map(([label, amount]) => ({
      label,
      amount,
    }));

    res.json({
      totalUsers,
      totalArtists,
      totalSold,
      totalRevenue,
      categorySeries,
      salesSeries,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
