const express = require('express');
const pool = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// 내 참여 내역 조회
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT p.*, gb.title, gb.price, gb.status AS group_buy_status, gb.deadline
       FROM participations p
       JOIN group_buys gb ON p.group_buy_id = gb.id
       WHERE p.user_id = $1
       ORDER BY p.created_at DESC`,
      [req.user.id]
    );
    res.json({ participations: result.rows });
  } catch (err) {
    next(err);
  }
});

// 참여 수량 변경 (트랜잭션: 본인 소유 + OPEN 상태 확인 -> 차액만큼 잔여 수량 자동 조정)
router.patch('/:id', requireAuth, async (req, res, next) => {
  const participationId = Number(req.params.id);
  const newQty = Number(req.body.quantity);

  if (!Number.isInteger(participationId)) {
    return res.status(400).json({ message: '올바른 참여 ID가 아닙니다.' });
  }
  if (!Number.isInteger(newQty) || newQty < 1) {
    return res.status(400).json({ message: '변경할 수량은 1 이상의 정수여야 합니다.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 잠금 순서: group_buys -> participations (모집 취소 API와 같은 순서로 맞춰 교착을 막는다)
    const ownerRow = await client.query(
      'SELECT group_buy_id FROM participations WHERE id = $1',
      [participationId]
    );
    if (ownerRow.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: '참여 내역을 찾을 수 없습니다.' });
    }
    const gbResult = await client.query(
      'SELECT * FROM group_buys WHERE id = $1 FOR UPDATE',
      [ownerRow.rows[0].group_buy_id]
    );
    const gb = gbResult.rows[0];

    const pResult = await client.query(
      'SELECT * FROM participations WHERE id = $1 FOR UPDATE',
      [participationId]
    );
    const participation = pResult.rows[0];

    if (!participation) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: '참여 내역을 찾을 수 없습니다.' });
    }
    if (participation.user_id !== req.user.id) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: '본인의 참여 내역만 수정할 수 있습니다.' });
    }
    if (participation.status !== 'ACTIVE') {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: '취소된 참여 내역은 수량을 변경할 수 없습니다.' });
    }

    if (gb.status !== 'OPEN') {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: '모집 중(OPEN) 상태에서만 수량을 변경할 수 있습니다.' });
    }
    if (new Date(gb.deadline) <= new Date()) {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: '마감 기한이 지난 공동구매입니다.' });
    }

    const diff = newQty - participation.quantity;
    if (diff === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: '기존 신청 수량과 동일합니다.' });
    }
    if (diff > gb.remaining_qty) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        message: `잔여 수량(${gb.remaining_qty}개)이 부족하여 ${newQty}개로 늘릴 수 없습니다.`,
      });
    }

    const updatedPart = await client.query(
      `UPDATE participations SET quantity = $1 WHERE id = $2 RETURNING *`,
      [newQty, participationId]
    );

    const nextRemaining = gb.remaining_qty - diff;
    const nextStatus = nextRemaining === 0 ? 'CLOSED' : 'OPEN';

    const updatedGb = await client.query(
      `UPDATE group_buys SET remaining_qty = $1, status = $2 WHERE id = $3 RETURNING *`,
      [nextRemaining, nextStatus, gb.id]
    );

    await client.query('COMMIT');
    res.json({
      participation: updatedPart.rows[0],
      groupBuy: updatedGb.rows[0],
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// 참여 취소 (트랜잭션: 본인 소유 + OPEN 상태 확인 -> 취소 + 잔여 수량 복구)
router.patch('/:id/cancel', requireAuth, async (req, res, next) => {
  const participationId = Number(req.params.id);
  if (!Number.isInteger(participationId)) {
    return res.status(400).json({ message: '올바른 참여 ID가 아닙니다.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 잠금 순서: group_buys -> participations (모집 취소 API와 같은 순서로 맞춰 교착을 막는다)
    const ownerRow = await client.query(
      'SELECT group_buy_id FROM participations WHERE id = $1',
      [participationId]
    );
    if (ownerRow.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: '참여 내역을 찾을 수 없습니다.' });
    }
    const gbResult = await client.query(
      'SELECT * FROM group_buys WHERE id = $1 FOR UPDATE',
      [ownerRow.rows[0].group_buy_id]
    );
    const gb = gbResult.rows[0];

    const pResult = await client.query(
      'SELECT * FROM participations WHERE id = $1 FOR UPDATE',
      [participationId]
    );
    const participation = pResult.rows[0];

    if (!participation) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: '참여 내역을 찾을 수 없습니다.' });
    }
    if (participation.user_id !== req.user.id) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: '본인의 참여 내역만 취소할 수 있습니다.' });
    }
    if (participation.status !== 'ACTIVE') {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: '이미 취소된 참여 내역입니다.' });
    }

    // 핵심 규칙: 마감(CLOSED) 이후에는 취소 불가
    if (gb.status !== 'OPEN') {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: '모집이 마감되어 참여를 취소할 수 없습니다.' });
    }

    const updatedPart = await client.query(
      `UPDATE participations SET status = 'CANCELED' WHERE id = $1 RETURNING *`,
      [participationId]
    );

    const updatedGb = await client.query(
      `UPDATE group_buys
       SET remaining_qty = remaining_qty + $1
       WHERE id = $2
       RETURNING *`,
      [participation.quantity, gb.id]
    );

    await client.query('COMMIT');
    res.json({
      participation: updatedPart.rows[0],
      groupBuy: updatedGb.rows[0],
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

module.exports = router;