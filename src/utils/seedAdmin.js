const bcrypt = require("bcryptjs");
const User = require("../../models/User");


const seedAdmin = async () => {
  try {
    const exists = await User.findOne({ email: "admin@arthub.com" });
    if (exists) return;

    const hashedPassword = await bcrypt.hash("Admin@123", 10);
    await User.create({
      name: "Admin",
      email: "admin@arthub.com",
      password: hashedPassword,
      role: "admin",
      subscriptionTier: "premium",
    });
    console.log("Admin user seeded: admin@arthub.com");
  } catch (err) {
    console.error("Admin seed failed:", err.message);
  }
};

module.exports = seedAdmin;
