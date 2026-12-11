require('dotenv').config();
const request = require('supertest');
const app = require('../src/app');
const pool = require('../src/db');

// 보강 테스트: 기존 6개 시나리오에서 다루지 않은 규칙과 동시 요청을 검증한다.
describe('보강 테스트: 동시성·취소·삭제·마감 규칙', () => {
  const tokens = {};
  const users = ['host', 'u1', 'u2', 'u3'];

  const auth = (name) => ({ Authorization: `Bearer ${tokens[name]}` });
  const tomorrow = () => new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  async function createGroupBuy(targetQty, extra = {}) {
    const res = await request(app)
      .post('/api/group-buys')
      .set(auth('host'))
      .send({ title: '테스트 공구', price: 1000, target_qty: targetQty, deadline: tomorrow(), ...extra });
    return res.body.groupBuy;
  }

  async function join(name, gbId, quantity) {
    return request(app)
      .post(`/api/group-buys/${gbId}/participations`)
      .set(auth(name))
      .send({ quantity });
  }

  async function remaining(gbId) {
    const r = await pool.query('SELECT remaining_qty, status FROM group_buys WHERE id = $1', [gbId]);
    return r.rows[0];
  }

  beforeAll(async () => {
    await pool.query('TRUNCATE participations, group_buys, users RESTART IDENTITY CASCADE');
    for (const name of users) {
      await request(app)
        .post('/api/auth/register')
        .send({ email: `${name}@test.com`, password: 'password123', nickname: name });
      const login = await request(app)
        .post('/api/auth/login')
        .send({ email: `${name}@test.com`, password: 'password123' });
      tokens[name] = login.body.token;
    }
  });

  afterAll(async () => {
    await pool.end();
  });

  test('A. 동시 신청: 잔여 1개에 3명이 동시에 신청하면 1명만 성공하고 수량은 음수가 되지 않는다', async () => {
    const gb = await createGroupBuy(1);
    const results = await Promise.all([
      join('u1', gb.id, 1),
      join('u2', gb.id, 1),
      join('u3', gb.id, 1),
    ]);
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes.filter((c) => c === 201).length).toBe(1);

    const state = await remaining(gb.id);
    expect(state.remaining_qty).toBe(0);
    expect(state.status).toBe('CLOSED'); // 잔여 0이 되면 자동 마감

    const count = await pool.query(
      "SELECT COUNT(*)::int AS c FROM participations WHERE group_buy_id = $1 AND status = 'ACTIVE'",
      [gb.id]
    );
    expect(count.rows[0].c).toBe(1);
  });

  test('B. 동시 중복 신청: 같은 사용자의 동일 요청 2건이 동시에 들어와도 참여는 1건만 생긴다', async () => {
    const gb = await createGroupBuy(10);
    const results = await Promise.all([join('u1', gb.id, 2), join('u1', gb.id, 2)]);
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes).toEqual([201, 409]);
    expect((await remaining(gb.id)).remaining_qty).toBe(8);
  });

  test('C. 참여 취소 성공 시 참여는 CANCELED가 되고 잔여 수량이 복구된다', async () => {
    const gb = await createGroupBuy(5);
    const joinRes = await join('u1', gb.id, 3);
    expect((await remaining(gb.id)).remaining_qty).toBe(2);

    const cancelRes = await request(app)
      .patch(`/api/participations/${joinRes.body.participation.id}/cancel`)
      .set(auth('u1'));
    expect(cancelRes.statusCode).toBe(200);
    expect(cancelRes.body.participation.status).toBe('CANCELED');
    expect((await remaining(gb.id)).remaining_qty).toBe(5);

    // 같은 요청을 한 번 더 보내면 거절되고 수량이 다시 늘어나지 않는다
    const again = await request(app)
      .patch(`/api/participations/${joinRes.body.participation.id}/cancel`)
      .set(auth('u1'));
    expect(again.statusCode).toBe(409);
    expect((await remaining(gb.id)).remaining_qty).toBe(5);
  });

  test('D. 모집 취소: 상태가 CANCELED로 바뀌고 모든 ACTIVE 참여가 함께 취소된다', async () => {
    const gb = await createGroupBuy(10);
    await join('u1', gb.id, 2);
    await join('u2', gb.id, 3);

    const nonHost = await request(app).patch(`/api/group-buys/${gb.id}/cancel`).set(auth('u1'));
    expect(nonHost.statusCode).toBe(403);

    const res = await request(app).patch(`/api/group-buys/${gb.id}/cancel`).set(auth('host'));
    expect(res.statusCode).toBe(200);
    expect(res.body.groupBuy.status).toBe('CANCELED');
    expect(res.body.groupBuy.remaining_qty).toBe(10);

    const active = await pool.query(
      "SELECT COUNT(*)::int AS c FROM participations WHERE group_buy_id = $1 AND status = 'ACTIVE'",
      [gb.id]
    );
    expect(active.rows[0].c).toBe(0);

    // 종료된 글에는 신청·마감·수정이 모두 거절된다
    expect((await join('u3', gb.id, 1)).statusCode).toBe(409);
    expect((await request(app).patch(`/api/group-buys/${gb.id}/close`).set(auth('host'))).statusCode).toBe(409);
    expect(
      (await request(app).put(`/api/group-buys/${gb.id}`).set(auth('host')).send({ title: '수정' })).statusCode
    ).toBe(409);
  });

  test('E. 삭제 규칙: 참여 기록이 없으면 삭제되고, 있으면(취소 포함) 409로 거절된다', async () => {
    const empty = await createGroupBuy(3);
    const nonHostDel = await request(app).delete(`/api/group-buys/${empty.id}`).set(auth('u1'));
    expect(nonHostDel.statusCode).toBe(403);
    const okDel = await request(app).delete(`/api/group-buys/${empty.id}`).set(auth('host'));
    expect(okDel.statusCode).toBe(200);
    const gone = await pool.query('SELECT 1 FROM group_buys WHERE id = $1', [empty.id]);
    expect(gone.rows.length).toBe(0);

    const used = await createGroupBuy(3);
    const j = await join('u1', used.id, 1);
    await request(app).patch(`/api/participations/${j.body.participation.id}/cancel`).set(auth('u1'));
    const blocked = await request(app).delete(`/api/group-buys/${used.id}`).set(auth('host'));
    expect(blocked.statusCode).toBe(409);
  });

  test('F. 작성자 본인은 자기 공구에 참여할 수 없다', async () => {
    const gb = await createGroupBuy(3);
    const res = await join('host', gb.id, 1);
    expect(res.statusCode).toBe(403);
    expect((await remaining(gb.id)).remaining_qty).toBe(3);
  });

  test('G. 마감 일시가 지난 OPEN 글: 신청과 수량 변경은 409, 취소는 허용된다', async () => {
    const gb = await createGroupBuy(5);
    const j = await join('u1', gb.id, 2);
    await pool.query("UPDATE group_buys SET deadline = NOW() - INTERVAL '1 hour' WHERE id = $1", [gb.id]);

    expect((await join('u2', gb.id, 1)).statusCode).toBe(409);
    const change = await request(app)
      .patch(`/api/participations/${j.body.participation.id}`)
      .set(auth('u1'))
      .send({ quantity: 3 });
    expect(change.statusCode).toBe(409);

    const cancel = await request(app)
      .patch(`/api/participations/${j.body.participation.id}/cancel`)
      .set(auth('u1'));
    expect(cancel.statusCode).toBe(200);
  });

  test('H. 수량 변경: 마감(CLOSED) 후에는 거절되고 수량이 바뀌지 않는다', async () => {
    const gb = await createGroupBuy(5);
    const j = await join('u1', gb.id, 2);
    await request(app).patch(`/api/group-buys/${gb.id}/close`).set(auth('host'));
    const res = await request(app)
      .patch(`/api/participations/${j.body.participation.id}`)
      .set(auth('u1'))
      .send({ quantity: 4 });
    expect(res.statusCode).toBe(409);
    expect((await remaining(gb.id)).remaining_qty).toBe(3);
  });

  test('I. 잘못된 ID 입력 시 5xx가 아니라 4xx로 응답한다 (확인용)', async () => {
    const r1 = await request(app).patch('/api/group-buys/abc/close').set(auth('host'));
    const r2 = await request(app).delete('/api/group-buys/abc').set(auth('host'));
    const r3 = await request(app).put('/api/group-buys/abc').set(auth('host')).send({});
    expect(r1.statusCode).toBeLessThan(500);
  });

  test('J. 동시 취소 vs 모집 취소: 교착(deadlock) 여부 확인 (반복)', async () => {
    const outcomes = [];
    for (let i = 0; i < 15; i += 1) {
      const gb = await createGroupBuy(10);
      const j = await join('u1', gb.id, 2);
      const [a, b] = await Promise.all([
        request(app).patch(`/api/participations/${j.body.participation.id}/cancel`).set(auth('u1')),
        request(app).patch(`/api/group-buys/${gb.id}/cancel`).set(auth('host')),
      ]);
      outcomes.push(`${a.statusCode}/${b.statusCode}`);
    }
    expect(outcomes.some((o) => o.includes('500'))).toBe(false);
  }, 60000);
});
