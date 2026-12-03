import { useEffect, useState } from 'react';
import {
  BrowserRouter,
  Routes,
  Route,
  Link,
  useNavigate,
  useParams,
  useLocation,
} from 'react-router-dom';
import {
  ShoppingBag,
  PlusCircle,
  UserCheck,
  LogOut,
  LogIn,
  Search,
  Clock,
  Users,
  CheckCircle2,
  XCircle,
  AlertCircle,
  ArrowLeft,
  Minus,
  Plus,
  Trash2,
  Lock,
  Flame,
  Pencil,
  ArrowUpDown,
} from 'lucide-react';
import { api, getErrorMessage } from './api';
import type { GroupBuy, Participation, User } from './api';

const STATUS_LABEL: Record<string, string> = {
  OPEN: '모집 중',
  CLOSED: '모집 마감',
  COMPLETED: '거래 완료',
  CANCELED: '모집 취소',
  ACTIVE: '참여 중',
};

interface ToastItem {
  id: number;
  type: 'success' | 'error';
  text: string;
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleString('ko-KR', {
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function toDatetimeLocal(iso: string) {
  const d = new Date(iso);
  const offset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - offset).toISOString().slice(0, 16);
}

function getDeadlineBadge(deadlineIso: string, status: string) {
  if (status !== 'OPEN') return null;
  const diffMs = new Date(deadlineIso).getTime() - Date.now();
  if (diffMs <= 0) return { label: '기한 만료', urgent: true };
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  if (diffHours < 24) return { label: `마감 임박 · ${diffHours}시간 남음`, urgent: true };
  const diffDays = Math.ceil(diffHours / 24);
  return { label: `D-${diffDays}`, urgent: diffDays <= 2 };
}

function getProgress(target: number, remaining: number) {
  const joined = Math.max(0, target - remaining);
  const percent = target > 0 ? Math.min(100, Math.round((joined / target) * 100)) : 0;
  return { joined, percent };
}

// 1. 로그인 / 회원가입 페이지
function AuthPage({
  onLogin,
  showToast,
}: {
  onLogin: (user: User, token: string) => void;
  showToast: (type: 'success' | 'error', text: string) => void;
}) {
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (isRegister) {
        await api.post('/auth/register', { email, password, nickname });
        showToast('success', '환영합니다! 회원가입이 완료되었어요. 로그인해 주세요.');
        setIsRegister(false);
      } else {
        const res = await api.post('/auth/login', { email, password });
        onLogin(res.data.user, res.data.token);
        showToast('success', `${res.data.user.nickname}님, 반가워요!`);
        navigate('/');
      }
    } catch (err) {
      showToast('error', getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="animate-fade" style={{ maxWidth: 440, margin: '36px auto' }}>
      <div className="card" style={{ padding: 32 }}>
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <div className="brand-icon" style={{ width: 52, height: 52, margin: '0 auto 14px', borderRadius: 16 }}>
            <ShoppingBag size={26} />
          </div>
          <h2 style={{ fontSize: '1.45rem', fontWeight: 800 }}>
            {isRegister ? '같이사요 시작하기' : '같이사요 로그인'}
          </h2>
          <p className="muted" style={{ marginTop: 4 }}>
            이웃·학과 친구들과 따뜻하게 나누는 소규모 공동구매
          </p>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label>이메일</label>
            <input
              type="email"
              placeholder="example@jbnu.ac.kr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="form-group">
            <label>비밀번호</label>
            <input
              type="password"
              placeholder="4자 이상 입력"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          {isRegister && (
            <div className="form-group">
              <label>닉네임</label>
              <input
                type="text"
                placeholder="다른 분들에게 보일 이름"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                required
              />
            </div>
          )}
          <button type="submit" className="btn" disabled={submitting} style={{ width: '100%', padding: '13px' }}>
            {isRegister ? '회원가입 완료' : '로그인하기'}
          </button>
        </form>

        <div style={{ marginTop: 18, textAlign: 'center' }}>
          <button
            type="button"
            className="btn btn-soft btn-sm"
            onClick={() => setIsRegister(!isRegister)}
          >
            {isRegister ? '이미 계정이 있나요? 로그인' : '처음 오셨나요? 10초 회원가입'}
          </button>
        </div>
      </div>
    </div>
  );
}

// 2. 공동구매 메인 목록 페이지 (필터 + 검색 + 스마트 정렬)
function GroupBuyListPage({
  user,
  showToast,
}: {
  user: User | null;
  showToast: (type: 'success' | 'error', text: string) => void;
}) {
  const [items, setItems] = useState<GroupBuy[]>([]);
  const [filter, setFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'latest' | 'deadline' | 'progress' | 'price'>('latest');
  const [keyword, setKeyword] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .get('/group-buys')
      .then((res) => setItems(res.data.groupBuys))
      .catch((err) => showToast('error', getErrorMessage(err)))
      .finally(() => setLoading(false));
  }, []);

  const counts: Record<string, number> = {
    ALL: items.length,
    OPEN: items.filter((i) => i.status === 'OPEN').length,
    CLOSED: items.filter((i) => i.status === 'CLOSED').length,
    COMPLETED: items.filter((i) => i.status === 'COMPLETED').length,
    CANCELED: items.filter((i) => i.status === 'CANCELED').length,
  };

  const filtered = items
    .filter((gb) => {
      const matchStatus = filter === 'ALL' || gb.status === filter;
      const matchKeyword =
        !keyword.trim() ||
        gb.title.toLowerCase().includes(keyword.toLowerCase()) ||
        (gb.description || '').toLowerCase().includes(keyword.toLowerCase());
      return matchStatus && matchKeyword;
    })
    .sort((a, b) => {
      if (sortBy === 'deadline') {
        return new Date(a.deadline).getTime() - new Date(b.deadline).getTime();
      }
      if (sortBy === 'progress') {
        const pa = getProgress(a.target_qty, a.remaining_qty).percent;
        const pb = getProgress(b.target_qty, b.remaining_qty).percent;
        return pb - pa;
      }
      if (sortBy === 'price') {
        return a.price - b.price;
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });

  return (
    <div>
      {/* 따뜻한 히어로 배너 (별표 아이콘 제거됨) */}
      <section className="hero animate-fade">
        <div>
          <span className="hero-badge">함께 사면 더 가볍고 따뜻해요</span>
          <h1>혼자 사기엔 많은 물건,<br />우리 같이 나눠 사요!</h1>
          <p>
            원하는 수량만큼 부담 없이 참여하고, 모집이 완료되면 함께 나누는 소규모 공동구매 플랫폼입니다.
          </p>
          <div className="flex-row" style={{ marginTop: 20 }}>
            <Link to={user ? '/new' : '/login'} className="btn btn-white">
              <PlusCircle size={18} /> 새 공동구매 열기
            </Link>
          </div>
        </div>

        <div className="hero-stats">
          <div className="hero-stat-box">
            <span className="hero-stat-num">{counts.OPEN}</span>
            <span className="hero-stat-label">모집 중</span>
          </div>
          <div className="hero-stat-box">
            <span className="hero-stat-num">{counts.COMPLETED}</span>
            <span className="hero-stat-label">거래 완료</span>
          </div>
        </div>
      </section>

      {/* 필터 탭 + 검색창 + 정렬 */}
      <div className="toolbar">
        <div className="filter-tabs">
          {['ALL', 'OPEN', 'CLOSED', 'COMPLETED', 'CANCELED'].map((st) => (
            <button
              key={st}
              className={`filter-pill ${filter === st ? 'active' : ''}`}
              onClick={() => setFilter(st)}
            >
              {st === 'ALL' ? '전체' : STATUS_LABEL[st]}
              <span className="pill-count">{counts[st]}</span>
            </button>
          ))}
        </div>

        <div className="flex-row" style={{ flex: 1, justifyContent: 'flex-end' }}>
          <div className="search-box">
            <Search size={17} />
            <input
              type="text"
              placeholder="상품명이나 설명으로 검색..."
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </div>

          <div className="flex-row" style={{ gap: 4 }}>
            <ArrowUpDown size={15} color="#9a8d82" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'latest' | 'deadline' | 'progress' | 'price')}
              style={{
                padding: '9px 12px',
                borderRadius: 999,
                border: '1px solid var(--border)',
                background: '#ffffff',
                fontFamily: 'inherit',
                fontSize: '0.86rem',
                fontWeight: 600,
                color: 'var(--text)',
                cursor: 'pointer',
              }}
            >
              <option value="latest">최신순</option>
              <option value="deadline">마감 임박순</option>
              <option value="progress">달성률 높은순</option>
              <option value="price">낮은 가격순</option>
            </select>
          </div>
        </div>
      </div>

      {/* 목록 그리드 */}
      {loading ? (
        <div className="empty-state">따뜻한 공동구매 목록을 불러오는 중...</div>
      ) : filtered.length === 0 ? (
        <div className="empty-state animate-fade">
          <ShoppingBag size={36} style={{ color: '#c4b8ac', marginBottom: 10 }} />
          <p style={{ fontWeight: 700, marginBottom: 4 }}>조건에 맞는 공동구매가 아직 없어요</p>
          <p className="muted">첫 번째 공동구매 진행자가 되어 보시겠어요?</p>
        </div>
      ) : (
        <div className="grid">
          {filtered.map((gb, idx) => {
            const { joined, percent } = getProgress(gb.target_qty, gb.remaining_qty);
            const dBadge = getDeadlineBadge(gb.deadline, gb.status);
            return (
              <Link
                to={`/group-buys/${gb.id}`}
                key={gb.id}
                className="gb-card"
                style={{ animationDelay: `${idx * 0.05}s` }}
              >
                <div className={`gb-card-top status-${gb.status}`} />
                <div className="gb-card-body">
                  <div className="flex-between">
                    <span className={`badge badge-${gb.status}`}>{STATUS_LABEL[gb.status]}</span>
                    {dBadge && (
                      <span className={`badge ${dBadge.urgent ? 'badge-urgent' : 'badge-CLOSED'}`}>
                        {dBadge.urgent && <Flame size={12} />}
                        {dBadge.label}
                      </span>
                    )}
                  </div>

                  <h3 className="gb-title">{gb.title}</h3>
                  <p className="gb-desc">{gb.description || '상세 설명이 등록되지 않은 공동구매입니다.'}</p>

                  <div className="gb-price">
                    {gb.price.toLocaleString()}원 <span>/ 1개</span>
                  </div>

                  <div className="progress-wrap">
                    <div className="progress-meta">
                      <span className="progress-percent">{percent}% 달성</span>
                      <span className="muted">
                        잔여 <strong>{gb.remaining_qty}</strong> / {gb.target_qty}개
                      </span>
                    </div>
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${percent}%` }} />
                    </div>
                  </div>

                  <div className="gb-card-footer">
                    <span className="flex-row" style={{ gap: 6 }}>
                      <span className="avatar" style={{ width: 22, height: 22, fontSize: '0.7rem' }}>
                        {(gb.host_nickname || '진').slice(0, 1)}
                      </span>
                      {gb.host_nickname}
                    </span>
                    <span className="flex-row" style={{ gap: 4 }}>
                      <Users size={14} /> {joined}개 참여
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

// 3. 공동구매 등록 페이지
function CreateGroupBuyPage({
  user,
  showToast,
}: {
  user: User | null;
  showToast: (type: 'success' | 'error', text: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState(15000);
  const [targetQty, setTargetQty] = useState(10);
  const [deadline, setDeadline] = useState(() =>
    toDatetimeLocal(new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString())
  );
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();

  if (!user) {
    return (
      <div className="empty-state animate-fade">
        <Lock size={34} style={{ color: '#ff6b35', marginBottom: 10 }} />
        <p style={{ fontWeight: 700, marginBottom: 12 }}>공동구매를 열려면 먼저 로그인해 주세요.</p>
        <Link to="/login" className="btn">로그인하러 가기</Link>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await api.post('/group-buys', {
        title,
        description,
        price: Number(price),
        target_qty: Number(targetQty),
        deadline: new Date(deadline).toISOString(),
      });
      showToast('success', '새 공동구매가 등록되었습니다!');
      navigate(`/group-buys/${res.data.groupBuy.id}`);
    } catch (err) {
      showToast('error', getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="animate-fade" style={{ maxWidth: 600, margin: '0 auto' }}>
      <Link to="/" className="muted flex-row" style={{ marginBottom: 14, fontWeight: 600 }}>
        <ArrowLeft size={16} /> 목록으로 돌아가기
      </Link>
      <div className="card" style={{ padding: 28 }}>
        <h2 style={{ fontSize: '1.4rem', fontWeight: 800, marginBottom: 6 }}>새 공동구매 열기</h2>
        <p className="muted" style={{ marginBottom: 22 }}>
          목표 수량과 마감 일시를 정하면 참여자들이 잔여 수량 내에서 신청할 수 있어요.
        </p>

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label>상품명 (제목)</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              placeholder="예: 제주 노지 감귤 5kg 산지 직송 공구"
            />
          </div>
          <div className="form-group">
            <label>상세 설명 (수령 장소·분배 안내)</label>
            <textarea
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="수령 장소, 예상 배송일, 소분 방식 등을 편하게 적어주세요."
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div className="form-group">
              <label>1개당 가격 (원)</label>
              <input
                type="number"
                min={0}
                value={price}
                onChange={(e) => setPrice(Number(e.target.value))}
                required
              />
            </div>
            <div className="form-group">
              <label>목표 수량 (개)</label>
              <input
                type="number"
                min={1}
                value={targetQty}
                onChange={(e) => setTargetQty(Number(e.target.value))}
                required
              />
            </div>
          </div>
          <div className="form-group">
            <label>모집 마감 일시</label>
            <input
              type="datetime-local"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              required
            />
          </div>
          <button type="submit" className="btn" disabled={submitting} style={{ width: '100%', padding: 13 }}>
            <PlusCircle size={18} /> 공동구매 등록하기
          </button>
        </form>
      </div>
    </div>
  );
}

// 4. 공동구매 상세 페이지 (2단 커머스 레이아웃 + 모집글 수정 + 참여 수량 변경)
function GroupBuyDetailPage({
  user,
  showToast,
}: {
  user: User | null;
  showToast: (type: 'success' | 'error', text: string) => void;
}) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [groupBuy, setGroupBuy] = useState<GroupBuy | null>(null);
  const [participations, setParticipations] = useState<Participation[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [editQty, setEditQty] = useState(1);
  const [busy, setBusy] = useState(false);

  // 모집글 수정 폼 상태
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editDeadline, setEditDeadline] = useState('');

  const loadDetail = async () => {
    try {
      const res = await api.get(`/group-buys/${id}`);
      const gb: GroupBuy = res.data.groupBuy;
      const parts: Participation[] = res.data.participations;
      setGroupBuy(gb);
      setParticipations(parts);

      const myPart = parts.find((p) => p.user_id === user?.id && p.status === 'ACTIVE');
      if (myPart) setEditQty(myPart.quantity);
    } catch (err) {
      showToast('error', getErrorMessage(err));
    }
  };

  useEffect(() => {
    loadDetail();
  }, [id, user?.id]);

  const openEditForm = () => {
    if (!groupBuy) return;
    setEditTitle(groupBuy.title);
    setEditDesc(groupBuy.description || '');
    setEditDeadline(toDatetimeLocal(groupBuy.deadline));
    setIsEditing(true);
  };

  const handleUpdateGroupBuy = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.put(`/group-buys/${id}`, {
        title: editTitle,
        description: editDesc,
        deadline: new Date(editDeadline).toISOString(),
      });
      showToast('success', '모집글 정보가 수정되었습니다.');
      setIsEditing(false);
      await loadDetail();
    } catch (err) {
      showToast('error', getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post(`/group-buys/${id}/participations`, { quantity });
      showToast('success', `${quantity}개 참여가 완료되었습니다! 잔여 수량이 즉시 반영되었어요.`);
      await loadDetail();
    } catch (err) {
      showToast('error', getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateQuantity = async (partId: number) => {
    setBusy(true);
    try {
      await api.patch(`/participations/${partId}`, { quantity: editQty });
      showToast('success', `참여 수량이 ${editQty}개로 변경되었습니다! 잔여 수량이 자동 조정되었어요.`);
      await loadDetail();
    } catch (err) {
      showToast('error', getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCancelParticipation = async (partId: number) => {
    setBusy(true);
    try {
      await api.patch(`/participations/${partId}/cancel`);
      showToast('success', '참여가 취소되었고 잔여 수량이 복구되었습니다.');
      await loadDetail();
    } catch (err) {
      showToast('error', getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleHostAction = async (action: 'close' | 'complete' | 'cancel' | 'delete') => {
    setBusy(true);
    try {
      if (action === 'delete') {
        await api.delete(`/group-buys/${id}`);
        showToast('success', '모집글이 삭제되었습니다.');
        navigate('/');
        return;
      }
      await api.patch(`/group-buys/${id}/${action}`);
      const labels = {
        close: '모집이 마감되었습니다. 이제 참여 취소 및 수량 변경이 제한됩니다.',
        complete: '거래가 완료 처리되었습니다!',
        cancel: '모집이 취소되었고 참여 내역도 함께 취소되었습니다.',
      };
      showToast('success', labels[action]);
      await loadDetail();
    } catch (err) {
      showToast('error', getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (!groupBuy) {
    return <div className="empty-state">상품 정보를 불러오는 중...</div>;
  }

  const isHost = user?.id === groupBuy.host_id;
  const myActivePart = participations.find((p) => p.user_id === user?.id && p.status === 'ACTIVE');
  const { joined, percent } = getProgress(groupBuy.target_qty, groupBuy.remaining_qty);
  const dBadge = getDeadlineBadge(groupBuy.deadline, groupBuy.status);

  const stepIndex =
    groupBuy.status === 'OPEN' ? 1 : groupBuy.status === 'CLOSED' ? 2 : groupBuy.status === 'COMPLETED' ? 3 : 0;

  return (
    <div className="animate-fade">
      <Link to="/" className="muted flex-row" style={{ marginBottom: 16, fontWeight: 600 }}>
        <ArrowLeft size={16} /> 전체 공동구매 목록으로
      </Link>

      {/* 상태 타임라인 스텝퍼 */}
      {groupBuy.status !== 'CANCELED' && (
        <div className="stepper">
          <div className={`step ${stepIndex > 1 ? 'done' : 'current'}`}>
            <span className="step-dot">1</span> 모집 중
          </div>
          <div className={`step-line ${stepIndex > 1 ? 'done' : ''}`} />
          <div className={`step ${stepIndex > 2 ? 'done' : stepIndex === 2 ? 'current' : ''}`}>
            <span className="step-dot">2</span> 모집 마감
          </div>
          <div className={`step-line ${stepIndex > 2 ? 'done' : ''}`} />
          <div className={`step ${stepIndex === 3 ? 'done' : ''}`}>
            <span className="step-dot">3</span> 거래 완료
          </div>
        </div>
      )}

      <div className="detail-layout">
        {/* 좌측: 상품 정보(또는 수정 폼) + 참여자 목록 */}
        <div>
          <div className="card" style={{ marginBottom: 20 }}>
            <div className="flex-between" style={{ marginBottom: 12 }}>
              <div className="flex-row">
                <span className={`badge badge-${groupBuy.status}`}>{STATUS_LABEL[groupBuy.status]}</span>
                {dBadge && (
                  <span className={`badge ${dBadge.urgent ? 'badge-urgent' : 'badge-CLOSED'}`}>
                    {dBadge.label}
                  </span>
                )}
              </div>
              <span className="muted flex-row" style={{ gap: 6 }}>
                <span className="avatar" style={{ width: 24, height: 24, fontSize: '0.72rem' }}>
                  {(groupBuy.host_nickname || '진').slice(0, 1)}
                </span>
                진행자 <strong>{groupBuy.host_nickname}</strong>
              </span>
            </div>

            {isEditing ? (
              <form onSubmit={handleUpdateGroupBuy} style={{ marginTop: 12 }}>
                <div className="form-group">
                  <label>상품명 (제목)</label>
                  <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} required />
                </div>
                <div className="form-group">
                  <label>상세 설명</label>
                  <textarea rows={3} value={editDesc} onChange={(e) => setEditDesc(e.target.value)} />
                </div>
                <div className="form-group">
                  <label>모집 마감 일시</label>
                  <input
                    type="datetime-local"
                    value={editDeadline}
                    onChange={(e) => setEditDeadline(e.target.value)}
                    required
                  />
                </div>
                <div className="flex-row">
                  <button type="submit" className="btn btn-sm" disabled={busy}>수정 저장</button>
                  <button type="button" className="btn btn-soft btn-sm" onClick={() => setIsEditing(false)}>
                    취소
                  </button>
                </div>
              </form>
            ) : (
              <>
                <h1 style={{ fontSize: '1.65rem', fontWeight: 800, letterSpacing: '-0.02em', marginBottom: 14 }}>
                  {groupBuy.title}
                </h1>
                <p style={{ whiteSpace: 'pre-wrap', color: 'var(--text-sub)', marginBottom: 22, fontSize: '0.96rem' }}>
                  {groupBuy.description || '등록된 상세 설명이 없습니다.'}
                </p>
              </>
            )}

            <div className="progress-wrap" style={{ marginBottom: 18, marginTop: isEditing ? 18 : 0 }}>
              <div className="progress-meta">
                <span className="progress-percent" style={{ fontSize: '0.95rem' }}>
                  {percent}% 달성 ({joined} / {groupBuy.target_qty}개 참여)
                </span>
                <span style={{ fontWeight: 700 }}>남은 수량 {groupBuy.remaining_qty}개</span>
              </div>
              <div className="progress-track" style={{ height: 12 }}>
                <div className="progress-fill" style={{ width: `${percent}%` }} />
              </div>
            </div>

            <div className="flex-row muted" style={{ gap: 16, fontSize: '0.86rem' }}>
              <span className="flex-row" style={{ gap: 5 }}>
                <Clock size={15} /> 마감: {formatDate(groupBuy.deadline)}
              </span>
            </div>
          </div>

          {/* 참여자 현황 카드 */}
          <div className="card">
            <div className="flex-between" style={{ marginBottom: 6 }}>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 800 }}>
                함께하는 이웃들 ({participations.length}건)
              </h3>
              <span className="muted">마감 후에는 변경·취소 불가</span>
            </div>

            {participations.length === 0 ? (
              <p className="muted" style={{ padding: '20px 0' }}>
                아직 참여자가 없어요. 첫 번째 참여자가 되어보세요!
              </p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>참여자</th>
                    <th>신청 수량</th>
                    <th>상태</th>
                    <th>참여 시각</th>
                    <th>관리</th>
                  </tr>
                </thead>
                <tbody>
                  {participations.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <div className="flex-row" style={{ gap: 8 }}>
                          <span className="avatar" style={{ width: 26, height: 26, fontSize: '0.74rem' }}>
                            {(p.nickname || '참').slice(0, 1)}
                          </span>
                          <strong>{p.nickname}</strong>
                        </div>
                      </td>
                      <td><strong>{p.quantity}개</strong></td>
                      <td>
                        <span className={`badge badge-${p.status}`}>{STATUS_LABEL[p.status]}</span>
                      </td>
                      <td className="muted">{formatDate(p.created_at)}</td>
                      <td>
                        {user?.id === p.user_id && p.status === 'ACTIVE' && (
                          <button
                            className="btn btn-danger-soft btn-sm"
                            disabled={busy}
                            onClick={() => handleCancelParticipation(p.id)}
                          >
                            참여 취소
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* 우측: 고정 참여 / 수량 변경 / 진행자 관리 패널 */}
        <aside className="sticky-panel">
          <div className="card">
            <div className="muted" style={{ marginBottom: 4 }}>1개당 공구가</div>
            <div style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--primary)', marginBottom: 16 }}>
              {groupBuy.price.toLocaleString()}원
            </div>

            {isHost ? (
              <div>
                <div
                  style={{
                    background: 'var(--surface-soft)',
                    border: '1px solid var(--border)',
                    borderRadius: 12,
                    padding: 14,
                    marginBottom: 14,
                    fontSize: '0.88rem',
                  }}
                >
                  <strong>진행자 관리 패널</strong>
                  <p className="muted" style={{ marginTop: 4 }}>
                    모집 중일 때 수정·마감·취소가 가능하며, 마감 후에는 거래 완료로 전환할 수 있습니다.
                  </p>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {groupBuy.status === 'OPEN' && (
                    <>
                      <button className="btn btn-soft" disabled={busy} onClick={openEditForm}>
                        <Pencil size={16} /> 모집글 수정
                      </button>
                      <button className="btn" disabled={busy} onClick={() => handleHostAction('close')}>
                        <CheckCircle2 size={17} /> 모집 마감하기
                      </button>
                      <button
                        className="btn btn-danger-soft"
                        disabled={busy}
                        onClick={() => handleHostAction('cancel')}
                      >
                        <XCircle size={17} /> 모집 취소 (참여자 일괄 취소)
                      </button>
                    </>
                  )}
                  {groupBuy.status === 'CLOSED' && (
                    <button
                      className="btn btn-success"
                      disabled={busy}
                      onClick={() => handleHostAction('complete')}
                    >
                      <CheckCircle2 size={17} /> 거래 완료 처리
                    </button>
                  )}
                  <button
                    className="btn btn-soft"
                    disabled={busy}
                    onClick={() => handleHostAction('delete')}
                  >
                    <Trash2 size={16} /> 모집글 삭제
                  </button>
                </div>
              </div>
            ) : myActivePart ? (
              <div>
                <div
                  style={{
                    background: 'var(--success-bg)',
                    borderRadius: 12,
                    padding: 12,
                    marginBottom: 16,
                    fontSize: '0.88rem',
                    color: '#14532d',
                    fontWeight: 700,
                  }}
                >
                  현재 {myActivePart.quantity}개 참여 중인 공구입니다.
                </div>

                <div className="flex-between" style={{ marginBottom: 10 }}>
                  <span style={{ fontWeight: 700, fontSize: '0.94rem' }}>수량 변경</span>
                  <div className="qty-stepper">
                    <button
                      type="button"
                      className="qty-btn"
                      onClick={() => setEditQty((q) => Math.max(1, q - 1))}
                    >
                      <Minus size={15} />
                    </button>
                    <span className="qty-value">{editQty}</span>
                    <button
                      type="button"
                      className="qty-btn"
                      onClick={() => setEditQty((q) => q + 1)}
                    >
                      <Plus size={15} />
                    </button>
                  </div>
                </div>

                <div className="price-summary">
                  <span className="muted" style={{ fontWeight: 600 }}>변경 후 예상 금액</span>
                  <strong style={{ fontSize: '1.2rem', color: 'var(--text)' }}>
                    {(groupBuy.price * editQty).toLocaleString()}원
                  </strong>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => handleUpdateQuantity(myActivePart.id)}
                  >
                    수량 변경 저장
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger-soft"
                    disabled={busy}
                    onClick={() => handleCancelParticipation(myActivePart.id)}
                  >
                    참여 취소하기
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleJoin}>
                <div className="flex-between" style={{ marginBottom: 10 }}>
                  <span style={{ fontWeight: 700, fontSize: '0.94rem' }}>참여 수량 선택</span>
                  <div className="qty-stepper">
                    <button
                      type="button"
                      className="qty-btn"
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    >
                      <Minus size={15} />
                    </button>
                    <span className="qty-value">{quantity}</span>
                    <button
                      type="button"
                      className="qty-btn"
                      onClick={() => setQuantity((q) => q + 1)}
                    >
                      <Plus size={15} />
                    </button>
                  </div>
                </div>

                <div className="price-summary">
                  <span className="muted" style={{ fontWeight: 600 }}>총 예상 금액</span>
                  <strong style={{ fontSize: '1.2rem', color: 'var(--text)' }}>
                    {(groupBuy.price * quantity).toLocaleString()}원
                  </strong>
                </div>

                <button
                  type="submit"
                  className="btn"
                  disabled={busy}
                  style={{ width: '100%', padding: 14, fontSize: '1rem' }}
                >
                  <ShoppingBag size={18} />
                  {groupBuy.status === 'OPEN' ? '공동구매 참여하기' : `${STATUS_LABEL[groupBuy.status]} (신청 불가)`}
                </button>
                {!user && (
                  <p className="muted" style={{ textAlign: 'center', marginTop: 10, fontSize: '0.82rem' }}>
                    참여 신청은 <Link to="/login" style={{ color: 'var(--primary)', fontWeight: 700 }}>로그인</Link> 후 이용할 수 있어요.
                  </p>
                )}
              </form>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

// 5. 내 활동 페이지 (참여한 공구 / 내가 연 공구 탭)
function MyActivityPage({
  user,
  showToast,
}: {
  user: User | null;
  showToast: (type: 'success' | 'error', text: string) => void;
}) {
  const [tab, setTab] = useState<'joined' | 'hosted'>('joined');
  const [joinedList, setJoinedList] = useState<Participation[]>([]);
  const [hostedList, setHostedList] = useState<GroupBuy[]>([]);

  const loadActivity = async () => {
    try {
      const [partRes, gbRes] = await Promise.all([
        api.get('/participations/me'),
        api.get('/group-buys'),
      ]);
      setJoinedList(partRes.data.participations);
      setHostedList(gbRes.data.groupBuys.filter((g: GroupBuy) => g.host_id === user?.id));
    } catch (err) {
      showToast('error', getErrorMessage(err));
    }
  };

  useEffect(() => {
    if (user) loadActivity();
  }, [user]);

  const handleCancel = async (partId: number) => {
    try {
      await api.patch(`/participations/${partId}/cancel`);
      showToast('success', '참여를 취소했습니다. 잔여 수량이 복구되었어요.');
      await loadActivity();
    } catch (err) {
      showToast('error', getErrorMessage(err));
    }
  };

  if (!user) {
    return (
      <div className="empty-state animate-fade">
        <Lock size={34} style={{ color: '#ff6b35', marginBottom: 10 }} />
        <p style={{ fontWeight: 700, marginBottom: 12 }}>내 활동 내역을 확인하려면 로그인해 주세요.</p>
        <Link to="/login" className="btn">로그인하러 가기</Link>
      </div>
    );
  }

  return (
    <div className="card animate-fade" style={{ padding: 28 }}>
      <div className="flex-between" style={{ marginBottom: 16, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ fontSize: '1.35rem', fontWeight: 800 }}>내 활동 관리</h2>
          <p className="muted">참여한 공동구매와 내가 진행 중인 공동구매를 한눈에 관리하세요.</p>
        </div>
        <div className="filter-tabs">
          <button
            className={`filter-pill ${tab === 'joined' ? 'active' : ''}`}
            onClick={() => setTab('joined')}
          >
            참여한 공구 <span className="pill-count">{joinedList.length}</span>
          </button>
          <button
            className={`filter-pill ${tab === 'hosted' ? 'active' : ''}`}
            onClick={() => setTab('hosted')}
          >
            내가 연 공구 <span className="pill-count">{hostedList.length}</span>
          </button>
        </div>
      </div>

      {tab === 'joined' ? (
        joinedList.length === 0 ? (
          <div className="empty-state" style={{ border: 'none' }}>아직 참여한 공동구매가 없습니다.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>공동구매 상품</th>
                <th>수량 / 합계</th>
                <th>모집 상태</th>
                <th>내 상태</th>
                <th>작업</th>
              </tr>
            </thead>
            <tbody>
              {joinedList.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Link to={`/group-buys/${p.group_buy_id}`} style={{ fontWeight: 700 }}>
                      {p.title}
                    </Link>
                  </td>
                  <td>
                    {p.quantity}개 · <strong>{((p.price || 0) * p.quantity).toLocaleString()}원</strong>
                  </td>
                  <td>
                    <span className={`badge badge-${p.group_buy_status}`}>
                      {STATUS_LABEL[p.group_buy_status || 'OPEN']}
                    </span>
                  </td>
                  <td>
                    <span className={`badge badge-${p.status}`}>{STATUS_LABEL[p.status]}</span>
                  </td>
                  <td>
                    {p.status === 'ACTIVE' && (
                      <button className="btn btn-danger-soft btn-sm" onClick={() => handleCancel(p.id)}>
                        취소
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      ) : hostedList.length === 0 ? (
        <div className="empty-state" style={{ border: 'none' }}>
          <p style={{ marginBottom: 12 }}>아직 직접 연 공동구매가 없습니다.</p>
          <Link to="/new" className="btn btn-sm">첫 공동구매 열기</Link>
        </div>
      ) : (
        <table>
          <thead>
            <tr>
              <th>공동구매 상품</th>
              <th>달성 현황</th>
              <th>상태</th>
              <th>마감 일시</th>
              <th>관리</th>
            </tr>
          </thead>
          <tbody>
            {hostedList.map((g) => {
              const { joined, percent } = getProgress(g.target_qty, g.remaining_qty);
              return (
                <tr key={g.id}>
                  <td>
                    <Link to={`/group-buys/${g.id}`} style={{ fontWeight: 700 }}>
                      {g.title}
                    </Link>
                  </td>
                  <td>
                    <strong>{percent}%</strong> ({joined}/{g.target_qty}개)
                  </td>
                  <td>
                    <span className={`badge badge-${g.status}`}>{STATUS_LABEL[g.status]}</span>
                  </td>
                  <td className="muted">{formatDate(g.deadline)}</td>
                  <td>
                    <Link to={`/group-buys/${g.id}`} className="btn btn-soft btn-sm">
                      관리하기
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

// 네비게이션 바 컴포넌트
function Navbar({ user, onLogout }: { user: User | null; onLogout: () => void }) {
  const { pathname } = useLocation();
  return (
    <nav className="navbar">
      <div className="navbar-inner">
        <Link to="/" className="nav-brand">
          <span className="brand-icon">
            <ShoppingBag size={19} />
          </span>
          같이사요
        </Link>

        <div className="nav-links">
          <Link to="/" className={`nav-item ${pathname === '/' ? 'active' : ''}`}>
            목록
          </Link>
          <Link to="/new" className={`nav-item ${pathname === '/new' ? 'active' : ''}`}>
            <PlusCircle size={16} /> 모집 열기
          </Link>
          <Link to="/my" className={`nav-item ${pathname === '/my' ? 'active' : ''}`}>
            <UserCheck size={16} /> 내 활동
          </Link>

          {user ? (
            <>
              <span className="user-pill">
                <span className="avatar">{user.nickname.slice(0, 1)}</span>
                {user.nickname}
              </span>
              <button className="btn btn-soft btn-sm" onClick={onLogout}>
                <LogOut size={15} /> 로그아웃
              </button>
            </>
          ) : (
            <Link to="/login" className="btn btn-sm">
              <LogIn size={15} /> 로그인
            </Link>
          )}
        </div>
      </div>
    </nav>
  );
}

// 메인 앱
export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const showToast = (type: 'success' | 'error', text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  };

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (token) {
      api
        .get('/auth/me')
        .then((res) => setUser(res.data.user))
        .catch(() => localStorage.removeItem('token'));
    }
  }, []);

  const handleLogin = (loggedUser: User, token: string) => {
    localStorage.setItem('token', token);
    setUser(loggedUser);
  };

  const handleLogout = () => {
    localStorage.removeItem('token');
    setUser(null);
    showToast('success', '안전하게 로그아웃되었습니다.');
  };

  return (
    <BrowserRouter>
      <Navbar user={user} onLogout={handleLogout} />

      {/* 플로팅 토스트 알림 */}
      <div className="toast-container">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.type}`}>
            {t.type === 'success' ? (
              <CheckCircle2 size={19} color="#16a34a" />
            ) : (
              <AlertCircle size={19} color="#e11d48" />
            )}
            <span>{t.text}</span>
          </div>
        ))}
      </div>

      <main className="container">
        <Routes>
          <Route path="/" element={<GroupBuyListPage user={user} showToast={showToast} />} />
          <Route path="/login" element={<AuthPage onLogin={handleLogin} showToast={showToast} />} />
          <Route path="/new" element={<CreateGroupBuyPage user={user} showToast={showToast} />} />
          <Route path="/group-buys/:id" element={<GroupBuyDetailPage user={user} showToast={showToast} />} />
          <Route path="/my" element={<MyActivityPage user={user} showToast={showToast} />} />
        </Routes>
      </main>
    </BrowserRouter>
  );
}