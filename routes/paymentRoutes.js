const express = require("express");
const router = express.Router();
const { verifyToken } = require("../src/middleware/auth");
const {
  createSubscriptionCheckout,
  createArtworkCheckout,
  verifySession,
} = require("../src/controllers/paymentController");

router.post("/checkout-subscription", verifyToken, createSubscriptionCheckout);
router.post("/checkout-artwork", verifyToken, createArtworkCheckout);
router.post("/verify-session", verifyToken, verifySession);

module.exports = router;
