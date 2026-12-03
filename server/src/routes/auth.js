const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// 회원가입
router.post('/register', async (req, res, next) => {
  try {
    const { email, password, nickname } = req.body;
    if (!email || !password || !nickname) {
      return res.status(400).json({ message: '이메일, 비밀번호, 닉네임을 모두 입력하세요.' });
    }
    if (password.length < 4) {
      return res.status(400).json({ message: '비밀번호는 4자 이상이어야 합니다.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const result = await pool.query(
      `INSERT INTO users (email, password_hash, nickname)
       VALUES ($1, $2, $3)
       RETURNING id, email, nickname, role, created_at`,
      [email.trim(), passwordHash, nickname.trim()]
    );

    res.status(201).json({ user: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ message: '이미 가입된 이메일입니다.' });
    }
    next(err);
  }
});

// 로그인
router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: '이메일과 비밀번호를 입력하세요.' });
    }

    const result = await pool.query('SELECT * FROM users WHERE email = $1', [email.trim()]);
    const user = result.rows[0];
    if (!user) {
      return res.status(401).json({ message: '이메일 또는 비밀번호가 올바르지 않습니다.' });
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({ message: '이메일 또는 비밀번호가 올바르지 않습니다.' });
    }

    const payload = {
      id: user.id,
      email: user.email,
      nickname: user.nickname,
      role: user.role,
    };
    const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '24h' });

    res.json({ token, user: payload });
  } catch (err) {
    next(err);
  }
});

// 현재 로그인한 사용자 정보
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

module.exports = router;