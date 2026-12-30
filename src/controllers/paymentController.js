const Stripe = require("stripe");
const User = require("../../models/User");
const Artwork = require("../../models/Artwork");
const Transaction = require("../../models/Transaction");
const sendDummyEmail = require("../utils/sendDummyEmail");

const stripe = process.env.STRIPE_SECRET_KEY
  ? new Stripe(process.env.STRIPE_SECRET_KEY)
  : null;

const TIER_LIMITS = {
  free: 3,
  pro: 9,
  premium: Infinity,
};

const SUBSCRIPTION_PRICES = {
  pro: { amount: 9.99, unitAmount: 999, label: "ArtHub Pro Subscription" },
  premium: { amount: 19.99, unitAmount: 1999, label: "ArtHub Premium Subscription" },
};

const getClientUrl = () =>
  (process.env.CLIENT_URL || "http://localhost:3000").replace(/\/+$/, "");

// POST /api/payments/checkout-subscription
exports.createSubscriptionCheckout = async (req, res) => {
  try {
    if (!stripe) {
      return res.status(500).json({ message: "Stripe is not configured on server" });
    }

    const { tier } = req.body;
    const plan = SUBSCRIPTION_PRICES[tier];
    if (!plan) {
      return res.status(400).json({ message: "Invalid tier. Choose pro or premium." });
    }

    const clientUrl = getClientUrl();
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],
      customer_email: req.user.email,
      line_items: [
        {
          price_data: {
            currency: "usd",
            product_data: { name: plan.label },
            unit_amount: plan.unitAmount,
          },
          quantity: 1,
        },
      ],
      metadata: {
        kind: "subscription",
        userId: String(req.user._id),
        tier,
      },
      success_url: `${clientUrl}/dashboard/user?payment=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${clientUrl}/dashboard/user?payment=cancelled`,
    });

    await Transaction.create({
      type: "subscription",
      userId: req.user._id,
      subscriptionTier: tier,
      amount: plan.amount,
      stripeSessionId: session.id,
      status: "pending",
    });

    return res.json({ url: session.url, sessionId: session.id });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

// POST /api/payments/checkout-artwork
exports.createArtworkCheckout = async (req, res) => {
  try {
    if (!stripe) {
      return res.status(500).json({ message: "Stripe is not configured on server" });
    }

    const { artworkId } = req.body;
    const artwork = await Artwork.findById(artworkId).populate("artist", "name email");
    if (!artwork) {
      return res.status(404).json({ message: "Artwork not found" });
    }

    if (artwork.status !== "available") {
      return res.status(400).json({ message: "This artwork is no longer available" });
    }

    const artistId = artwork.artist?._id || artwork.artist;
    if (String(artistId) === String(req.user._id)) {
      return res.status(403).json({ message: "Artists cannot purchase their own artwork" });
    }

    const buyer = await User.findById(req.user._id);
    const tier = buyer.subscriptionTier || "free";
    const maxAllowed = TIER_LIMITS[tier] ?? 3;

    const completedPurchases = await Transaction.countDocuments({
      userId: buyer._id,
      type: "purchase",
      status: "completed",
    });

    if (completedPurchases >= maxAllowed) {
      return res.status(403).json({
        message: `Purchase limit reached for ${tier.toUpperCase()} tier (${maxAllowed} max). Upgrade your plan to buy more.`,
      });
    }

    const unitAmount = Math.round(Number(artwork.price) * 100);
    const clientUrl = getClientUrl();

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],
      customer_email: buyer.email,
      line_items: [
        {
          price_data: {
            currency: "usd",
            product_data: {
              name: artwork.title,
              images: artwork.imageUrl ? [artwork.imageUrl] : [],
            },
            unit_amount: unitAmount,
          },
          quantity: 1,
        },
      ],
      metadata: {
        kind: "purchase",
        userId: String(buyer._id),
        artistId: String(artistId),
        artworkId: String(artwork._id),
      },
      success_url: `${clientUrl}/artworks/${artwork._id}?payment=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${clientUrl}/artworks/${artwork._id}?payment=cancelled`,
    });

    await Transaction.create({
      type: "purchase",
      userId: buyer._id,
      artistId,
      artworkId: artwork._id,
      amount: Number(artwork.price),
      stripeSessionId: session.id,
      status: "pending",
    });

    return res.json({ url: session.url, sessionId: session.id });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

// POST /api/payments/verify-session
exports.verifySession = async (req, res) => {
  try {
    if (!stripe) {
      return res.status(500).json({ message: "Stripe is not configured on server" });
    }

    const { sessionId } = req.body;
    if (!sessionId) {
      return res.status(400).json({ message: "sessionId is required" });
    }

    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.payment_status !== "paid") {
      return res.status(400).json({ message: "Payment not completed yet" });
    }

    const tx = await Transaction.findOne({ stripeSessionId: session.id });
    if (!tx) {
      return res.status(404).json({ message: "Transaction record not found" });
    }

    if (tx.status !== "completed") {
      tx.status = "completed";
      await tx.save();

      if (tx.type === "subscription" && tx.subscriptionTier) {
        await User.findByIdAndUpdate(tx.userId, {
          subscriptionTier: tx.subscriptionTier,
        });
        sendDummyEmail({
          to: session.customer_email || req.user.email,
          subject: "ArtHub Subscription Upgraded",
          text: `Your plan is now ${tx.subscriptionTier.toUpperCase()}.`,
        });
      }

      if (tx.type === "purchase" && tx.artworkId) {
        const art = await Artwork.findByIdAndUpdate(
          tx.artworkId,
          { status: "sold" },
          { new: true }
        );
        await User.findByIdAndUpdate(tx.userId, { $inc: { purchasedCount: 1 } });
        sendDummyEmail({
          to: session.customer_email || req.user.email,
          subject: "ArtHub Purchase Receipt",
          text: `You purchased "${art?.title || "Artwork"}" for $${tx.amount}.`,
        });
      }
    }

    return res.json({ verified: true, transaction: tx });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};
