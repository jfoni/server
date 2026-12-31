const express = require("express");
const router = express.Router();
const {
  register,
  login,
  googleAuth,
  logout,
  getMe,
  updateProfile,
  changePassword,
} = require("../src/controllers/authController");
const { verifyToken } = require("../src/middleware/auth");

router.post("/register", register);
router.post("/login", login);
router.post("/google", googleAuth);
router.post("/logout", logout);
router.get("/me", verifyToken, getMe);
router.patch("/profile", verifyToken, updateProfile);
router.patch("/password", verifyToken, changePassword);

module.exports = router;
