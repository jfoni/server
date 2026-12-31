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

const ARTWORK_POPULATE_FIELDS =
  "title image imageUrl images price category status artist";

function getSchemaPaths() {
  return Transaction.schema?.paths || {};
}

function applySafePopulate(query, fields = {}) {
  const schemaPaths = getSchemaPaths();
  let q = query;

  if (schemaPaths.user && fields.user) {
    q = q.populate("user", fields.user);
  }
  if (schemaPaths.userId && fields.userId) {
    q = q.populate("userId", fields.userId);
  }
  if (schemaPaths.buyerId && fields.buyerId) {
    q = q.populate("buyerId", fields.buyerId);
  }
  if (schemaPaths.artist && fields.artist) {
    q = q.populate("artist", fields.artist);
  }
  if (schemaPaths.artistId && fields.artistId) {
    q = q.populate("artistId", fields.artistId);
  }
  if (schemaPaths.artwork && fields.artwork) {
    q = q.populate("artwork", fields.artwork);
  }
  if (schemaPaths.artworkId && fields.artworkId) {
    q = q.populate("artworkId", fields.artworkId);
  }

  return q;
}

function buildBuyerFilter(userId) {
  const paths = getSchemaPaths();
  const clauses = [];
  if (paths.userId) clauses.push({ userId });
  if (paths.user) clauses.push({ user: userId });
  if (paths.buyerId) clauses.push({ buyerId: userId });
  return clauses.length ? { $or: clauses } : { $or: [{ userId }, { user: userId }] };
}

function buildArtistFilter(userId) {
  const paths = getSchemaPaths();
  const clauses = [];
  if (paths.artistId) clauses.push({ artistId: userId });
  if (paths.artist) clauses.push({ artist: userId });
  return clauses.length ? { $or: clauses } : { artistId: userId };
}

function attachNormalizedRefs(transactions = []) {
  return transactions.map((tx) => {
    const artwork =
      tx.artwork && typeof tx.artwork === "object"
        ? tx.artwork
        : tx.artworkId && typeof tx.artworkId === "object"
        ? tx.artworkId
        : tx.artwork || tx.artworkId || null;

    const artist =
      tx.artist && typeof tx.artist === "object"
        ? tx.artist
        : tx.artistId && typeof tx.artistId === "object"
        ? tx.artistId
        : tx.artist || tx.artistId || null;

    return {
      ...tx,
      artwork,
      artist,
    };
  });
}

async function createSubscriptionSession(req, res) {
  try {
    const { tier } = req.body;
    if (!["pro", "premium"].includes(tier)) {
      return res.status(400).json({ message: "Invalid subscription tier" });
    }
    const price = TIER_PRICES[tier];

    const session = await stripe.checkout.sessions.create({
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
    console.error("Subscription checkout error:", err);
    res.status(500).json({ message: err.message });
  }
}

async function createArtworkCheckoutSession(req, res) {
  try {
    const artworkId = req.body.artworkId || req.body.id;
    const [user, artwork] = await Promise.all([
      User.findById(req.user._id),
      Artwork.findById(artworkId),
    ]);

    if (!artwork) {
      return res.status(404).json({ message: "Artwork not found" });
    }

    if (artwork.status === "sold") {
      return res.status(409).json({ message: "This artwork is already sold." });
    }

    const tier = user?.subscriptionTier || "free";
    const limit = TIER_LIMITS[tier] ?? 3;
    const currentCount = user?.purchasedCount ?? user?.purchasesCount ?? 0;

    if (currentCount >= limit) {
      return res.status(403).json({
        message: `Purchase limit reached for ${tier.toUpperCase()} tier (${limit} artworks). Please upgrade your subscription.`,
      });
    }

    const previewImage =
      artwork.image ||
      artwork.imageUrl ||
      (Array.isArray(artwork.images) ? artwork.images[0] : "");

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [
        {
          price_data: {
            currency: "usd",
            product_data: {
              name: artwork.title,
              images: previewImage ? [previewImage] : [],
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
      success_url: `${CLIENT_URL}/artworks/${artwork._id}?payment=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${CLIENT_URL}/artworks/${artwork._id}?payment=cancelled`,
    });

    res.json({ url: session.url });
  } catch (err) {
    console.error("Artwork checkout error:", err);
    res.status(500).json({ message: err.message });
  }
}

async function confirmSessionHandler(req, res) {
  try {
    const sessionId = req.body.sessionId || req.body.session_id;
    if (!sessionId) {
      return res.status(400).json({ message: "Missing sessionId" });
    }

    const existing = await Transaction.findOne({
      $or: [{ transactionId: sessionId }, { stripeSessionId: sessionId }],
    });
    if (existing) {
      if (existing.artworkId) {
        await Artwork.findByIdAndUpdate(existing.artworkId, { status: "sold" });
      }
      return res.json({ alreadyProcessed: true, transaction: existing });
    }

    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.payment_status !== "paid") {
      return res.status(400).json({ message: "Payment not completed" });
    }

    const { type, userId, tier, artworkId, artistId } = session.metadata || {};
    if (userId && userId !== req.user._id.toString()) {
      return res
        .status(403)
        .json({ message: "Session does not belong to this user" });
    }

    const amount = (session.amount_total || 0) / 100;
    const paths = getSchemaPaths();

    if (type === "subscription") {
      await User.findByIdAndUpdate(userId, { subscriptionTier: tier });
      try {
        const payload = {
          userId,
          type: "subscription",
          tier,
          amount,
          transactionId: sessionId,
          stripeSessionId: sessionId,
          status: "completed",
        };
        if (paths.user) payload.user = userId;
        const tx = await Transaction.create(payload);
        return res.json({ success: true, transaction: tx });
      } catch (err) {
        if (err?.code === 11000) {
          const dup = await Transaction.findOne({
            $or: [{ transactionId: sessionId }, { stripeSessionId: sessionId }],
          });
          return res.json({ alreadyProcessed: true, transaction: dup });
        }
        throw err;
      }
    }

    if (type === "purchase") {
      const existingPurchase = await Transaction.findOne({
        artworkId,
        type: "purchase",
      });
      if (existingPurchase) {
        await Artwork.findByIdAndUpdate(artworkId, { status: "sold" });
        return res.json({ alreadyProcessed: true, transaction: existingPurchase });
      }

      try {
        const payload = {
          userId,
          artistId: artistId || null,
          artworkId,
          type: "purchase",
          amount,
          transactionId: sessionId,
          stripeSessionId: sessionId,
          status: "completed",
        };
        if (paths.user) payload.user = userId;
        if (paths.buyerId) payload.buyerId = userId;
        if (paths.artist && artistId) payload.artist = artistId;
        if (paths.artwork && artworkId) payload.artwork = artworkId;

        const tx = await Transaction.create(payload);

        await Promise.all([
          User.findByIdAndUpdate(userId, { $inc: { purchasedCount: 1 } }),
          Artwork.findByIdAndUpdate(artworkId, { status: "sold" }),
        ]);

        return res.json({ success: true, transaction: tx });
      } catch (err) {
        if (err?.code === 11000) {
          const dup = await Transaction.findOne({
            $or: [
              { artworkId, type: "purchase" },
              { transactionId: sessionId },
              { stripeSessionId: sessionId },
            ],
          });
          await Artwork.findByIdAndUpdate(artworkId, { status: "sold" });
          return res.json({ alreadyProcessed: true, transaction: dup });
        }
        throw err;
      }
    }

    res.status(400).json({ message: "Unknown payment type" });
  } catch (err) {
    console.error("Confirm session error:", err);
    res.status(500).json({ message: err.message });
  }
}

router.post("/subscription-checkout", verifyToken, createSubscriptionSession);
router.post("/checkout-subscription", verifyToken, createSubscriptionSession);
router.post("/artwork-checkout", verifyToken, createArtworkCheckoutSession);
router.post("/checkout-artwork", verifyToken, createArtworkCheckoutSession);

router.post("/confirm-session", verifyToken, confirmSessionHandler);
router.post("/verify-session", verifyToken, confirmSessionHandler);

router.get("/my-purchases", verifyToken, async (req, res) => {
  try {
    const query = applySafePopulate(
      Transaction.find({
        ...buildBuyerFilter(req.user._id),
        type: "purchase",
      }).sort({ createdAt: -1 }),
      {
        artist: "name email",
        artistId: "name email",
        artwork: ARTWORK_POPULATE_FIELDS,
        artworkId: ARTWORK_POPULATE_FIELDS,
      }
    );

    const rawTransactions = await query.lean();
    const transactions = attachNormalizedRefs(rawTransactions);
    res.json({ transactions, purchases: transactions });
  } catch (err) {
    console.error("GET /my-purchases error:", err);
    res.status(500).json({ message: err.message });
  }
});

router.get("/my-sales", verifyToken, async (req, res) => {
  try {
    const query = applySafePopulate(
      Transaction.find({
        ...buildArtistFilter(req.user._id),
        type: "purchase",
      }).sort({ createdAt: -1 }),
      {
        user: "name email",
        userId: "name email",
        buyerId: "name email",
        artwork: ARTWORK_POPULATE_FIELDS,
        artworkId: ARTWORK_POPULATE_FIELDS,
      }
    );

    const rawTransactions = await query.lean();
    const transactions = attachNormalizedRefs(rawTransactions);
    res.json({ transactions, sales: transactions });
  } catch (err) {
    console.error("GET /my-sales error:", err);
    res.status(500).json({ message: err.message });
  }
});

router.get("/transactions", verifyToken, async (req, res) => {
  try {
    let filter = {};
    if (req.user.role === "user") {
      filter = buildBuyerFilter(req.user._id);
    } else if (req.user.role === "artist") {
      filter = {
        ...buildArtistFilter(req.user._id),
        type: "purchase",
      };
    }

    const query = applySafePopulate(
      Transaction.find(filter).sort({ createdAt: -1 }),
      {
        user: "name email",
        userId: "name email",
        buyerId: "name email",
        artist: "name email",
        artistId: "name email",
        artwork: ARTWORK_POPULATE_FIELDS,
        artworkId: ARTWORK_POPULATE_FIELDS,
      }
    );

    const rawTransactions = await query.lean();
    const transactions = attachNormalizedRefs(rawTransactions);
    res.json({ transactions });
  } catch (err) {
    console.error("GET /transactions error:", err);
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
