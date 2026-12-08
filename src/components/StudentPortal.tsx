import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  Hash,
  Lock,
  Menu,
  Play,
  RefreshCw,
  RotateCw,
  Send,
  Smartphone,
  X,
} from 'lucide-react';
import { apiFetch, formatScore, scoreToLetter } from '../api';
import { navigate } from '../router';
import { StudentDashboardData, User } from '../types';
import { useRealtime } from '../hooks/useRealtime';
import { FileViewer } from './FileViewer';

const PRESETS = [50, 60, 70, 80, 90, 100];

interface StudentPortalProps {
  user: User;
  pathname: string;
}

export const StudentPortal: React.FC<StudentPortalProps> = ({ user, pathname }) => {
  const [data, setData] = useState<StudentDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const tab: 'mine' | 'vote' = pathname === '/puanlarim' ? 'mine' : 'vote';
  const setTab = (next: 'mine' | 'vote') => navigate(next === 'mine' ? '/puanlarim' : '/puanla');

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [scoreInput, setScoreInput] = useState<string>('80');
  const [showConfirm, setShowConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [voteError, setVoteError] = useState<string | null>(null);
  const [previewMineId, setPreviewMineId] = useState<number | null>(null);

  // Classroom PIN entry & "Giriş başarılı" lobby state
  const enteredStorageKey = `notver_entered_${user.id}`;
  const [enteredVoting, setEnteredVoting] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(enteredStorageKey) === '1';
    } catch {
      return false;
    }
  });
  const [pinInput, setPinInput] = useState('');
  const [pinLoading, setPinLoading] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  // Optional portrait landscape-rotation tip (shown once per session on mobile portrait)
  const [showRotateTip, setShowRotateTip] = useState<boolean>(() => {
    try {
      if (sessionStorage.getItem('notver_rotate_tip_dismissed') === '1') return false;
      return window.innerWidth < 768 && window.innerHeight > window.innerWidth;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!showRotateTip) return;
    const onOrient = () => {
      // Automatically dismiss once the user rotates their phone to landscape
      if (window.innerWidth > window.innerHeight) {
        setShowRotateTip(false);
        try {
          sessionStorage.setItem('notver_rotate_tip_dismissed', '1');
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('resize', onOrient);
    window.addEventListener('orientationchange', onOrient);
    return () => {
      window.removeEventListener('resize', onOrient);
      window.removeEventListener('orientationchange', onOrient);
    };
  }, [showRotateTip]);

  function dismissRotateTip() {
    setShowRotateTip(false);
    try {
      sessionStorage.setItem('notver_rotate_tip_dismissed', '1');
    } catch {
      // ignore
    }
  }

  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const touchState = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    axis: 'undecided' | 'horizontal' | 'vertical';
  } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<StudentDashboardData>('/api/student/dashboard');
      setData(res);
      if (!res.pinVerified) {
        setEnteredVoting(false);
        try {
          sessionStorage.removeItem(enteredStorageKey);
        } catch {
          // ignore
        }
      }
      setSelectedId((prev) => {
        if (prev) {
          const prevItem = res.peerWorks.find((w) => w.id === prev);
          if (prevItem && prevItem.myScore === null) return prev;
          if (prevItem && !res.peerWorks.some((w) => w.myScore === null)) return prev;
        }
        const firstPending = res.peerWorks.find((w) => w.myScore === null);
        return (firstPending || res.peerWorks[0])?.id ?? null;
      });
    } finally {
      setLoading(false);
    }
  }, [enteredStorageKey]);

  useEffect(() => {
    load();
  }, [load]);

  const { connected } = useRealtime(true, () => load());

  async function handleManualRefresh() {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }

  const activeIdx = useMemo(() => {
    if (!data || data.peerWorks.length === 0) return -1;
    const idx = data.peerWorks.findIndex((w) => w.id === selectedId);
    return idx >= 0 ? idx : 0;
  }, [data, selectedId]);

  const activeWork = activeIdx >= 0 && data ? data.peerWorks[activeIdx] : null;

  useEffect(() => {
    if (!activeWork) return;
    setScoreInput(activeWork.myScore !== null ? String(activeWork.myScore) : '80');
  }, [activeWork?.id, activeWork?.myScore, activeWork?.version]);

  const numericScore = (() => {
    const n = Number(scoreInput);
    if (scoreInput.trim() === '' || Number.isNaN(n)) return null;
    return Math.max(0, Math.min(100, n));
  })();

  function handleTouchStart(e: React.TouchEvent) {
    if (showConfirm || menuOpen) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    const t = e.touches[0];
    if (!t) return;
    touchState.current = {
      startX: t.clientX,
      startY: t.clientY,
      startTime: Date.now(),
      axis: 'undecided',
    };
  }

  function handleTouchMove(e: React.TouchEvent) {
    const st = touchState.current;
    if (!st || showConfirm || menuOpen) return;
    const t = e.touches[0];
    if (!t) return;

    const dx = t.clientX - st.startX;
    const dy = t.clientY - st.startY;

    if (st.axis === 'undecided') {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.2) {
        st.axis = 'horizontal';
        setIsDragging(true);
      } else {
        st.axis = 'vertical';
        return;
      }
    }

    if (st.axis !== 'horizontal') return;

    let clamped = dx;
    if (tab === 'mine' && dx > 0) clamped = dx * 0.2;
    if (tab === 'vote' && dx < 0) clamped = dx * 0.2;
    const maxPull = window.innerWidth;
    setDragOffset(Math.max(-maxPull, Math.min(maxPull, clamped)));
  }

  function handleTouchEnd(e: React.TouchEvent) {
    const st = touchState.current;
    touchState.current = null;
    if (!st || st.axis !== 'horizontal') {
      setIsDragging(false);
      setDragOffset(0);
      return;
    }

    const t = e.changedTouches[0];
    const dx = t ? t.clientX - st.startX : dragOffset;
    const dt = Math.max(1, Date.now() - st.startTime);
    const velocity = Math.abs(dx) / dt;
    const threshold = Math.min(100, window.innerWidth * 0.22);

    if (tab === 'vote' && (dx > threshold || (dx > 35 && velocity > 0.35))) {
      setTab('mine');
    } else if (tab === 'mine' && (dx < -threshold || (dx < -35 && velocity > 0.35))) {
      setTab('vote');
    }

    setIsDragging(false);
    setDragOffset(0);
  }

  function goToNextPending() {
    if (!data || !activeWork) return;
    const next =
      data.peerWorks.slice(activeIdx + 1).find((w) => w.myScore === null) ||
      data.peerWorks.find((w) => w.id !== activeWork.id && w.myScore === null);
    if (next) setSelectedId(next.id);
  }

  function requestConfirmVote(e?: React.FormEvent) {
    e?.preventDefault();
    if (!activeWork || !data || activeWork.myScore !== null || numericScore === null) return;
    setShowConfirm(true);
  }

  async function confirmAndSubmitVote() {
    if (!activeWork || !data || numericScore === null || activeWork.myScore !== null) return;
    setSaving(true);
    setVoteError(null);
    try {
      await apiFetch('/api/student/vote', {
        method: 'POST',
        body: JSON.stringify({ work_id: activeWork.id, score: numericScore }),
      });
      setShowConfirm(false);
      const next =
        data.peerWorks.slice(activeIdx + 1).find((w) => w.myScore === null) ||
        data.peerWorks.find((w) => w.id !== activeWork.id && w.myScore === null);
      if (next) setSelectedId(next.id);
      await load();
    } catch (err: any) {
      setShowConfirm(false);
      setVoteError(err?.message || 'Puan gönderilemedi.');
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function handleJoinPin(e: React.FormEvent) {
    e.preventDefault();
    const clean = pinInput.replace(/[\s-]+/g, '').trim();
    if (!clean) return;
    setPinLoading(true);
    setPinError(null);
    try {
      await apiFetch('/api/student/join-pin', {
        method: 'POST',
        body: JSON.stringify({ pin: clean }),
      });
      setPinInput('');
      setEnteredVoting(false);
      try {
        sessionStorage.removeItem(enteredStorageKey);
      } catch {
        // ignore
      }
      await load();
    } catch (err: any) {
      setPinError(err.message || 'Oylama numarası doğrulanamadı.');
    } finally {
      setPinLoading(false);
    }
  }

  function enterPortal(targetTab: 'vote' | 'mine') {
    setEnteredVoting(true);
    try {
      sessionStorage.setItem(enteredStorageKey, '1');
    } catch {
      // ignore
    }
    setTab(targetTab);
  }

  if (loading || !data) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-white text-neutral-500 text-[15px]">
        Yükleniyor…
      </div>
    );
  }

  // BLOCKED BY SINGLE-DEVICE LOCK
  if (data.deviceBlocked) {
    return (
      <div className="min-h-dvh w-full bg-white md:bg-[#F5F7FA] flex flex-col">
        <header className="h-14 px-5 bg-white border-b border-neutral-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <img src="/caku-logo.png" alt="ÇAKÜ" className="w-8 h-8 object-contain shrink-0" />
            <span className="text-[14px] font-semibold text-neutral-900 truncate">
              {data.sessionTitle}
            </span>
          </div>
          <span className="font-mono text-[12px] text-neutral-500 shrink-0">
            {user.student_no}
          </span>
        </header>

        <main className="flex-1 flex flex-col justify-center px-6 py-10 md:max-w-md md:mx-auto w-full">
          <div className="md:bg-white md:rounded-3xl md:shadow-sm md:border md:border-neutral-200/80 md:p-8 space-y-5 text-center">
            <div className="w-16 h-16 mx-auto rounded-full bg-red-50 text-red-600 flex items-center justify-center">
              <Lock className="w-8 h-8" />
            </div>
            <h1 className="text-[22px] font-bold text-neutral-900">Başka Cihazda Kilitli</h1>
            <p className="text-[14px] text-neutral-600 leading-relaxed">
              <strong className="text-neutral-900">{user.full_name}</strong> ({user.student_no})
              numaralı oturum şu anda başka bir cihazda aktif. Cihaz değiştirdiysen öğretmeninden{' '}
              <strong>cihaz kilidini açmasını</strong> iste.
            </p>
            <button
              type="button"
              onClick={() => navigate('/cikis')}
              className="w-full py-3.5 rounded-2xl bg-[#F5F7FA] hover:bg-neutral-200 text-neutral-800 text-[15px] font-semibold cursor-pointer"
            >
              Giriş Ekranına Dön
            </button>
          </div>
        </main>
      </div>
    );
  }

  // STAGE 1: Classroom Voting PIN Entry Screen
  if (!data.pinVerified) {
    return (
      <div className="min-h-dvh w-full bg-white md:bg-[#F5F7FA] flex flex-col">
        <header className="h-14 px-5 bg-white border-b border-neutral-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <img src="/caku-logo.png" alt="ÇAKÜ" className="w-8 h-8 object-contain shrink-0" />
            <span className="text-[14px] font-semibold text-neutral-900 truncate">
              {data.sessionTitle}
            </span>
          </div>
          <span className="font-mono text-[12px] text-neutral-500 shrink-0">
            {user.student_no}
          </span>
        </header>

        <main className="flex-1 flex flex-col justify-center px-6 py-10 md:max-w-md md:mx-auto w-full">
          <div className="md:bg-white md:rounded-3xl md:shadow-sm md:border md:border-neutral-200/80 md:p-8 space-y-6">
            <div className="space-y-2 text-center">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-[#EBF3F9] text-[#0B3954] flex items-center justify-center">
                <Hash className="w-7 h-7" />
              </div>
              <h1 className="text-[22px] font-bold text-neutral-900 pt-1">
                Oylama Numarasını Gir
              </h1>
              <p className="text-[14px] text-neutral-500 leading-relaxed">
                Hoş geldin <strong className="text-neutral-800">{user.full_name}</strong>.
                Öğretmenin tahtaya yazdığı oylama numarasını girerek oturuma katıl.
              </p>
            </div>

            <form onSubmit={handleJoinPin} className="space-y-4">
              <div>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  maxLength={10}
                  value={pinInput}
                  onChange={(e) => {
                    setPinError(null);
                    setPinInput(e.target.value.replace(/[^0-9\s-]/g, ''));
                  }}
                  placeholder="000 000"
                  className="w-full px-4 py-4 rounded-2xl bg-[#F8FAFC] border border-neutral-200 text-center font-mono text-[28px] font-bold tracking-[0.22em] text-[#0B3954] placeholder:text-neutral-300 focus:outline-none focus:bg-white focus:border-[#0B3954]"
                />
              </div>

              {pinError && (
                <div className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-[13px] font-medium text-center">
                  {pinError}
                </div>
              )}

              <button
                type="submit"
                disabled={pinLoading || pinInput.replace(/[\s-]+/g, '').length < 4}
                className="w-full py-4 rounded-2xl bg-[#0B3954] hover:bg-[#104768] text-white text-[16px] font-semibold transition-colors cursor-pointer disabled:opacity-40"
              >
                {pinLoading ? 'Kontrol ediliyor…' : 'Oturuma Katıl'}
              </button>
            </form>
          </div>
        </main>
      </div>
    );
  }

  const votedCount = data.peerWorks.filter((w) => w.myScore !== null).length;
  const remainingCount = data.peerWorks.length - votedCount;

  // STAGE 2: "Giriş başarılı" Confirmation & Start Voting Lobby
  if (!enteredVoting) {
    return (
      <div className="min-h-dvh w-full bg-white md:bg-[#F5F7FA] flex flex-col">
        <header className="h-14 px-5 bg-white border-b border-neutral-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <img src="/caku-logo.png" alt="ÇAKÜ" className="w-8 h-8 object-contain shrink-0" />
            <span className="text-[14px] font-semibold text-neutral-900 truncate">
              {data.sessionTitle}
            </span>
          </div>
          <span className="flex items-center gap-1.5 text-[12px] text-neutral-500">
            <span
              className={`w-2 h-2 rounded-full ${connected ? 'bg-emerald-500' : 'bg-neutral-300'}`}
            />
            {connected ? 'Canlı' : 'Bağlanıyor'}
          </span>
        </header>

        <main className="flex-1 flex flex-col justify-center px-6 py-10 md:max-w-md md:mx-auto w-full">
          <div className="md:bg-white md:rounded-3xl md:shadow-sm md:border md:border-neutral-200/80 md:p-8 space-y-6 text-center">
            <div className="w-16 h-16 mx-auto rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="w-9 h-9" />
            </div>

            <div className="space-y-1.5">
              <div className="text-[12px] font-semibold text-[#4F86B0]">{data.sessionTitle}</div>
              <h1 className="text-[24px] font-bold text-neutral-900">Giriş başarılı</h1>
              <p className="text-[15px] text-neutral-500">
                {user.full_name} · <span className="font-mono text-[13px]">{user.student_no}</span>
              </p>
            </div>

            {data.votingOpen ? (
              <div className="space-y-4 pt-2">
                <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-emerald-50 text-emerald-700 text-[13px] font-semibold">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  Oylama şu an açık
                </div>

                <p className="text-[14px] text-neutral-600">
                  {data.peerWorks.length === 0
                    ? 'Henüz oylanacak ödev yüklenmedi. Yüklendiğinde otomatik görünecek.'
                    : remainingCount > 0
                    ? `${remainingCount} adet ödev puanlamanı bekliyor.`
                    : 'Tüm ödevlerin puanlamasını tamamladın.'}
                </p>

                <button
                  type="button"
                  onClick={() => enterPortal('vote')}
                  className="w-full inline-flex items-center justify-center gap-2.5 py-4 rounded-2xl bg-[#0B3954] hover:bg-[#104768] text-white text-[16px] font-semibold transition-colors cursor-pointer"
                >
                  <Play className="w-5 h-5 fill-current" />
                  Oylamaya Başla
                </button>

                <button
                  type="button"
                  onClick={() => enterPortal('mine')}
                  className="w-full py-3 rounded-xl text-[14px] font-medium text-[#4F86B0] hover:bg-[#F4F8FB] cursor-pointer"
                >
                  Puanlarımı Gör
                </button>
              </div>
            ) : (
              <div className="space-y-4 pt-2">
                <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-amber-50 text-amber-800 text-[13px] font-semibold">
                  <Clock className="w-4 h-4" />
                  Oylama henüz başlamadı
                </div>

                <p className="text-[14px] text-neutral-600 leading-relaxed">
                  Oturuma başarıyla katıldın. Öğretmen oylamayı başlattığında{' '}
                  <strong className="text-neutral-900">Oylamaya Başla</strong> butonu burada
                  açılacak.
                </p>

                <button
                  type="button"
                  disabled={refreshing}
                  onClick={handleManualRefresh}
                  className="w-full inline-flex items-center justify-center gap-2 py-3.5 rounded-2xl bg-[#0B3954] hover:bg-[#104768] text-white text-[15px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                  {refreshing ? 'Kontrol ediliyor…' : 'Durumu Yenile'}
                </button>

                <button
                  type="button"
                  onClick={() => enterPortal('mine')}
                  className="w-full py-3 rounded-xl bg-[#F5F7FA] hover:bg-[#EBF3F9] text-[#0B3954] text-[14px] font-semibold cursor-pointer"
                >
                  Puanlarımı Gör
                </button>
              </div>
            )}
          </div>
        </main>
      </div>
    );
  }

  const isLocked = activeWork !== null && activeWork.myScore !== null;
  const currentLetter = scoreToLetter(isLocked ? activeWork?.myScore : numericScore);
  const myGeneralLetter = scoreToLetter(data.generalAverage);

  const basePct = tab === 'mine' ? 0 : -50;
  const trackTransform = `translate3d(calc(${basePct}% + ${dragOffset}px), 0, 0)`;

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      className="min-h-dvh w-full md:max-w-5xl md:mx-auto px-0 md:px-5 pt-0 md:pt-3 flex flex-col bg-white md:bg-transparent overflow-x-hidden select-none sm:select-auto"
    >
      {/* Hamburger Slide-Over Menu for Student */}
      <div
        className={`fixed inset-0 z-50 transition ${
          menuOpen ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
      >
        <div
          onClick={() => setMenuOpen(false)}
          className={`absolute inset-0 bg-black/40 transition-opacity duration-300 ${
            menuOpen ? 'opacity-100' : 'opacity-0'
          }`}
        />
        <div
          className={`absolute left-0 top-0 h-full w-[80%] max-w-[300px] bg-white shadow-2xl transition-transform duration-300 flex flex-col ${
            menuOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="flex items-center justify-between px-5 py-5 border-b border-neutral-100">
            <div className="flex items-center gap-3 min-w-0">
              <img src="/caku-logo.png" alt="ÇAKÜ" className="w-10 h-10 object-contain shrink-0" />
              <div className="min-w-0">
                <div className="text-[15px] font-semibold text-neutral-900 truncate">
                  {user.full_name}
                </div>
                <div className="font-mono text-[12px] text-neutral-500">{user.student_no}</div>
                <div className="text-[11px] text-[#4F86B0] font-medium truncate mt-0.5">
                  {data.sessionTitle}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              className="p-2 rounded-xl text-neutral-400 hover:bg-neutral-100 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-3 space-y-1.5">
            <button
              type="button"
              onClick={() => {
                setTab('vote');
                setMenuOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-[15px] font-medium cursor-pointer ${
                tab === 'vote' ? 'bg-[#0B3954] text-white' : 'text-neutral-700 hover:bg-neutral-100'
              }`}
            >
              <span className="flex items-center gap-3">
                <ClipboardCheck className="w-5 h-5" />
                Ödev Puanla
              </span>
              <span
                className={`font-mono text-[12px] px-2 py-0.5 rounded-full ${
                  tab === 'vote' ? 'bg-white/20 text-white' : 'bg-neutral-100 text-neutral-600'
                }`}
              >
                {remainingCount} kaldı
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setTab('mine');
                setMenuOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-[15px] font-medium cursor-pointer ${
                tab === 'mine' ? 'bg-[#0B3954] text-white' : 'text-neutral-700 hover:bg-neutral-100'
              }`}
            >
              <span className="flex items-center gap-3">
                <Award className="w-5 h-5" />
                Puanlarım & Ortalamam
              </span>
              <span
                className={`font-mono text-[12px] px-2 py-0.5 rounded-full ${
                  tab === 'mine' ? 'bg-white/20 text-white' : 'bg-[#EBF3F9] text-[#0B3954]'
                }`}
              >
                {formatScore(data.generalAverage)}
              </span>
            </button>
          </div>

          <div className="mt-auto px-5 py-4 border-t border-neutral-100 text-[12px] text-neutral-500 flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${connected ? 'bg-emerald-500' : 'bg-neutral-300'}`}
            />
            {connected ? 'Canlı bağlı' : 'Bağlanıyor…'} · {votedCount}/{data.peerWorks.length} oy
          </div>
        </div>
      </div>

      {/* Slim Crisp Top Bar (48px) with Hamburger Menu + Clear Icons */}
      <div className="flex items-center justify-between gap-2 px-3 md:px-0 h-12 bg-white md:bg-transparent border-b border-neutral-200 md:border-none shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            className="p-2 -ml-1 rounded-xl text-neutral-700 hover:bg-neutral-100 cursor-pointer shrink-0"
            aria-label="Menüyü aç"
          >
            <Menu className="w-5 h-5" />
          </button>

          {tab === 'vote' && activeWork ? (
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono text-[14px] font-bold text-[#0B3954]">
                {activeIdx + 1}/{data.peerWorks.length}
              </span>
              <span className="font-mono text-[13px] text-neutral-500 truncate">
                {activeWork.anonymous_code}
              </span>
              {activeWork.version > 1 && (
                <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900">
                  v{activeWork.version}
                </span>
              )}
            </div>
          ) : (
            <span className="text-[15px] font-semibold text-neutral-900 truncate">Puanlarım</span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={refreshing}
            onClick={handleManualRefresh}
            className="p-2 rounded-xl text-neutral-600 hover:bg-[#F5F7FA] hover:text-[#0B3954] cursor-pointer disabled:opacity-50"
            title="Yenile"
            aria-label="Yenile"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
          <div className="flex items-center gap-1 mr-1" aria-hidden="true">
            <span
              className={`h-1.5 rounded-full transition-all duration-300 ${
                tab === 'mine' ? 'w-4 bg-[#0B3954]' : 'w-1.5 bg-neutral-300'
              }`}
            />
            <span
              className={`h-1.5 rounded-full transition-all duration-300 ${
                tab === 'vote' ? 'w-4 bg-[#0B3954]' : 'w-1.5 bg-neutral-300'
              }`}
            />
          </div>
          <button
            type="button"
            onClick={() => setTab(tab === 'vote' ? 'mine' : 'vote')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[13px] font-semibold transition-colors cursor-pointer ${
              tab === 'mine'
                ? 'bg-[#0B3954] text-white'
                : 'bg-[#EBF3F9] text-[#0B3954] hover:bg-[#DCEAF5]'
            }`}
          >
            {tab === 'vote' ? (
              <>
                <Award className="w-4 h-4" />
                <span>Puanlarım</span>
              </>
            ) : (
              <>
                <ClipboardCheck className="w-4 h-4" />
                <span>Puanla</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Live Finger-Tracking 2-Pane Carousel */}
      <div className="flex-1 w-full overflow-hidden">
        <div
          style={{
            transform: trackTransform,
            transition: isDragging ? 'none' : 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1)',
            willChange: 'transform',
          }}
          className="flex w-[200%] items-start"
        >
          {/* PANE 0 (LEFT): PUANLARIM */}
          <div className="w-1/2 shrink-0 pb-12 md:mt-3">
            <div className="bg-[#0B3954] text-white px-5 py-6 md:rounded-2xl flex items-center justify-between">
              <div>
                <div className="text-[13px] text-white/75 font-medium">Genel Ortalaman</div>
                <div className="text-[15px] font-semibold mt-0.5">{user.full_name}</div>
                <div className="text-[12px] font-mono text-white/60">{user.student_no}</div>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-[36px] font-bold leading-none">
                  {formatScore(data.generalAverage)}
                </span>
                <span className="px-2.5 py-1 rounded-xl font-mono text-[14px] font-bold bg-white/15 text-white">
                  {myGeneralLetter.letter}
                </span>
              </div>
            </div>

            {data.myWorks.length === 0 ? (
              <div className="py-16 px-4 text-center text-[15px] text-neutral-400">
                Adınıza yüklenmiş ödev bulunmuyor.
              </div>
            ) : (
              <div className="divide-y divide-neutral-200 bg-white md:rounded-2xl md:shadow-sm md:mt-4">
                {data.myWorks.map((w) => {
                  const pct =
                    w.expectedPeers > 0 ? Math.round((w.voteCount / w.expectedPeers) * 100) : 0;
                  const wLetter = scoreToLetter(w.average);
                  return (
                    <div key={w.id} className="px-4 py-5 space-y-3.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[12px] font-semibold px-2 py-0.5 rounded-lg bg-[#EBF3F9] text-[#0B3954]">
                              {w.anonymous_code}
                            </span>
                            {w.groupSize && w.groupSize > 1 && (
                              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#0B3954] text-white">
                                Grup · {w.groupSize} kişi
                              </span>
                            )}
                            {w.version > 1 && (
                              <span className="font-mono text-[11px] text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded-md">
                                v{w.version}
                              </span>
                            )}
                          </div>
                          <h3 className="text-[16px] font-semibold text-neutral-900 truncate mt-1">
                            {w.title}
                          </h3>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono text-[24px] font-bold text-[#0B3954]">
                            {formatScore(w.average)}
                          </span>
                          <span
                            className={`px-2.5 py-1 rounded-lg font-mono text-[12px] font-bold ${wLetter.badgeClass}`}
                          >
                            {wLetter.letter}
                          </span>
                          <button
                            type="button"
                            onClick={() => setPreviewMineId(previewMineId === w.id ? null : w.id)}
                            className="p-2.5 rounded-xl bg-neutral-100 text-neutral-700 hover:bg-[#EBF3F9] hover:text-[#0B3954] cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="flex justify-between text-[13px] font-medium text-neutral-600">
                          <span>
                            Henüz{' '}
                            <strong className="font-mono text-[#0B3954]">
                              {w.remainingPeers} kişi
                            </strong>{' '}
                            puanlamadı
                          </span>
                          <span className="font-mono text-neutral-400">
                            {w.voteCount}/{w.expectedPeers} (%{pct})
                          </span>
                        </div>
                        <div className="w-full h-2 bg-neutral-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#0B3954] rounded-full transition-all duration-300"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>

                      {previewMineId === w.id && (
                        <FileViewer files={w.files} anonymousMode={false} />
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="py-5 text-center text-[13px] text-neutral-400">
              ← Puanlamaya dönmek için sola kaydırın
            </div>
          </div>

          {/* PANE 1 (RIGHT): PUANLA */}
          <div className="w-1/2 shrink-0 pb-32 md:mt-2">
            {data.peerWorks.length === 0 ? (
              <div className="min-h-[60dvh] flex flex-col items-center justify-center px-6 text-center space-y-2">
                <img src="/caku-logo.png" alt="ÇAKÜ" className="w-14 h-14 opacity-80 mb-1" />
                <div className="text-[17px] font-semibold text-neutral-900">
                  Henüz yüklü ödev yok
                </div>
                <p className="text-[14px] text-neutral-500">
                  Öğretim üyesi ödev yüklediğinde otomatik olarak burada açılır.
                </p>
              </div>
            ) : (
              activeWork && (
                <FileViewer
                  files={activeWork.files}
                  anonymousMode={true}
                  fillViewport={true}
                  hideFirstPage={data.hideFirstPage}
                />
              )
            )}
          </div>
        </div>
      </div>

      {/* Fixed Bottom Scoring Bar */}
      {activeWork && (
        <div
          className={`fixed bottom-0 inset-x-0 z-30 bg-white border-t border-neutral-200 shadow-[0_-6px_24px_rgba(0,0,0,0.06)] transition-transform duration-300 ${
            tab === 'vote' ? 'translate-y-0' : 'translate-y-full pointer-events-none'
          }`}
        >
          <div className="max-w-3xl mx-auto px-3 pt-2.5 pb-[max(12px,env(safe-area-inset-bottom))]">
            {voteError && (
              <div className="mb-2 px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-700 text-[12px] font-medium flex items-center justify-between gap-2">
                <span>{voteError}</span>
                <button
                  type="button"
                  onClick={() => setVoteError(null)}
                  className="p-0.5 text-red-500 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {isLocked ? (
              <div className="flex items-center justify-between gap-3 py-1">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#EBF3F9] text-[#0B3954] flex items-center justify-center shrink-0">
                    <Lock className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[18px] font-bold text-[#0B3954]">
                        {formatScore(activeWork.myScore)}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-lg font-mono text-[12px] font-bold ${currentLetter.badgeClass}`}
                      >
                        {currentLetter.letter}
                      </span>
                    </div>
                    <div className="text-[12px] text-neutral-500">
                      Puan kilitli · Değiştirilemez
                    </div>
                  </div>
                </div>

                {remainingCount > 0 ? (
                  <button
                    type="button"
                    onClick={goToNextPending}
                    className="inline-flex items-center gap-1.5 px-4 py-3 rounded-xl bg-[#0B3954] hover:bg-[#104768] text-white text-[14px] font-semibold shrink-0 cursor-pointer"
                  >
                    Sonraki ({remainingCount})
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <span className="px-3.5 py-2 rounded-xl bg-[#EBF3F9] text-[#0B3954] text-[13px] font-semibold shrink-0">
                    Tümü puanlandı
                  </span>
                )}
              </div>
            ) : !data.votingOpen ? (
              <div className="py-3 text-center text-[14px] font-semibold text-amber-900 bg-amber-50 rounded-xl">
                Oylama şu anda durduruldu
              </div>
            ) : (
              <form onSubmit={requestConfirmVote} className="space-y-2.5">
                <div className="grid grid-cols-6 gap-1.5">
                  {PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setScoreInput(String(p))}
                      className={`py-2 rounded-xl font-mono text-[13px] font-semibold transition-colors cursor-pointer ${
                        numericScore === p
                          ? 'bg-[#0B3954] text-white'
                          : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1.5 bg-[#F8FAFC] rounded-xl px-2.5 py-1.5 border border-neutral-300 focus-within:bg-white focus-within:border-[#0B3954]">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      inputMode="numeric"
                      placeholder="0-100"
                      value={scoreInput}
                      onChange={(e) => setScoreInput(e.target.value)}
                      className="w-16 bg-transparent font-mono text-[18px] font-bold text-neutral-900 focus:outline-none text-center"
                    />
                    <span
                      className={`px-2.5 py-1 rounded-lg font-mono text-[13px] font-bold min-w-[40px] text-center ${currentLetter.badgeClass}`}
                    >
                      {currentLetter.letter}
                    </span>
                  </div>

                  <button
                    type="submit"
                    disabled={saving || numericScore === null}
                    className="flex-1 py-3 px-5 rounded-xl bg-[#0B3954] hover:bg-[#104768] text-white font-semibold text-[15px] inline-flex items-center justify-center gap-2 disabled:opacity-40 cursor-pointer transition-colors"
                  >
                    <Send className="w-4 h-4" />
                    Gönder
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Optional Mobile Landscape Rotation Tip */}
      {showRotateTip && tab === 'vote' && data.peerWorks.length > 0 && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={dismissRotateTip}
        >
          <div
            className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl p-6 space-y-5 shadow-2xl text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-16 h-16 mx-auto rounded-2xl bg-[#EBF3F9] text-[#0B3954] flex items-center justify-center relative">
              <Smartphone className="w-8 h-8 -rotate-90" />
              <RotateCw className="w-4 h-4 text-[#4F86B0] absolute top-2 right-2" />
            </div>

            <div className="space-y-2">
              <h3 className="text-[19px] font-bold text-neutral-900">
                Telefonu Sola Çevirebilirsiniz
              </h3>
              <p className="text-[14px] text-neutral-600 leading-relaxed">
                Sunum ve proje paftalarını daha büyük ve okunaklı görmek için isteğe bağlı olarak
                telefonunuzu <strong>sola çevirerek (yatay)</strong> inceleyebilirsiniz.
              </p>
            </div>

            <button
              type="button"
              onClick={dismissRotateTip}
              className="w-full py-3.5 rounded-2xl bg-[#0B3954] hover:bg-[#104768] text-white text-[15px] font-semibold cursor-pointer"
            >
              Anladım, Devam Et
            </button>
          </div>
        </div>
      )}

      {/* Confirmation Dialog */}
      {showConfirm && activeWork && numericScore !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => !saving && setShowConfirm(false)}
        >
          <div
            className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl p-6 space-y-5 shadow-2xl text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-2">
              <div className="inline-block px-3 py-1 rounded-lg bg-[#EBF3F9] text-[#0B3954] font-mono text-[12px] font-semibold">
                {activeWork.anonymous_code}
                {activeWork.version > 1 ? ` · v${activeWork.version}` : ''}
              </div>
              <h3 className="text-[18px] font-semibold text-neutral-900">
                Puanı göndermeye emin misin?
              </h3>
              <div className="py-2 flex items-center justify-center gap-3">
                <span className="font-mono text-[44px] font-bold text-[#0B3954] leading-none">
                  {numericScore}
                </span>
                <span
                  className={`px-3 py-1 rounded-xl font-mono text-[15px] font-bold ${currentLetter.badgeClass}`}
                >
                  {currentLetter.letter}
                </span>
              </div>
              <p className="text-[13px] text-neutral-500">
                Gönderdikten sonra bu puan kilitlenir ve değiştirilemez.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => setShowConfirm(false)}
                className="py-3 px-4 rounded-xl bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-[15px] font-semibold cursor-pointer"
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={confirmAndSubmitVote}
                className="py-3 px-4 rounded-xl bg-[#0B3954] hover:bg-[#104768] text-white text-[15px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Check className="w-4 h-4" />
                {saving ? 'Gönderiliyor…' : 'Evet, Gönder'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
