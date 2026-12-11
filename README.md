# 같이사요 — 소규모 공동구매 웹서비스

이웃·캠퍼스 구성원들이 소규모로 생필품이나 농수산물을 함께 구매하고 나눌 수 있도록 돕는 **소규모 공동구매 플랫폼**입니다.  
공동구매의 취지에 맞게 따뜻한 코랄 오렌지 테마의 직관적인 UI와 PostgreSQL 트랜잭션 기반의 안전한 수량 관리 로직을 중심으로 설계·구현했습니다.

- **배포 URL (JCloud):** [http://s.jedutools.io:21106](http://s.jedutools.io:21106)
- **GitHub 저장소:** [https://github.com/eunseo07211-lab/group-buy-project](https://github.com/eunseo07211-lab/group-buy-project)

---

## 테스트 계정

배포 사이트 접속 후 아래 계정으로 진행자 및 참여자 기능을 바로 테스트할 수 있습니다.  
테스트 계정 비밀번호는 보안 안내에 따라 **LMS 온라인 제출란**에 기재했습니다. (`server/db/seed.js` 실행 시 아래 3개 계정이 생성됩니다.)

| 역할 | 이메일 | 비고 |
| :--- | :--- | :--- |
| **진행자 (Host)** | `host@test.com` | 예시 공동구매 3건의 작성자 (수정·마감·완료·취소) |
| **참여자 1 (User)** | `user1@test.com` | 공동구매 참여·수량 변경·취소 |
| **참여자 2 (User)** | `user2@test.com` | 공동구매 참여·수량 변경·취소 |

---

## 주요 기능

1. **공동구매 모집글 CRUD 및 상태 관리**
   - 진행자는 새로운 공동구매를 개설하고, 모집 중(`OPEN`) 상태에서 내용을 수정하거나 모집 마감(`CLOSED`)·거래 완료(`COMPLETED`)·모집 취소(`CANCELED`)로 상태를 전환할 수 있습니다.
   - 참여 기록이 1건이라도 존재하는 모집글은 물리 삭제를 거절(`409`)하고, 모집 취소(`CANCELED`)로 전환하여 참여 내역의 정합성을 보호합니다.
2. **트랜잭션 기반 참여 신청 · 수량 변경 · 취소**
   - 참여 신청, 수량 증감, 참여 취소, 모집 취소 시 PostgreSQL 트랜잭션(`BEGIN` / `COMMIT` / `ROLLBACK`)과 행 잠금(`SELECT ... FOR UPDATE`)으로 잔여 수량을 원자적으로 검증·반영합니다.
   - 모든 트랜잭션 API의 잠금 순서를 `group_buys → participations`로 통일해 동시 취소 요청 시 발생할 수 있는 교착(deadlock)을 방지합니다.
   - 부분 유니크 인덱스(`WHERE status = 'ACTIVE'`)와 서버 검증으로 중복 신청, 잔여 수량 초과, 마감 후 취소를 차단합니다.
3. **스마트 정렬 및 직관적인 UI**
   - 상태 필터, 키워드 검색, 정렬(최신순·마감 임박순·달성률순·가격순)과 달성률 프로그레스 바, D-Day 배지를 제공합니다.
4. **「내 활동」 탭 (참여 / 개설 분리)**
   - 로그인한 사용자가 자신이 **참여한 공동구매**와 **직접 개설한 공동구매**를 탭으로 분리해 한눈에 관리할 수 있습니다.
5. **인증 및 소유권 기반 권한 제어**
   - `bcryptjs` 비밀번호 해시와 JWT 인증 미들웨어를 적용해 비로그인 쓰기 요청(`401`), 타인의 참여 수정·취소(`403`), 비작성자의 모집글 수정·마감·취소·삭제(`403`)를 서버 단에서 차단합니다.

---

## 기술 스택

| 영역 | 기술 |
| :--- | :--- |
| **Frontend** | React, TypeScript, Vite, Lucide Icons, Nginx |
| **Backend** | Node.js, Express, JWT, bcryptjs |
| **Database** | PostgreSQL 16 |
| **Test** | Jest, Supertest |
| **Infra & Deploy** | Docker, Docker Compose, JCloud (Ubuntu 24.04) |

---

## 환경변수 설정

백엔드 서버(`server/`) 및 Docker Compose 실행 시 아래 환경변수를 사용합니다. 실제 비밀키와 비밀번호는 저장소에 포함하지 않으며, 로컬 실행 시 `.env.example`을 참고해 `.env` 파일로 주입합니다.

| 변수명 | 설명 | 예시 값 (로컬 기준) |
| :--- | :--- | :--- |
| `PORT` | 백엔드 Express API 서버 포트 | `4000` |
| `DATABASE_URL` | PostgreSQL 데이터베이스 접속 URI | `postgresql://user:password@db:5432/groupbuy` |
| `JWT_SECRET` | JWT 액세스 토큰 서명용 비밀키 | `your-secret-key` |
| `NODE_ENV` | 애플리케이션 실행 환경 | `production` 또는 `development` |

---

## 자동화 테스트 (16/16 PASS)

Jest와 Supertest로 실제 PostgreSQL 컨테이너에 요청을 보내 핵심 업무 규칙, 동시성 제어, 트랜잭션 일관성을 검증합니다.  
총 2개 테스트 스위트(`groupBuy.test.js` 6건, `extra.test.js` 10건) 16개 시나리오가 모두 통과합니다.

### 기본 핵심 시나리오 (`server/tests/groupBuy.test.js` — 6건)
- **1. 정상 처리:** 모집 등록 후 참여 신청 시 참여 레코드 생성 및 잔여 수량 차감
- **2. 인증·권한 위반:** 비로그인 신청(`401`), 타인 취소(`403`), 일반 사용자의 마감 요청(`403`) 거절 및 데이터 유지
- **3. 중복 요청:** 이미 참여 중인 사용자의 중복 참여 요청 거절(`409`) 및 이중 차감 방지
- **4. 트랜잭션 롤백:** 참여 저장 후 수량 차감 단계에서 오류 유도 시 전체 `ROLLBACK`되어 일관성 유지
- **5. 입력·상태 오류:** 잔여 수량 초과 신청 거절(`400`) 및 마감(`CLOSED`) 후 참여 취소 거절(`409`)
- **6. 참여 수량 변경:** 수량 증감 시 차액만큼 잔여 수량 조정 및 잔여 수량 초과 시 거절(`400`)

### 보강 시나리오 (`server/tests/extra.test.js` — 10건)
- **A. 동시 신청:** 잔여 1개 공구에 3명이 동시 신청 시 1명만 성공(`201`), 잔여 0 및 자동 마감(`CLOSED`)
- **B. 동시 중복 신청:** 동일 사용자의 중복 요청 2건 동시 전송 시 1건만 성공(`201`), 나머지 거절(`409`)
- **C. 참여 취소 및 재요청:** 취소 시 `CANCELED` 전환·잔여 수량 복구, 동일 취소 재전송 거절(`409`)
- **D. 모집 취소:** 비작성자 거절(`403`), 작성자 취소 시 `ACTIVE` 참여 일괄 취소·잔여 복구 및 이후 변경 차단(`409`)
- **E. 삭제 규칙:** 참여 기록 없는 글만 삭제 허용(`200`), 취소된 참여라도 기록이 있으면 삭제 거절(`409`)
- **F. 작성자 본인 참여 차단:** 진행자가 본인 공구에 참여 시도 시 거절(`403`)
- **G. 마감 일시 경과:** 마감 시간이 지난 `OPEN` 글의 신청·수량 변경 거절(`409`), 참여 취소는 허용(`200`)
- **H. 마감 후 수량 변경:** `CLOSED` 상태에서 수량 변경 요청 거절(`409`) 및 잔여 수량 유지
- **I. 잘못된 경로 ID:** 숫자가 아닌 ID(`/api/group-buys/abc/...`) 요청 시 `500` 대신 `400` 반환
- **J. 동시 취소 교착(Deadlock) 검증:** 참여 취소와 모집 취소 동시 요청 15회 반복 시 `500` 교착 오류 없음

> **주의:** 테스트 시작 시 `TRUNCATE`로 테이블을 초기화합니다. 반드시 로컬 개발용 DB 컨테이너에서만 실행하고, 배포 DB에서는 실행하지 마세요.

```bash
# 테스트 실행 방법 (로컬 DB 컨테이너 실행 상태에서)
docker compose up -d db
cd server
npm ci
# server/.env 파일에 로컬 DB(localhost:5433)용 DATABASE_URL, JWT_SECRET 설정 (.env.example 참고)
npm test
```

---

## 프로젝트 구조

```text
group-buy-project/
├── client/                    # React + TypeScript 프론트엔드 (Vite + Nginx)
│   ├── src/
│   ├── Dockerfile
│   └── nginx.conf
├── server/                    # Node.js + Express 백엔드
│   ├── db/
│   │   ├── init.sql           # 테이블 스키마 및 부분 유니크 인덱스 초기화
│   │   └── seed.js            # 시연용 테스트 계정 및 예시 공구 데이터 투입
│   ├── src/
│   │   ├── middleware/        # JWT 인증 미들웨어
│   │   ├── routes/            # auth, groupBuys, participations API
│   │   ├── app.js
│   │   ├── db.js
│   │   └── index.js
│   ├── tests/
│   │   ├── groupBuy.test.js   # 기본 핵심 시나리오 6건
│   │   └── extra.test.js      # 동시성·취소·삭제·교착 보강 시나리오 10건
│   └── Dockerfile
├── docs/
│   ├── images/                # 주요 화면 스크린샷
│   └── report.pdf             # 최종 프로젝트 보고서
├── .env.example               # 환경변수 예시 파일
├── docker-compose.yml         # db, server, client 3-tier 컨테이너 구성
└── README.md
```

---

## 실행 방법 (Docker Compose)

- **사전 실행 조건:** Docker & Docker Compose v2 이상 (로컬 테스트 실행 시 Node.js v18+, npm 필요)
- **사용 포트:** 클라이언트 `80`, 백엔드 API `4000`, 로컬 DB `5433`
- **환경변수:** 필요 시 `.env.example`을 참고하여 `.env` 파일 구성

Docker와 Docker Compose가 설치된 환경이라면 아래 명령어로 전체 서비스를 한 번에 실행할 수 있습니다.

```bash
# 1. 저장소 클론
git clone [https://github.com/eunseo07211-lab/group-buy-project.git](https://github.com/eunseo07211-lab/group-buy-project.git)
cd group-buy-project

# 2. 컨테이너 빌드 및 백그라운드 실행 (DB 초기화 자동 수행)
docker compose up -d --build

# 3. 예시 데이터 및 테스트 계정 투입
docker exec groupbuy-server node db/seed.js
```

실행 후 브라우저에서 `http://localhost` (또는 배포 서버 주소)로 접속합니다.

---

## 주요 화면

### 1. 메인 목록 (스마트 정렬 및 코랄 오렌지 테마)
![메인 목록 화면](./docs/images/main.png)

### 2. 공동구매 상세 및 참여·수량 변경
![공구 상세 화면](./docs/images/detail.png)

### 3. 내 활동 (참여 / 개설 공구 분리 관리)
![내 활동 화면](./docs/images/my-activity.png)

### 4. 진행자 관리 패널 (수정·마감·취소·삭제)
![진행자 관리 패널 화면](./docs/images/host.png)

### 5. 새 공동구매 개설
![새 공동구매 열기 화면](./docs/images/create.png)
