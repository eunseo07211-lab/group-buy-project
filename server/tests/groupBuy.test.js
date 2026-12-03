require('dotenv').config();
const request = require('supertest');
const app = require('../src/app');
const pool = require('../src/db');

describe('소규모 공동구매 핵심 업무 규칙 및 트랜잭션 자동화 테스트', () => {
  let hostToken;
  let user1Token;
  let user2Token;
  let groupBuyId;
  let participationId;

  // 테스트 전 DB 초기화 및 테스트 계정 3명 생성 (진행자 1, 참여자 2)
  beforeAll(async () => {
    await pool.query('TRUNCATE participations, group_buys, users RESTART IDENTITY CASCADE');

    await request(app).post('/api/auth/register').send({
      email: 'host@test.com',
      password: 'password123',
      nickname: '진행자',
    });
    await request(app).post('/api/auth/register').send({
      email: 'user1@test.com',
      password: 'password123',
      nickname: '참여자1',
    });
    await request(app).post('/api/auth/register').send({
      email: 'user2@test.com',
      password: 'password123',
      nickname: '참여자2',
    });

    const hostLogin = await request(app).post('/api/auth/login').send({
      email: 'host@test.com',
      password: 'password123',
    });
    const user1Login = await request(app).post('/api/auth/login').send({
      email: 'user1@test.com',
      password: 'password123',
    });
    const user2Login = await request(app).post('/api/auth/login').send({
      email: 'user2@test.com',
      password: 'password123',
    });

    hostToken = hostLogin.body.token;
    user1Token = user1Login.body.token;
    user2Token = user2Login.body.token;
  });

  afterAll(async () => {
    await pool.end();
  });

  // 1. 정상 처리: 모집글 등록 및 참여 신청 (잔여 수량 차감 확인)
  test('1. [정상 처리] 모집 등록 후 참여 신청 시 참여 레코드 생성 및 잔여 수량 차감', async () => {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    const createRes = await request(app)
      .post('/api/group-buys')
      .set('Authorization', `Bearer ${hostToken}`)
      .send({
        title: '제주 감귤 5kg 공동구매',
        description: '산지 직송 공동구매입니다.',
        price: 15000,
        target_qty: 10,
        deadline: tomorrow,
      });

    expect(createRes.statusCode).toBe(201);
    expect(createRes.body.groupBuy.remaining_qty).toBe(10);
    groupBuyId = createRes.body.groupBuy.id;

    const joinRes = await request(app)
      .post(`/api/group-buys/${groupBuyId}/participations`)
      .set('Authorization', `Bearer ${user1Token}`)
      .send({ quantity: 3 });

    expect(joinRes.statusCode).toBe(201);
    expect(joinRes.body.groupBuy.remaining_qty).toBe(7);
    participationId = joinRes.body.participation.id;
  });

  // 2. 인증·권한 위반: 비로그인(401), 타인 참여 취소(403), 일반 사용자 마감(403)
  test('2. [인증·권한 위반] 비로그인 신청, 타인 취소, 일반 사용자의 마감 요청 거절 및 데이터 유지', async () => {
    const unauthRes = await request(app)
      .post(`/api/group-buys/${groupBuyId}/participations`)
      .send({ quantity: 1 });
    expect(unauthRes.statusCode).toBe(401);

    const otherCancelRes = await request(app)
      .patch(`/api/participations/${participationId}/cancel`)
      .set('Authorization', `Bearer ${user2Token}`);
    expect(otherCancelRes.statusCode).toBe(403);

    const nonHostCloseRes = await request(app)
      .patch(`/api/group-buys/${groupBuyId}/close`)
      .set('Authorization', `Bearer ${user1Token}`);
    expect(nonHostCloseRes.statusCode).toBe(403);

    // DB 상태가 그대로 유지되었는지 확인
    const checkGb = await pool.query('SELECT status, remaining_qty FROM group_buys WHERE id = $1', [groupBuyId]);
    expect(checkGb.rows[0].status).toBe('OPEN');
    expect(checkGb.rows[0].remaining_qty).toBe(7);
  });

  // 3. 중복 요청: 같은 사용자가 같은 모집글에 연속 참여 시도
  test('3. [중복 요청] 이미 참여 중인 사용자의 중복 참여 요청 거절 및 이중 차감 방지', async () => {
    const dupRes = await request(app)
      .post(`/api/group-buys/${groupBuyId}/participations`)
      .set('Authorization', `Bearer ${user1Token}`)
      .send({ quantity: 2 });

    expect(dupRes.statusCode).toBe(409);

    const checkGb = await pool.query('SELECT remaining_qty FROM group_buys WHERE id = $1', [groupBuyId]);
    expect(checkGb.rows[0].remaining_qty).toBe(7);
  });

 // 4. 처리 도중 오류 (트랜잭션 롤백): 수량 차감 중 장애 발생 시 참여 레코드까지 롤백
  test('4. [트랜잭션 롤백] 참여 저장 후 수량 차감 단계에서 오류 발생 시 전체 롤백되어 일관성 유지', async () => {
    const originalConnect = pool.connect.bind(pool);
    const connectSpy = jest.spyOn(pool, 'connect').mockImplementationOnce(async () => {
      const client = await originalConnect();
      const originalQuery = client.query.bind(client);
      client.query = (...args) => {
        if (typeof args[0] === 'string' && args[0].includes('UPDATE group_buys')) {
          client.query = originalQuery; // 오류 발생 직후 원래 쿼리 함수로 즉시 복구
          return Promise.reject(new Error('강제 DB 업데이트 오류 시뮬레이션'));
        }
        return originalQuery(...args);
      };
      return client;
    });

    const failRes = await request(app)
      .post(`/api/group-buys/${groupBuyId}/participations`)
      .set('Authorization', `Bearer ${user2Token}`)
      .send({ quantity: 2 });

    connectSpy.mockRestore();
    expect(failRes.statusCode).toBe(500);

    // user2의 참여 레코드가 롤백되어 존재하지 않고, 잔여 수량도 7로 유지되어야 함
    const partCheck = await pool.query(
      'SELECT * FROM participations WHERE group_buy_id = $1 AND user_id = (SELECT id FROM users WHERE email = $2)',
      [groupBuyId, 'user2@test.com']
    );
    const gbCheck = await pool.query('SELECT remaining_qty FROM group_buys WHERE id = $1', [groupBuyId]);

    expect(partCheck.rows.length).toBe(0);
    expect(gbCheck.rows[0].remaining_qty).toBe(7);
  });

  // 5. 입력·상태 오류: 잔여 수량 초과 신청(400), 마감 후 취소 불가(409) 및 완료 처리
  test('5. [입력·상태 오류] 잔여 수량 초과 신청 거절 및 마감(CLOSED) 후 참여 취소 거절', async () => {
    const overQtyRes = await request(app)
      .post(`/api/group-buys/${groupBuyId}/participations`)
      .set('Authorization', `Bearer ${user2Token}`)
      .send({ quantity: 99 });
    expect(overQtyRes.statusCode).toBe(400);

    // 진행자가 모집 마감 (OPEN -> CLOSED)
    const closeRes = await request(app)
      .patch(`/api/group-buys/${groupBuyId}/close`)
      .set('Authorization', `Bearer ${hostToken}`);
    expect(closeRes.statusCode).toBe(200);
    expect(closeRes.body.groupBuy.status).toBe('CLOSED');

    // 마감 후 참여 취소 시도 -> 거절(409)
    const cancelAfterCloseRes = await request(app)
      .patch(`/api/participations/${participationId}/cancel`)
      .set('Authorization', `Bearer ${user1Token}`);
    expect(cancelAfterCloseRes.statusCode).toBe(409);

    // 진행자가 거래 완료 처리 (CLOSED -> COMPLETED)
    const completeRes = await request(app)
      .patch(`/api/group-buys/${groupBuyId}/complete`)
      .set('Authorization', `Bearer ${hostToken}`);
    expect(completeRes.statusCode).toBe(200);
    expect(completeRes.body.groupBuy.status).toBe('COMPLETED');

    // 완료 후 다시 마감 시도 -> 거절(409)
    const invalidTransitionRes = await request(app)
      .patch(`/api/group-buys/${groupBuyId}/close`)
      .set('Authorization', `Bearer ${hostToken}`);
    expect(invalidTransitionRes.statusCode).toBe(409);
  });
  // 6. 특화 기능 검증: 참여 수량 변경 트랜잭션 및 마감 후 수량 변경 거절
  test('6. [참여 수량 변경] 수량 증감 시 차액만큼 잔여 수량 조정 및 잔여 수량 초과 시 거절', async () => {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const createRes = await request(app)
      .post('/api/group-buys')
      .set('Authorization', `Bearer ${hostToken}`)
      .send({
        title: '카페 원두 1kg 공구',
        description: '수량 변경 테스트용',
        price: 20000,
        target_qty: 6,
        deadline: tomorrow,
      });
    const newGbId = createRes.body.groupBuy.id;

    // 2개 신청 -> 잔여 4개
    const joinRes = await request(app)
      .post(`/api/group-buys/${newGbId}/participations`)
      .set('Authorization', `Bearer ${user1Token}`)
      .send({ quantity: 2 });
    const newPartId = joinRes.body.participation.id;
    expect(joinRes.body.groupBuy.remaining_qty).toBe(4);

    // 5개로 변경 (+3) -> 잔여 1개
    const incRes = await request(app)
      .patch(`/api/participations/${newPartId}`)
      .set('Authorization', `Bearer ${user1Token}`)
      .send({ quantity: 5 });
    expect(incRes.statusCode).toBe(200);
    expect(incRes.body.groupBuy.remaining_qty).toBe(1);

    // 10개로 초과 변경 시도 -> 400 거절
    const overRes = await request(app)
      .patch(`/api/participations/${newPartId}`)
      .set('Authorization', `Bearer ${user1Token}`)
      .send({ quantity: 10 });
    expect(overRes.statusCode).toBe(400);

    // 3개로 감소 (-2) -> 잔여 3개 복구
    const decRes = await request(app)
      .patch(`/api/participations/${newPartId}`)
      .set('Authorization', `Bearer ${user1Token}`)
      .send({ quantity: 3 });
    expect(decRes.statusCode).toBe(200);
    expect(decRes.body.groupBuy.remaining_qty).toBe(3);
  });
});