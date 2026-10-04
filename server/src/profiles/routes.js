const express = require('express');
const multer = require('multer');
const path = require('path');
const db = require('../db');

const router = express.Router();

// Profile photos are saved in server/uploads for now
const storage = multer.diskStorage({
  destination: path.join(__dirname, '..', '..', 'uploads'),
  // Names each photo profile-<timestamp>.<ext>
  filename: (req, file, cb) => {
    cb(null, `profile-${Date.now()}${path.extname(file.originalname)}`);
  },
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } }); // 5 MB max

// POST /profiles: creates or updates a user's profile
router.post('/', upload.single('photo'), async (req, res) => {
  const { userId, fullName, pronouns, year, major, bio, interests } = req.body || {};

  if (!userId || !fullName || !req.file) {
    return res.status(400).json({ error: 'Name and profile photo are required' });
  }
  if (bio && bio.length > 160) {
    return res.status(400).json({ error: 'Bio must be 160 characters or less' });
  }

  const photoUrl = `/uploads/${req.file.filename}`;

  try {
    const result = await db.query(
      `INSERT INTO profiles (user_id, full_name, photo_url, pronouns, year, major, bio, interests)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (user_id) DO UPDATE SET
         full_name = $2, photo_url = $3, pronouns = $4, year = $5,
         major = $6, bio = $7, interests = $8, updated_at = NOW()
       RETURNING *`,
      [userId, fullName, photoUrl, pronouns, year, major, bio, JSON.parse(interests || '[]')]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not save profile' });
  }
});

// GET /profiles/:userId: returns a user's profile
router.get('/:userId', async (req, res) => {
  try {
    const result = await db.query('SELECT * FROM profiles WHERE user_id = $1', [
      req.params.userId,
    ]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Profile not found' });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not load profile' });
  }
});

module.exports = router;
