function sendDummyEmail({ to, subject, text }) {
  console.log("[ArtHub Dummy Mailer]", {
    to,
    subject,
    text,
    sentAt: new Date().toISOString(),
  });
}

module.exports = sendDummyEmail;
