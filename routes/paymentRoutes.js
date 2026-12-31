const express = require("express");
const router = express.Router();
const Stripe = require("stripe");
const { verifyToken } = require("../src/middleware/auth");
const User = require("../models/User");
const Artwork = require("../models/Artwork");
const Transaction = require("../models/Transaction");

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const CLIENT_URL = (process.env.CLIENT_URL || "http://localhost:3000").replace(
  /\/+$/,
  ""
);

const TIER_LIMITS = {
  free: 3,
  pro: 9,
  premium: Infinity,
};

const TIER_PRICES = {
  pro: 9.99,
  premium: 19.99,
};

// POST /api/payments/subscription-checkout
router.post("/subscription-checkout", verifyToken, async (req, res) => {
  try {
    const { tier } = req.body;
    if (!["pro", "premium"].includes(tier)) {
      return res.status(400).json({ message: "Invalid subscription tier" });
    }
    const price = TIER_PRICES[tier];

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      mode: "payment",
      line_items: [
        {
          price_data: {
            currency: "usd",
            product_data: { name: `ArtHub ${tier.toUpperCase()} Subscription` },
            unit_amount: Math.round(price * 100),
          },
          quantity: 1,
        },
      ],
      metadata: {
        type: "subscription",
        userId: req.user._id.toString(),
        tier,
      },
      success_url: `${CLIENT_URL}/dashboard/user?sub_success=true&tier=${tier}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${CLIENT_URL}/dashboard/user?sub_canceled=true`,
    });

    res.json({ url: session.url });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/payments/artwork-checkout
router.post("/artwork-checkout", verifyToken, async (req, res) => {
  try {
    const { artworkId } = req.body;
    const [user, artwork] = await Promise.all([
      User.findById(req.user._id),
      Artwork.findById(artworkId),
    ]);

    if (!artwork) return res.status(404).json({ message: "Artwork not found" });

    // Check subscription purchase limit (handles both purchasedCount & purchasesCount)
    const tier = user.subscriptionTier || "free";
    const limit = TIER_LIMITS[tier] ?? 3;
    const currentCount = user.purchasedCount ?? user.purchasesCount ?? 0;

    if (currentCount >= limit) {
      return res.status(403).json({
        message: `Purchase limit reached for ${tier.toUpperCase()} tier (${limit} artworks). Please upgrade your subscription.`,
      });
    }

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      mode: "payment",
      line_items: [
        {
          price_data: {
            currency: "usd",
            product_data: {
              name: artwork.title,
              images: artwork.image ? [artwork.image] : [],
            },
            unit_amount: Math.round(Number(artwork.price) * 100),
          },
          quantity: 1,
        },
      ],
      metadata: {
        type: "purchase",
        userId: user._id.toString(),
        artworkId: artwork._id.toString(),
        artistId: artwork.artist?.toString() || "",
      },
      success_url: `${CLIENT_URL}/dashboard/user?purchase_success=true&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${CLIENT_URL}/artworks/${artwork._id}`,
    });

    res.json({ url: session.url });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/payments/confirm-session
router.post("/confirm-session", verifyToken, async (req, res) => {
  try {
    const { sessionId } = req.body;
    if (!sessionId) return res.status(400).json({ message: "Missing sessionId" });

    const existing = await Transaction.findOne({ transactionId: sessionId });
    if (existing) return res.json({ alreadyProcessed: true, transaction: existing });

    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.payment_status !== "paid") {
      return res.status(400).json({ message: "Payment not completed" });
    }

    const { type, userId, tier, artworkId, artistId } = session.metadata;
    const amount = (session.amount_total || 0) / 100;

    if (type === "subscription") {
      await User.findByIdAndUpdate(userId, { subscriptionTier: tier });
      const tx = await Transaction.create({
        transactionId: sessionId,
        type: "subscription",
        user: userId,
        amount,
      });
      return res.json({ success: true, transaction: tx });
    }

    if (type === "purchase") {
      await User.findByIdAndUpdate(userId, {
        $inc: { purchasedCount: 1 },
      });
      await Artwork.findByIdAndUpdate(artworkId, { status: "Sold" });
      const tx = await Transaction.create({
        transactionId: sessionId,
        type: "purchase",
        user: userId,
        artist: artistId || null,
        artwork: artworkId,
        amount,
      });
      return res.json({ success: true, transaction: tx });
    }

    res.status(400).json({ message: "Unknown payment type" });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/payments/transactions
router.get("/transactions", verifyToken, async (req, res) => {
  try {
    let filter = {};
    if (req.user.role === "user") {
      filter = { user: req.user._id };
    } else if (req.user.role === "artist") {
      filter = { artist: req.user._id, type: "purchase" };
    }
    const transactions = await Transaction.find(filter)
      .populate("user", "name email")
      .populate("artist", "name email")
      .populate("artwork", "title image price category")
      .sort({ createdAt: -1 });

    res.json({ transactions });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
