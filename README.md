# 같이사요 — 소규모 공동구매 웹서비스

이웃·캠퍼스 구성원들이 소규모로 생필품이나 농수산물을 함께 구매하고 나눌 수 있도록 돕는 **소규모 공동구매 플랫폼**입니다.  
공동 구매의 취지에 맞게 따뜻한 코랄 오렌지 테마의 직관적인 UI와 PostgreSQL 트랜잭션 기반의 안전한 수량 관리 로직을 중심으로 설계·구현했습니다.

- **배포 URL (JCloud):** [http://s.jedutools.io:21106](http://s.jedutools.io:21106)
- **GitHub 저장소:** [https://github.com/eunseo07211-lab/group-buy-project](https://github.com/eunseo07211-lab/group-buy-project)

---

## 테스트 계정

배포 사이트 접속 후 아래 계정으로 진행자 및 참여자 기능을 바로 테스트할 수 있습니다.

| 역할 | 이메일 | 비밀번호 | 비고 |
| :--- | :--- | :--- | :--- |
| **진행자 (Host)** | `host@test.com` | `password123` | 모집글 개설·수정·마감/완료 처리 |
| **참여자 1 (User)** | `user1@test.com` | `password123` | 공동구매 참여·수량 변경·취소 |
| **참여자 2 (User)** | `user2@test.com` | `password123` | 공동구매 참여·수량 변경·취소 |

---

## 주요 기능

1. **공동구매 모집글 CRUD 및 상태 관리**
   - 진행자는 새로운 공동구매를 개설하고, 모집 중(`OPEN`) 상태에서 내용을 수정하거나 모집 마감(`CLOSED`)·거래 완료(`COMPLETED`)로 상태를 전환할 수 있습니다.
2. **트랜잭션 기반 참여 신청 · 취소 · 수량 변경**
   - 참여 신청 및 수량 증감 시 PostgreSQL 트랜잭션(`BEGIN` / `COMMIT` / `ROLLBACK`)과 행 잠금(`SELECT ... FOR UPDATE`)으로 잔여 수량을 원자적으로 검증·차감하여 동시성 문제와 데이터 불일치를 방지합니다.
   - 이미 참여 중인 사용자의 중복 신청 및 마감 후 취소를 서버 단에서 차단합니다.
3. **스마트 정렬 및 직관적인 UI**
   - 모집 상태, 마감 임박순 등 조건에 따라 공동구매 목록을 빠르게 탐색할 수 있으며, 달성률 프로그레스 바와 D-Day 배지를 제공합니다.
4. **「내 활동」 탭 (참여 / 개설 분리)**
   - 로그인한 사용자가 자신이 **참여한 공동구매**와 **직접 개설한 공동구매**를 탭으로 분리해 한눈에 관리할 수 있습니다.
5. **인증 및 권한 제어**
   - JWT 기반 인증을 적용해 비로그인 사용자의 쓰기 요청, 타인의 참여 취소, 일반 사용자의 모집글 수정·마감 요청을 차단합니다.

---

## 기술 스택

| 영역 | 기술 |
| :--- | :--- |
| **Frontend** | React, TypeScript, Vite, Lucide Icons, Nginx |
| **Backend** | Node.js, Express, JWT, bcrypt |
| **Database** | PostgreSQL 16 |
| **Test** | Jest, Supertest |
| **Infra & Deploy** | Docker, Docker Compose, JCloud (Ubuntu 24.04) |

---

## 환경변수 설정

백엔드 서버(`server/`) 및 Docker Compose 실행 시 아래 환경변수를 사용합니다. 실제 비밀키와 비밀번호는 저장소에 포함하지 않으며, 로컬 실행 시 `.env` 파일 또는 `docker-compose.yml` 환경 설정을 통해 주입합니다.

| 변수명 | 설명 | 예시 값 (로컬 기준) |
| :--- | :--- | :--- |
| `PORT` | 백엔드 Express API 서버 포트 | `4000` |
| `DATABASE_URL` | PostgreSQL 데이터베이스 접속 URI | `postgresql://user:password@db:5432/groupbuy` |
| `JWT_SECRET` | JWT 액세스 토큰 서명용 비밀키 | `your-secret-key` |
| `NODE_ENV` | 애플리케이션 실행 환경 | `production` 또는 `development` |

---

## 자동화 테스트 (6/6 PASS)

Jest와 Supertest를 활용해 핵심 업무 규칙과 트랜잭션 무결성을 검증하는 6개 시나리오를 자동화했습니다.

- **1. 정상 처리:** 모집 등록 후 참여 신청 시 참여 레코드 생성 및 잔여 수량 차감
- **2. 인증·권한 위반:** 비로그인 신청, 타인 취소, 일반 사용자의 마감 요청 거절 및 데이터 유지
- **3. 중복 요청:** 이미 참여 중인 사용자의 중복 참여 요청 거절 및 이중 차감 방지
- **4. 트랜잭션 롤백:** 참여 저장 후 수량 차감 단계에서 오류 발생 시 전체 롤백되어 일관성 유지
- **5. 입력·상태 오류:** 잔여 수량 초과 신청 거절 및 마감(`CLOSED`) 후 참여 취소 거절
- **6. 참여 수량 변경:** 수량 증감 시 차액만큼 잔여 수량 조정 및 잔여 수량 초과 시 거절

```bash
# 테스트 실행 방법 (로컬 DB 컨테이너 실행 상태에서)
docker compose up -d db
cd server
npm test
```

---

## 프로젝트 구조

```text
group-buy-project/
├── client/                 # React + TypeScript 프론트엔드 (Vite + Nginx)
│   ├── src/
│   ├── Dockerfile
│   └── nginx.conf
├── server/                 # Node.js + Express 백엔드
│   ├── db/
│   │   ├── init.sql        # 테이블 스키마 초기화
│   │   └── seed.js         # 시연용 테스트 계정 및 예시 공구 데이터 투입
│   ├── src/
│   │   ├── middleware/     # JWT 인증 미들웨어
│   │   ├── routes/         # auth, groupBuys, participations API
│   │   ├── app.js
│   │   ├── db.js
│   │   └── index.js
│   ├── tests/
│   │   └── groupBuy.test.js # Jest + Supertest 자동화 테스트
│   └── Dockerfile
├── docs/
│   ├── images/             # 주요 화면 스크린샷
│   └── report.pdf          # 최종 프로젝트 보고서
├── docker-compose.yml      # db, server, client 3-tier 컨테이너 구성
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
git clone https://github.com/eunseo07211-lab/group-buy-project.git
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
