require('dotenv').config();
const bcrypt = require('bcryptjs');
const pool = require('../src/db');

async function seed() {
	try {
		console.log('예시 데이터 초기화 시작...');
		await pool.query('TRUNCATE participations, group_buys, users RESTART IDENTITY CASCADE');

		const pwHash = await bcrypt.hash('password123', 10);

		// 1. 역할별 테스트 계정 생성 (진행자 1, 참여자 2)
		const usersRes = await pool.query(
			`INSERT INTO users (email, password_hash, nickname, role) VALUES
			 ('host@test.com', $1, '진행자_은서', 'USER'),
			 ('user1@test.com', $1, '참여자1', 'USER'),
			 ('user2@test.com', $1, '참여자2', 'USER')
			 RETURNING id, email`,
			[pwHash]
		);
		const [host, user1, user2] = usersRes.rows;

		// 2. 상태별 예시 공동구매 모집글 3건 생성
		const gbRes = await pool.query(
			`INSERT INTO group_buys (host_id, title, description, price, target_qty, remaining_qty, deadline, status) VALUES
			 ($1, '제주 노지 감귤 5kg 산지 직송 공구', '제주 농장에서 직송하는 달콤한 노지 감귤입니다. 공대 7호관 앞에서 배부 예정입니다.', 15000, 10, 7, NOW() + INTERVAL '5 days', 'OPEN'),
			 ($1, '전북대 인근 로스터리 원두 1kg 공구', '로스팅 직후 원두 소분 공구입니다. 마감 이후에는 취소가 불가합니다.', 22000, 6, 2, NOW() + INTERVAL '3 days', 'CLOSED'),
			 ($1, 'A4 용지 1박스 학과 공동구매', '거래가 완료된 공동구매 예시입니다.', 18000, 5, 0, NOW() + INTERVAL '1 day', 'COMPLETED')
			 RETURNING id`,
			[host.id]
		);
		const [gbOpen, gbClosed, gbCompleted] = gbRes.rows;

		// 3. 예시 참여 내역 생성 (잔여 수량과 정확히 일치)
		await pool.query(
			`INSERT INTO participations (group_buy_id, user_id, quantity, status) VALUES
			 ($1, $4, 3, 'ACTIVE'),
			 ($2, $4, 2, 'ACTIVE'),
			 ($2, $5, 2, 'ACTIVE'),
			 ($3, $4, 3, 'ACTIVE'),
			 ($3, $5, 2, 'ACTIVE')`,
			[gbOpen.id, gbClosed.id, gbCompleted.id, user1.id, user2.id]
		);

		console.log('예시 데이터 투입 완료!');
		console.log('테스트 계정: host@test.com / user1@test.com / user2@test.com (비밀번호: password123)');
	} catch (err) {
		console.error('시드 실행 오류:', err);
	} finally {
		await pool.end();
	}
}

seed();
