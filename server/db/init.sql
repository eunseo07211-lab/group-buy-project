-- 1. 사용자 테이블
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  nickname VARCHAR(100) NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'USER' CHECK (role IN ('USER', 'ADMIN')),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. 공동구매 모집글 테이블
CREATE TABLE IF NOT EXISTS group_buys (
  id SERIAL PRIMARY KEY,
  host_id INTEGER NOT NULL REFERENCES users(id),
  title VARCHAR(200) NOT NULL,
  description TEXT,
  price INTEGER NOT NULL CHECK (price >= 0),
  target_qty INTEGER NOT NULL CHECK (target_qty >= 1),
  remaining_qty INTEGER NOT NULL CHECK (remaining_qty >= 0 AND remaining_qty <= target_qty),
  deadline TIMESTAMP NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN', 'CLOSED', 'COMPLETED', 'CANCELED')),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 3. 공동구매 참여 내역 테이블
CREATE TABLE IF NOT EXISTS participations (
  id SERIAL PRIMARY KEY,
  group_buy_id INTEGER NOT NULL REFERENCES group_buys(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  quantity INTEGER NOT NULL CHECK (quantity >= 1),
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'CANCELED')),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 동일 모집글에 ACTIVE 상태의 중복 참여를 DB 레벨에서 차단
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_participation
  ON participations (group_buy_id, user_id)
  WHERE status = 'ACTIVE';