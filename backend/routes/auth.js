const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { rateLimit } = require('express-rate-limit');
const User = require('../models/User');

const router = express.Router();

// OTP configuration
const OTP_EXPIRY = 5 * 60 * 1000;
const RESEND_DELAY = 60 * 1000;
const MAX_ATTEMPTS = 5;

// Temporary OTP storage
const pending = new Map();

// Remove expired OTPs
setInterval(() => {
  for (const [email, entry] of pending) {
    if (entry.expires <= Date.now()) {
      pending.delete(email);
    }
  }
}, 60000).unref();

// Normalize email
const normalize = (value) =>
  typeof value === 'string'
    ? value.trim().toLowerCase()
    : '';

// Validate email
const validEmail = (email) =>
  email.length <= 254 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

// Hash OTP
const digest = (email, otp) =>
  crypto
    .createHmac('sha256', process.env.JWT_SECRET)
    .update(email + ':' + otp)
    .digest('hex');

// Send OTP rate limiter
const sendLimit = rateLimit({
  windowMs: 15 * 60000,
  limit: 10,
  message: {
    message: 'Too many requests. Try later.'
  }
});

// Verify OTP rate limiter
const verifyLimit = rateLimit({
  windowMs: 15 * 60000,
  limit: 30,
  message: {
    message: 'Too many attempts. Try later.'
  }
});

// ==========================================
// SEND OTP USING BREVO REST API
// ==========================================

router.post('/send-otp', sendLimit, async (req, res) => {
  const email = normalize(req.body?.email);

  // Validate email
  if (!validEmail(email)) {
    return res.status(400).json({
      message: 'Enter a valid email.'
    });
  }

  // Validate Brevo configuration
  const apiKey = process.env.BREVO_API_KEY?.trim();
  const senderEmail = process.env.BREVO_SENDER_EMAIL?.trim();
  const senderName =
    process.env.BREVO_SENDER_NAME?.trim() || 'QR Scanner';

  if (!apiKey || !senderEmail) {
    console.error(
      'Brevo configuration missing:',
      {
        apiKeyConfigured: Boolean(apiKey),
        senderEmailConfigured: Boolean(senderEmail)
      }
    );

    return res.status(500).json({
      message: 'Email service is not configured.'
    });
  }

  if (!validEmail(senderEmail)) {
    console.error('Invalid Brevo sender email.');

    return res.status(500).json({
      message: 'Email service configuration is invalid.'
    });
  }

  // Resend cooldown
  const old = pending.get(email);

  if (old && Date.now() - old.sent < RESEND_DELAY) {
    return res.status(429).json({
      message: 'Wait 60 seconds before resending.'
    });
  }

  // Prevent excessive memory usage
  if (pending.size >= 10000) {
    return res.status(503).json({
      message: 'Try again later.'
    });
  }

  // Generate secure six-digit OTP
  const otp = String(
    crypto.randomInt(100000, 1000000)
  );

  const entry = {
    hash: digest(email, otp),
    sent: Date.now(),
    expires: Date.now() + OTP_EXPIRY,
    attempts: 0
  };

  pending.set(email, entry);

  try {
    console.log('Sending OTP through Brevo...');

    const response = await fetch(
      'https://api.brevo.com/v3/smtp/email',
      {
        method: 'POST',

        headers: {
          'api-key': apiKey,
          'Content-Type': 'application/json',
          accept: 'application/json'
        },

        body: JSON.stringify({
          sender: {
            name: senderName,
            email: senderEmail
          },

          to: [
            {
              email: email
            }
          ],

          subject: 'QR Scanner - Email Verification',

          textContent:
            `Your verification OTP is ${otp}. ` +
            'This OTP is valid for 5 minutes.',

          htmlContent: `
            <div style="
              font-family: Arial, sans-serif;
              max-width: 500px;
              margin: auto;
              padding: 30px;
              border: 1px solid #e5e7eb;
              border-radius: 12px;
            ">
              <h2 style="color: #111827;">
                Email Verification
              </h2>

              <p>
                Use the following OTP to verify your
                email and access product details.
              </p>

              <div style="
                font-size: 32px;
                font-weight: bold;
                letter-spacing: 8px;
                text-align: center;
                background: #f3f4f6;
                padding: 20px;
                border-radius: 8px;
                margin: 25px 0;
              ">
                ${otp}
              </div>

              <p>This OTP is valid for 5 minutes.</p>

              <p style="color: #6b7280;">
                If you did not request this OTP,
                please ignore this email.
              </p>

              <hr />

              <p style="color: #6b7280;">
                QR Scanner - Product Verification
              </p>
            </div>
          `
        }),

        signal: AbortSignal.timeout(15000)
      }
    );

    // Read Brevo response
    const responseText = await response.text();

    let responseData;

    try {
      responseData = JSON.parse(responseText);
    } catch {
      responseData = null;
    }

    // Handle Brevo API errors
    if (!response.ok) {
      console.error('========== BREVO API ERROR ==========');
      console.error('HTTP Status:', response.status);
      console.error('Error Code:', responseData?.code);
      console.error('Error Message:', responseData?.message);
      console.error('=====================================');

      throw new Error(
        `Brevo HTTP ${response.status}`
      );
    }

    console.log('Brevo accepted OTP email.');
    console.log('Message ID:', responseData?.messageId);

    return res.status(200).json({
      message: 'OTP sent to your email.'
    });

  } catch (err) {
    // Remove OTP if email sending fails
    if (pending.get(email) === entry) {
      pending.delete(email);
    }

    console.error('========== OTP SEND FAILED ==========');
    console.error('Error Name:', err.name);
    console.error('Error Message:', err.message);

    if (err.cause) {
      console.error('Network Error:', err.cause.message);
      console.error('Network Code:', err.cause.code);
    }

    console.error('=====================================');

    return res.status(502).json({
      message: 'Could not send OTP. Please try again.'
    });
  }
});

// ==========================================
// VERIFY OTP
// ==========================================

router.post('/verify-otp', verifyLimit, async (req, res) => {
  const email = normalize(req.body?.email);
  const otp = req.body?.otp;

  if (!validEmail(email)) {
    return res.status(400).json({
      message: 'Enter a valid email.'
    });
  }

  const entry = pending.get(email);

  // Check OTP expiry
  if (!entry || entry.expires <= Date.now()) {
    pending.delete(email);

    return res.status(400).json({
      message: 'OTP expired. Request a new one.'
    });
  }

  // Validate OTP format
  if (
    typeof otp !== 'string' ||
    !/^\d{6}$/.test(otp)
  ) {
    return res.status(400).json({
      message: 'Enter a six-digit OTP.'
    });
  }

  entry.attempts++;

  // Compare OTP securely
  const isCorrect = crypto.timingSafeEqual(
    Buffer.from(entry.hash),
    Buffer.from(digest(email, otp))
  );

  if (!isCorrect) {
    if (entry.attempts >= MAX_ATTEMPTS) {
      pending.delete(email);

      return res.status(400).json({
        message: 'Too many incorrect attempts. Request a new OTP.'
      });
    }

    return res.status(400).json({
      message: 'Incorrect OTP.'
    });
  }

  // Remove OTP after successful verification
  pending.delete(email);

  try {
    // Save verified user in MongoDB
    const user = await User.findOneAndUpdate(
      { email },
      {
        $set: {
          isVerified: true,
          verifiedAt: new Date()
        }
      },
      {
        upsert: true,
        new: true,
        setDefaultsOnInsert: true
      }
    );

    // Generate JWT token
    const token = jwt.sign(
      {
        sub: String(user._id)
      },
      process.env.JWT_SECRET,
      {
        expiresIn: '30d',
        algorithm: 'HS256'
      }
    );

    console.log('User verified successfully.');

    return res.status(200).json({
      token,
      message: 'Email verified.'
    });

  } catch (err) {
    console.error(
      'User verification error:',
      err.message
    );

    return res.status(500).json({
      message: 'Verification failed. Request a new OTP.'
    });
  }
});

module.exports = router;