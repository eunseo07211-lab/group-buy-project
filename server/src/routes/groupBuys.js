const express = require('express');
const pool = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// :id 경로 파라미터는 양의 정수만 허용한다 (잘못된 값이 DB까지 내려가 500이 되는 것을 막음)
router.param('id', (req, res, next, value) => {
  if (!/^\d+$/.test(value)) {
    return res.status(400).json({ message: '올바른 모집글 ID가 아닙니다.' });
  }
  next();
});

// 1. 공동구매 목록 조회 (상태 필터 가능: ?status=OPEN)
router.get('/', async (req, res, next) => {
  try {
    const { status } = req.query;
    const params = [];
    let whereClause = '';

    if (status && ['OPEN', 'CLOSED', 'COMPLETED', 'CANCELED'].includes(status)) {
      params.push(status);
      whereClause = 'WHERE gb.status = $1';
    }

    const result = await pool.query(
      `SELECT gb.*, u.nickname AS host_nickname
       FROM group_buys gb
       JOIN users u ON gb.host_id = u.id
       ${whereClause}
       ORDER BY gb.created_at DESC`,
      params
    );

    res.json({ groupBuys: result.rows });
  } catch (err) {
    next(err);
  }
});

// 2. 공동구매 상세 조회 (참여자 목록 포함)
router.get('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ message: '올바른 모집글 ID가 아닙니다.' });
    }

    const gbResult = await pool.query(
      `SELECT gb.*, u.nickname AS host_nickname
       FROM group_buys gb
       JOIN users u ON gb.host_id = u.id
       WHERE gb.id = $1`,
      [id]
    );

    if (gbResult.rows.length === 0) {
      return res.status(404).json({ message: '공동구매 모집글을 찾을 수 없습니다.' });
    }

    const partResult = await pool.query(
      `SELECT p.id, p.user_id, u.nickname, p.quantity, p.status, p.created_at
       FROM participations p
       JOIN users u ON p.user_id = u.id
       WHERE p.group_buy_id = $1
       ORDER BY p.created_at ASC`,
      [id]
    );

    res.json({
      groupBuy: gbResult.rows[0],
      participations: partResult.rows,
    });
  } catch (err) {
    next(err);
  }
});

// 3. 공동구매 모집글 등록
router.post('/', requireAuth, async (req, res, next) => {
  try {
    const { title, description, price, target_qty, deadline } = req.body;

    if (!title || price === undefined || target_qty === undefined || !deadline) {
      return res.status(400).json({ message: '제목, 가격, 목표 수량, 마감일시는 필수입니다.' });
    }
    if (!Number.isInteger(Number(price)) || Number(price) < 0) {
      return res.status(400).json({ message: '가격은 0 이상의 정수여야 합니다.' });
    }
    if (!Number.isInteger(Number(target_qty)) || Number(target_qty) < 1) {
      return res.status(400).json({ message: '목표 수량은 1 이상의 정수여야 합니다.' });
    }
    const deadlineDate = new Date(deadline);
    if (Number.isNaN(deadlineDate.getTime()) || deadlineDate <= new Date()) {
      return res.status(400).json({ message: '마감일시는 현재 시각 이후여야 합니다.' });
    }

    const result = await pool.query(
      `INSERT INTO group_buys (host_id, title, description, price, target_qty, remaining_qty, deadline)
       VALUES ($1, $2, $3, $4, $5, $5, $6)
       RETURNING *`,
      [req.user.id, title.trim(), description || '', Number(price), Number(target_qty), deadlineDate]
    );

    res.status(201).json({ groupBuy: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

// 4. 공동구매 모집글 수정 (진행자 본인 + OPEN 상태만 가능)
router.put('/:id', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { title, description, deadline } = req.body;

    const existing = await pool.query('SELECT * FROM group_buys WHERE id = $1', [id]);
    const gb = existing.rows[0];
    if (!gb) {
      return res.status(404).json({ message: '공동구매 모집글을 찾을 수 없습니다.' });
    }
    if (gb.host_id !== req.user.id) {
      return res.status(403).json({ message: '진행자 본인만 수정할 수 있습니다.' });
    }
    if (gb.status !== 'OPEN') {
      return res.status(409).json({ message: '모집 중(OPEN) 상태에서만 수정할 수 있습니다.' });
    }

    const nextDeadline = deadline ? new Date(deadline) : gb.deadline;
    if (deadline && (Number.isNaN(nextDeadline.getTime()) || nextDeadline <= new Date())) {
      return res.status(400).json({ message: '마감일시는 현재 시각 이후여야 합니다.' });
    }

    const result = await pool.query(
      `UPDATE group_buys
       SET title = $1, description = $2, deadline = $3
       WHERE id = $4
       RETURNING *`,
      [title ? title.trim() : gb.title, description ?? gb.description, nextDeadline, id]
    );

    res.json({ groupBuy: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

// 5. 공동구매 삭제 (참여 이력이 전혀 없을 때만 삭제, 있으면 취소 처리 안내)
router.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existing = await pool.query('SELECT * FROM group_buys WHERE id = $1', [id]);
    const gb = existing.rows[0];

    if (!gb) {
      return res.status(404).json({ message: '공동구매 모집글을 찾을 수 없습니다.' });
    }
    if (gb.host_id !== req.user.id) {
      return res.status(403).json({ message: '진행자 본인만 삭제할 수 있습니다.' });
    }

    const partCount = await pool.query(
      'SELECT COUNT(*)::int AS cnt FROM participations WHERE group_buy_id = $1',
      [id]
    );
    if (partCount.rows[0].cnt > 0) {
      return res.status(409).json({
        message: '참여 기록이 존재하는 모집글은 삭제할 수 없습니다. 모집 취소(CANCELED) 기능을 이용하세요.',
      });
    }

    await pool.query('DELETE FROM group_buys WHERE id = $1', [id]);
    res.json({ message: '모집글이 삭제되었습니다.' });
  } catch (err) {
    next(err);
  }
});

// 6. 공동구매 참여 신청 (핵심 트랜잭션: 행 잠금 + 중복 방지 + 잔여 수량 차감)
router.post('/:id/participations', requireAuth, async (req, res, next) => {
  const groupBuyId = Number(req.params.id);
  const quantity = Number(req.body.quantity);

  if (!Number.isInteger(groupBuyId)) {
    return res.status(400).json({ message: '올바른 모집글 ID가 아닙니다.' });
  }
  if (!Number.isInteger(quantity) || quantity < 1) {
    return res.status(400).json({ message: '참여 수량은 1 이상의 정수여야 합니다.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 동시 요청 방지를 위해 해당 모집글 행 잠금 (FOR UPDATE)
    const gbResult = await client.query(
      'SELECT * FROM group_buys WHERE id = $1 FOR UPDATE',
      [groupBuyId]
    );
    const gb = gbResult.rows[0];

    if (!gb) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: '공동구매 모집글을 찾을 수 없습니다.' });
    }
    if (gb.host_id === req.user.id) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: '본인이 등록한 공동구매에는 참여할 수 없습니다.' });
    }
    if (gb.status !== 'OPEN') {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: '모집 중(OPEN) 상태가 아니어서 참여할 수 없습니다.' });
    }
    if (new Date(gb.deadline) <= new Date()) {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: '마감 기한이 지난 공동구매입니다.' });
    }
    if (quantity > gb.remaining_qty) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        message: `잔여 수량(${gb.remaining_qty}개)을 초과하여 신청할 수 없습니다.`,
      });
    }

    // 참여 레코드 생성 (동일 모집글 ACTIVE 중복 시 DB 유니크 제약 23505 발생)
    const partResult = await client.query(
      `INSERT INTO participations (group_buy_id, user_id, quantity, status)
       VALUES ($1, $2, $3, 'ACTIVE')
       RETURNING *`,
      [groupBuyId, req.user.id, quantity]
    );

    // 잔여 수량 차감 (0이 되면 자동으로 CLOSED 전환)
    const nextRemaining = gb.remaining_qty - quantity;
    const nextStatus = nextRemaining === 0 ? 'CLOSED' : 'OPEN';

    const updatedGb = await client.query(
      `UPDATE group_buys
       SET remaining_qty = $1, status = $2
       WHERE id = $3
       RETURNING *`,
      [nextRemaining, nextStatus, groupBuyId]
    );

    await client.query('COMMIT');
    res.status(201).json({
      participation: partResult.rows[0],
      groupBuy: updatedGb.rows[0],
    });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') {
      return res.status(409).json({ message: '이미 참여 중인 공동구매입니다.' });
    }
    next(err);
  } finally {
    client.release();
  }
});

// 7. 모집 마감 (OPEN -> CLOSED, 진행자 본인만)
router.patch('/:id/close', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existing = await pool.query('SELECT * FROM group_buys WHERE id = $1', [id]);
    const gb = existing.rows[0];

    if (!gb) {
      return res.status(404).json({ message: '공동구매 모집글을 찾을 수 없습니다.' });
    }
    if (gb.host_id !== req.user.id) {
      return res.status(403).json({ message: '진행자 본인만 모집을 마감할 수 있습니다.' });
    }
    if (gb.status !== 'OPEN') {
      return res.status(409).json({ message: '모집 중(OPEN) 상태에서만 마감할 수 있습니다.' });
    }

    const result = await pool.query(
      `UPDATE group_buys SET status = 'CLOSED' WHERE id = $1 RETURNING *`,
      [id]
    );
    res.json({ groupBuy: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

// 8. 거래 완료 (CLOSED -> COMPLETED, 진행자 본인만)
router.patch('/:id/complete', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existing = await pool.query('SELECT * FROM group_buys WHERE id = $1', [id]);
    const gb = existing.rows[0];

    if (!gb) {
      return res.status(404).json({ message: '공동구매 모집글을 찾을 수 없습니다.' });
    }
    if (gb.host_id !== req.user.id) {
      return res.status(403).json({ message: '진행자 본인만 완료 처리할 수 있습니다.' });
    }
    if (gb.status !== 'CLOSED') {
      return res.status(409).json({ message: '모집 마감(CLOSED) 상태에서만 완료 처리할 수 있습니다.' });
    }

    const result = await pool.query(
      `UPDATE group_buys SET status = 'COMPLETED' WHERE id = $1 RETURNING *`,
      [id]
    );
    res.json({ groupBuy: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

// 9. 모집 취소 (OPEN -> CANCELED + 기존 참여자 일괄 취소 트랜잭션)
router.patch('/:id/cancel', requireAuth, async (req, res, next) => {
  const id = Number(req.params.id);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const existing = await client.query('SELECT * FROM group_buys WHERE id = $1 FOR UPDATE', [id]);
    const gb = existing.rows[0];

    if (!gb) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: '공동구매 모집글을 찾을 수 없습니다.' });
    }
    if (gb.host_id !== req.user.id) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: '진행자 본인만 모집을 취소할 수 있습니다.' });
    }
    if (gb.status !== 'OPEN') {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: '모집 중(OPEN) 상태에서만 취소할 수 있습니다.' });
    }

    const updatedGb = await client.query(
      `UPDATE group_buys SET status = 'CANCELED', remaining_qty = target_qty WHERE id = $1 RETURNING *`,
      [id]
    );

    await client.query(
      `UPDATE participations SET status = 'CANCELED' WHERE group_buy_id = $1 AND status = 'ACTIVE'`,
      [id]
    );

    await client.query('COMMIT');
    res.json({ groupBuy: updatedGb.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

module.exports = router;