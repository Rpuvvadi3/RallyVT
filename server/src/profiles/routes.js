const express = require('express');
const multer = require('multer');
const path = require('path');
const db = require('../db');
const { requireAuth } = require('../auth/tokens');
const { photoExtension } = require('../uploads');

const router = express.Router();

// Profile photos are saved in server/uploads for now
const storage = multer.diskStorage({
  destination: path.join(__dirname, '..', '..', 'uploads'),
  // Names each photo profile-<timestamp>.<ext>
  filename: (req, file, cb) => {
    cb(null, `profile-${Date.now()}${photoExtension(file)}`);
  },
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } }); // 5 MB max

// Class year from sign up ('2027'...'grad') -> standing for the current school year
// (the school year ends in May: in Oct 2026 the class of 2027 are seniors)
function standingFromClassYear(classYear) {
  if (!classYear) return null;
  if (classYear === 'grad') return 'Graduate';
  const now = new Date();
  const springYear = now.getMonth() >= 7 ? now.getFullYear() + 1 : now.getFullYear();
  return ['Senior', 'Junior', 'Sophomore', 'Freshman'][Number(classYear) - springYear] || null;
}

// GET /profiles/me: the signed-in user's profile for the Edit Profile page. If they haven't saved one yet,
// it's filled in from what they entered at sign up (name, photo, class year).
router.get('/me', requireAuth, async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT u.first_name, u.last_name, u.class_year, u.photo_url AS user_photo, p.*
       FROM users u LEFT JOIN profiles p ON p.user_id = u.id
       WHERE u.id = $1`,
      [req.userId]
    );
    const row = rows[0];
    if (!row) return res.status(404).json({ error: 'Account not found' });
    res.json({
      fullName: row.full_name || [row.first_name, row.last_name].filter(Boolean).join(' '),
      photoUrl: row.photo_url || row.user_photo || null,
      pronouns: row.pronouns || '',
      year: row.year || standingFromClassYear(row.class_year) || '',
      major: row.major || '',
      bio: row.bio || '',
      interests: row.interests || [],
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not load profile' });
  }
});

// POST /profiles: creates or updates the signed-in user's profile (the user comes from the login token).
// A new photo is optional when they already have one (from a saved profile or from sign up).
router.post('/', requireAuth, upload.single('photo'), async (req, res) => {
  const { fullName, pronouns, year, major, bio, interests } = req.body || {};
  const userId = req.userId;

  if (bio && bio.length > 160) {
    return res.status(400).json({ error: 'Bio must be 160 characters or less' });
  }

  try {
    let photoUrl = req.file ? `/uploads/${req.file.filename}` : null;
    if (!photoUrl) {
      const existing = await db.query(
        `SELECT COALESCE(NULLIF(p.photo_url, ''), u.photo_url) AS photo
         FROM users u LEFT JOIN profiles p ON p.user_id = u.id WHERE u.id = $1`,
        [userId]
      );
      photoUrl = existing.rows[0]?.photo || null;
    }
    if (!fullName || !photoUrl) {
      return res.status(400).json({ error: 'Name and profile photo are required' });
    }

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
router.get('/:userId', requireAuth, async (req, res) => {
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
