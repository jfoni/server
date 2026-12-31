const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
require("dotenv").config();

const authRoutes = require("./routes/authRoutes");
const artworkRoutes = require("./routes/artworkRoutes");
const paymentRoutes = require("./routes/paymentRoutes");
const commentRoutes = require("./routes/commentRoutes");
const adminRoutes = require("./routes/adminRoutes");
const seedAdmin = require("./src/utils/seedAdmin");

const app = express();
const PORT = process.env.PORT || 5000;

// CORS configuration (Works for both Localhost & Vercel)
const allowedOrigins = [
  "http://localhost:3000",
  "https://client-5hx3.vercel.app",
  "https://client-dnsx.vercel.app",
  process.env.CLIENT_URL,
].filter(Boolean);

app.use(
  cors({
    origin: function (origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else if (process.env.NODE_ENV !== "production") {
        callback(null, true);
      } else {
        callback(new Error("Not allowed by CORS"));
      }
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

app.use(express.json());

// MongoDB Connection + One-time Admin Seed
let isConnected = false;
let adminSeeded = false;

const connectDB = async () => {
  if (isConnected && mongoose.connection.readyState === 1) return;
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    isConnected = true;
    console.log("MongoDB connected successfully!");

    if (!adminSeeded) {
      adminSeeded = true;
      await seedAdmin();
    }
  } catch (error) {
    console.error("MongoDB connection error:", error.message);
  }
};

app.use(async (req, res, next) => {
  await connectDB();
  next();
});

// Root Route
app.get("/", (req, res) => {
  res.json({
    status: "ok",
    message: "ArtHub API Server is running smoothly!",
  });
});

// Auth, Artwork, Payment, Comment & Admin Routes
app.use("/api/auth", authRoutes);
app.use("/api/artworks", artworkRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/comments", commentRoutes);
app.use("/api/admin", adminRoutes);

// For Local Development
if (process.env.NODE_ENV !== "production") {
  connectDB().then(() => {
    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  });
}

// Export for Vercel
module.exports = app;
