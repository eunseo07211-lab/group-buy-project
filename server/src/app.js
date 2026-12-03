const express = require('express');
const cors = require('cors');
const authRoutes = require('./routes/auth');
const groupBuyRoutes = require('./routes/groupBuys');
const participationRoutes = require('./routes/participations');

const app = express();

app.use(cors());
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.use('/api/auth', authRoutes);
app.use('/api/group-buys', groupBuyRoutes);
app.use('/api/participations', participationRoutes);

// 공통 에러 핸들러
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ message: '서버 내부 오류가 발생했습니다.' });
});

module.exports = app;