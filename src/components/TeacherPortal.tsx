import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  FileText,
  FileUp,
  Hash,
  ListChecks,
  Lock,
  LogOut,
  Maximize2,
  Menu,
  Pause,
  Pencil,
  Play,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  Unlock,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  apiFetch,
  formatFileSize,
  formatScore,
  formatTimeShort,
  getCsvExportUrl,
  scoreToLetter,
  uploadFilesViaBlobIfEnabled,
} from '../api';
import { navigate } from '../router';
import { TeacherDashboardData, TeacherWork } from '../types';
import { useRealtime } from '../hooks/useRealtime';
import { FileViewer } from './FileViewer';

type TeacherTab = 'upload' | 'works' | 'results' | 'votes' | 'students';
const PAGE_SIZE = 25;

export const TeacherPortal: React.FC<{ pathname: string }> = ({ pathname }) => {
  const [data, setData] = useState<TeacherDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const tab: TeacherTab =
    pathname === '/ogretmen/odevler'
      ? 'works'
      : pathname === '/ogretmen/puanlar'
      ? 'results'
      : pathname === '/ogretmen/oylar'
      ? 'votes'
      : pathname === '/ogretmen/ogrenciler'
      ? 'students'
      : 'upload';

  const setTab = (next: TeacherTab) => {
    const map: Record<TeacherTab, string> = {
      upload: '/ogretmen/yukle',
      works: '/ogretmen/odevler',
      results: '/ogretmen/puanlar',
      votes: '/ogretmen/oylar',
      students: '/ogretmen/ogrenciler',
    };
    navigate(map[next]);
  };

  // Upload state (supports 1 student OR multi-student group project + auto-detect from filename)
  const [selectedStudentIds, setSelectedStudentIds] = useState<number[]>([]);
  const [studentPickerQuery, setStudentPickerQuery] = useState('');
  const [autoMatchedInfo, setAutoMatchedInfo] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);

  // General Session / Course Title state
  const [sessionTitleInput, setSessionTitleInput] = useState('');
  const [savingSessionTitle, setSavingSessionTitle] = useState(false);

  // Anti-sabotage filter on Results
  const [onlySuspicious, setOnlySuspicious] = useState(false);

  // Demo bulk upload + Reset + Upload + Generic Action confirmation modals
  const [demoType, setDemoType] = useState<'pdf' | 'jpg' | 'pptx' | 'mixed'>('pdf');
  const [demoPerStudent, setDemoPerStudent] = useState<1 | 2>(1);
  const [demoLoading, setDemoLoading] = useState(false);
  const [showDemoModal, setShowDemoModal] = useState(false);
  const [showResetWorksModal, setShowResetWorksModal] = useState(false);
  const [resettingWorks, setResettingWorks] = useState(false);
  const [showUploadConfirmModal, setShowUploadConfirmModal] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    subtitle?: string;
    body: string;
    confirmLabel: string;
    tone: 'primary' | 'danger' | 'warning';
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Infinite scroll pagination (renders 25 items at a time for 200+ students smoothly)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  // Notice banner
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

  // Preview & Drilldown
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [expandedStudentId, setExpandedStudentId] = useState<number | null>(null);
  const [search, setSearch] = useState('');

  // Work Update Modal
  const [editingWork, setEditingWork] = useState<TeacherWork | null>(null);
  const [editWorkTitle, setEditWorkTitle] = useState('');
  const [editWorkFiles, setEditWorkFiles] = useState<File[]>([]);
  const [confirmResetVotes, setConfirmResetVotes] = useState(false);
  const [updatingWork, setUpdatingWork] = useState(false);
  const [editWorkError, setEditWorkError] = useState<string | null>(null);

  // Student CRUD state
  const [showAddStudentForm, setShowAddStudentForm] = useState(false);
  const [newStOrder, setNewStOrder] = useState('');
  const [newStNo, setNewStNo] = useState('');
  const [newStName, setNewStName] = useState('');
  const [addingStudent, setAddingStudent] = useState(false);

  const [editingStudentId, setEditingStudentId] = useState<number | null>(null);
  const [editStOrder, setEditStOrder] = useState('');
  const [editStNo, setEditStNo] = useState('');
  const [editStName, setEditStName] = useState('');
  const [savingStudent, setSavingStudent] = useState(false);

  // Classroom Voting PIN (Board Code)
  const [boardOpen, setBoardOpen] = useState(false);
  const [pinBusy, setPinBusy] = useState(false);
  const [customPinMode, setCustomPinMode] = useState(false);
  const [customPinVal, setCustomPinVal] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  const formatPin = (p: string) =>
    p.length === 6 ? `${p.slice(0, 3)} ${p.slice(3)}` : p;

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<TeacherDashboardData>('/api/teacher/dashboard');
      setData(res);
      setSessionTitleInput((prev) => (prev === '' ? res.sessionTitle : prev));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Reset pagination count when switching tab or search query
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
    if (tab !== 'results') setOnlySuspicious(false);
  }, [tab, search]);

  // Auto-load next 25 items as the teacher scrolls down
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((prev) => prev + PAGE_SIZE);
        }
      },
      { rootMargin: '260px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [tab, search, visibleCount, data?.works.length, data?.students.length, data?.votes.length]);

  const { connected, mode: realtimeMode } = useRealtime(true, () => load());

  async function handleManualRefresh() {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }

  async function handleSaveSessionTitle(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = sessionTitleInput.trim();
    if (!trimmed) return;
    setSavingSessionTitle(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ sessionTitle: string }>('/api/teacher/session-title', {
        method: 'POST',
        body: JSON.stringify({ title: trimmed }),
      });
      setSessionTitleInput(res.sessionTitle);
      setNotice({ kind: 'info', text: `Genel ders/oturum adı güncellendi: ${res.sessionTitle}` });
      await load();
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message });
    } finally {
      setSavingSessionTitle(false);
    }
  }

  async function toggleSetting(patch: {
    deviceLockEnabled?: boolean;
    olympicAverage?: boolean;
    hideFirstPage?: boolean;
  }) {
    try {
      await apiFetch('/api/teacher/settings', {
        method: 'POST',
        body: JSON.stringify(patch),
      });
      await load();
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message });
    }
  }

  async function unlockStudent(id: number) {
    try {
      const res = await apiFetch<{ message: string }>(`/api/teacher/students/${id}/unlock`, {
        method: 'POST',
      });
      setNotice({ kind: 'info', text: res.message });
      await load();
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message });
    }
  }

  function unlockAllStudents() {
    setConfirmDialog({
      title: 'Tüm Cihaz Kilitlerini Aç',
      subtitle: 'Oturum doğrulaması sıfırlanacak',
      body: `Kilitli olan ${data?.lockedCount ?? 0} öğrencinin cihaz kilidi açılacak. Öğrenciler tahta kodunu tekrar girerek katılabilecek. Emin misiniz?`,
      confirmLabel: 'Evet, Kilitleri Aç',
      tone: 'warning',
      onConfirm: async () => {
        await apiFetch('/api/teacher/students/unlock-all', { method: 'POST' });
        setNotice({ kind: 'info', text: 'Tüm öğrenci cihaz kilitleri açıldı.' });
        await load();
      },
    });
  }

  function purgeStudentVotes(id: number, name: string) {
    setConfirmDialog({
      title: 'Öğrencinin Tüm Oylarını Sil',
      subtitle: name,
      body: `${name} öğrencisinin verdiği TÜM oylar kalıcı olarak silinecek ve sınıf ortalamaları yeniden hesaplanacak. Emin misiniz?`,
      confirmLabel: 'Evet, Tüm Oylarını Sil',
      tone: 'danger',
      onConfirm: async () => {
        const res = await apiFetch<{ message: string }>(`/api/teacher/students/${id}/votes`, {
          method: 'DELETE',
        });
        setNotice({ kind: 'info', text: res.message });
        await load();
      },
    });
  }

  function findStudentIdsInText(text: string): number[] {
    if (!data || !text) return [];
    const found: number[] = [];
    for (const s of data.students) {
      if (s.student_no && text.includes(s.student_no) && !found.includes(s.id)) {
        found.push(s.id);
      }
    }
    return found;
  }

  function handleSelectUploadFiles(picked: File[]) {
    const sliced = picked.slice(0, 10);
    setFiles(sliced);
    if (sliced.length === 0) {
      setAutoMatchedInfo(null);
      return;
    }
    const combinedNames = sliced.map((f) => f.name).join(' ');
    const matchedIds = findStudentIdsInText(combinedNames);
    if (matchedIds.length > 0) {
      setSelectedStudentIds((prev) => Array.from(new Set([...prev, ...matchedIds])));
      setAutoMatchedInfo(
        matchedIds.length > 1
          ? `Dosya adından ${matchedIds.length} öğrenci otomatik bulundu (Grup Ödevi).`
          : `Dosya adından 1 öğrenci otomatik bulundu.`
      );
    } else {
      setAutoMatchedInfo(null);
    }
  }

  function addStudentsFromSearchNumbers() {
    const matchedIds = findStudentIdsInText(studentPickerQuery);
    if (matchedIds.length > 0) {
      setSelectedStudentIds((prev) => Array.from(new Set([...prev, ...matchedIds])));
      setStudentPickerQuery('');
    }
  }

  function toggleSelectedStudent(id: number) {
    setSelectedStudentIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function toggleVoting() {
    if (!data) return;
    const willOpen = !data.votingOpen;
    setConfirmDialog({
      title: willOpen ? 'Oylamayı Başlat' : 'Oylamayı Durdur',
      subtitle: data.sessionTitle,
      body: willOpen
        ? `Oylama tüm sınıf için açılacak. Kodu giren öğrencilerin ekranında "Oylamaya Başla" butonu anında aktif olacak. Emin misiniz?`
        : `Oylama durdurulacak ve öğrenciler yeni puan gönderemeyecek (mevcut oylar korunur). Emin misiniz?`,
      confirmLabel: willOpen ? 'Evet, Oylamayı Başlat' : 'Evet, Oylamayı Durdur',
      tone: willOpen ? 'primary' : 'warning',
      onConfirm: async () => {
        await apiFetch('/api/teacher/voting', {
          method: 'POST',
          body: JSON.stringify({ votingOpen: willOpen }),
        });
        await load();
      },
    });
  }

  async function executeRegeneratePin(customPin?: string) {
    setPinBusy(true);
    setPinError(null);
    try {
      const res = await apiFetch<{ votingPin: string }>('/api/teacher/pin', {
        method: 'POST',
        body: JSON.stringify(customPin ? { pin: customPin } : {}),
      });
      setCustomPinMode(false);
      setCustomPinVal('');
      setNotice({
        kind: 'info',
        text: `Yeni oylama numarası: ${formatPin(res.votingPin)}. Öğrenciler bu numarayı girerek katılacak.`,
      });
      await load();
    } catch (err: any) {
      setPinError(err.message);
    } finally {
      setPinBusy(false);
    }
  }

  function regeneratePin(customPin?: string) {
    if (data && data.joinedCount > 0) {
      setConfirmDialog({
        title: 'Yeni Oylama Numarası Oluştur',
        subtitle: `${data.joinedCount} öğrenci mevcut kodla bağlı`,
        body: `Yeni kod oluşturduğunuzda mevcut ${data.joinedCount} öğrencinin kod doğrulaması ve cihaz kilidi sıfırlanır; herkesin yeni tahta kodunu girmesi gerekir. Devam etmek istediğinize emin misiniz?`,
        confirmLabel: 'Evet, Yeni Kod Üret',
        tone: 'warning',
        onConfirm: () => executeRegeneratePin(customPin),
      });
      return;
    }
    executeRegeneratePin(customPin);
  }

  function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (selectedStudentIds.length === 0 || files.length === 0) return;
    setShowUploadConfirmModal(true);
  }

  async function confirmAndUploadWork() {
    if (selectedStudentIds.length === 0 || files.length === 0) return;
    setUploading(true);
    setNotice(null);
    try {
      const blobFiles = await uploadFilesViaBlobIfEnabled(files);
      let res: { anonymous_code: string; message?: string };
      if (blobFiles) {
        res = await apiFetch('/api/teacher/works', {
          method: 'POST',
          body: JSON.stringify({
            student_ids: selectedStudentIds,
            title: title.trim(),
            blob_files: blobFiles,
          }),
        });
      } else {
        const fd = new FormData();
        fd.append('student_ids', JSON.stringify(selectedStudentIds));
        fd.append('title', title.trim());
        for (const f of files) fd.append('files', f);
        res = await apiFetch('/api/teacher/works', {
          method: 'POST',
          body: fd,
        });
      }
      setShowUploadConfirmModal(false);
      setNotice({
        kind: 'info',
        text: res.message || `Ödev ${res.anonymous_code} koduyla yüklendi.`,
      });
      setTitle('');
      setFiles([]);
      setSelectedStudentIds([]);
      setStudentPickerQuery('');
      setAutoMatchedInfo(null);
      await load();
    } catch (err: any) {
      setShowUploadConfirmModal(false);
      setNotice({ kind: 'error', text: err.message });
    } finally {
      setUploading(false);
    }
  }

  function openEditWork(w: TeacherWork) {
    setEditingWork(w);
    setEditWorkTitle(w.title);
    setEditWorkFiles([]);
    setConfirmResetVotes(false);
    setEditWorkError(null);
  }

  async function handleUpdateWork(e: React.FormEvent) {
    e.preventDefault();
    if (!editingWork || !data) return;

    const needsResetConfirm = data.votingOpen || editingWork.voteCount > 0;
    if (needsResetConfirm && !confirmResetVotes) {
      setEditWorkError(
        'Devam etmek için mevcut oyların sıfırlanacağını ve ödevin tekrar puanlamaya açılacağını onaylayın.'
      );
      return;
    }

    setUpdatingWork(true);
    setEditWorkError(null);
    try {
      const blobFiles =
        editWorkFiles.length > 0 ? await uploadFilesViaBlobIfEnabled(editWorkFiles) : null;
      let res: { message: string };
      if (blobFiles) {
        res = await apiFetch(`/api/teacher/works/${editingWork.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            title: editWorkTitle.trim() || editingWork.title,
            confirm_reset_votes: confirmResetVotes,
            blob_files: blobFiles,
          }),
        });
      } else {
        const fd = new FormData();
        fd.append('title', editWorkTitle.trim() || editingWork.title);
        if (confirmResetVotes) fd.append('confirm_reset_votes', 'true');
        for (const f of editWorkFiles) fd.append('files', f);

        res = await apiFetch(`/api/teacher/works/${editingWork.id}`, {
          method: 'PUT',
          body: fd,
        });
      }
      setEditingWork(null);
      setNotice({ kind: 'info', text: res.message });
      await load();
    } catch (err: any) {
      setEditWorkError(err.message);
    } finally {
      setUpdatingWork(false);
    }
  }

  async function confirmDemoSeed() {
    setDemoLoading(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/teacher/demo-seed', {
        method: 'POST',
        body: JSON.stringify({ fileType: demoType, perStudent: demoPerStudent }),
      });
      setShowDemoModal(false);
      setNotice({ kind: 'info', text: res.message });
      await load();
    } catch (err: any) {
      setShowDemoModal(false);
      setNotice({ kind: 'error', text: err.message });
    } finally {
      setDemoLoading(false);
    }
  }

  async function confirmClearAllWorks() {
    setResettingWorks(true);
    setNotice(null);
    try {
      await apiFetch('/api/teacher/works', { method: 'DELETE' });
      setShowResetWorksModal(false);
      setNotice({ kind: 'info', text: 'Tüm ödevler ve oylar sıfırlandı.' });
      await load();
    } catch (err: any) {
      setShowResetWorksModal(false);
      setNotice({ kind: 'error', text: err.message });
    } finally {
      setResettingWorks(false);
    }
  }

  function deleteWork(id: number) {
    const w = data?.works.find((x) => x.id === id);
    setConfirmDialog({
      title: 'Ödevi Sil',
      subtitle: w ? `${w.anonymous_code} · ${w.student_name}` : undefined,
      body: 'Bu ödev, dosyaları ve ödeve verilmiş tüm oylar kalıcı olarak silinecek. Emin misiniz?',
      confirmLabel: 'Evet, Ödevi Sil',
      tone: 'danger',
      onConfirm: async () => {
        await apiFetch(`/api/teacher/works/${id}`, { method: 'DELETE' });
        setNotice({ kind: 'info', text: 'Ödev silindi.' });
        await load();
      },
    });
  }

  function deleteVote(id: number) {
    setConfirmDialog({
      title: 'Oy Kaydını Sil',
      body: 'Seçilen oy kaydı silinecek ve ilgili ödevin ortalaması yeniden hesaplanacak. Emin misiniz?',
      confirmLabel: 'Evet, Oyu Sil',
      tone: 'danger',
      onConfirm: async () => {
        await apiFetch(`/api/teacher/votes/${id}`, { method: 'DELETE' });
        setNotice({ kind: 'info', text: 'Oy kaydı silindi.' });
        await load();
      },
    });
  }

  async function handleAddStudent(e: React.FormEvent) {
    e.preventDefault();
    setAddingStudent(true);
    setNotice(null);
    try {
      await apiFetch('/api/teacher/students', {
        method: 'POST',
        body: JSON.stringify({
          order_no: newStOrder.trim() || undefined,
          student_no: newStNo.trim(),
          full_name: newStName.trim(),
        }),
      });
      setNewStOrder('');
      setNewStNo('');
      setNewStName('');
      setShowAddStudentForm(false);
      setNotice({ kind: 'info', text: 'Yeni öğrenci listeye eklendi.' });
      await load();
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message });
    } finally {
      setAddingStudent(false);
    }
  }

  function startEditStudent(s: TeacherDashboardData['students'][number]) {
    setEditingStudentId(s.id);
    setEditStOrder(s.order_no !== null ? String(s.order_no) : '');
    setEditStNo(s.student_no);
    setEditStName(s.full_name);
  }

  async function saveEditStudent(id: number) {
    setSavingStudent(true);
    setNotice(null);
    try {
      await apiFetch(`/api/teacher/students/${id}`, {
        method: 'PUT',
        body: JSON.stringify({
          order_no: editStOrder.trim(),
          student_no: editStNo.trim(),
          full_name: editStName.trim(),
        }),
      });
      setEditingStudentId(null);
      setNotice({ kind: 'info', text: 'Öğrenci bilgileri güncellendi.' });
      await load();
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message });
    } finally {
      setSavingStudent(false);
    }
  }

  function handleDeleteStudent(id: number, name: string) {
    setConfirmDialog({
      title: 'Öğrenciyi Sil',
      subtitle: name,
      body: `${name} kaydı ve bu öğrenciye ait bireysel ödev/oy kayıtları kalıcı olarak silinecek. Emin misiniz?`,
      confirmLabel: 'Evet, Öğrenciyi Sil',
      tone: 'danger',
      onConfirm: async () => {
        await apiFetch(`/api/teacher/students/${id}`, { method: 'DELETE' });
        setNotice({ kind: 'info', text: `${name} listeden silindi.` });
        await load();
      },
    });
  }

  if (loading || !data) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-white text-neutral-500 text-[15px]">
        Yükleniyor…
      </div>
    );
  }

  const q = search.trim().toLowerCase();
  const filteredWorks = data.works.filter(
    (w) =>
      !q ||
      w.student_name.toLowerCase().includes(q) ||
      w.student_no.includes(q) ||
      w.anonymous_code.toLowerCase().includes(q) ||
      w.title.toLowerCase().includes(q)
  );
  const filteredStudents = data.students.filter(
    (s) =>
      !q ||
      s.full_name.toLowerCase().includes(q) ||
      s.student_no.includes(q) ||
      String(s.order_no || '').includes(q)
  );
  const filteredVotes = data.votes.filter(
    (v) =>
      !q ||
      v.voter_name.toLowerCase().includes(q) ||
      v.owner_name.toLowerCase().includes(q) ||
      v.voter_no.includes(q) ||
      v.owner_no.includes(q) ||
      v.anonymous_code.toLowerCase().includes(q)
  );

  const visibleWorks = filteredWorks.slice(0, visibleCount);
  const resultStudents = onlySuspicious
    ? filteredStudents.filter((s) => s.suspiciousVoter !== null)
    : filteredStudents;
  const visibleResultStudents = resultStudents.slice(0, visibleCount);
  const visibleStudents = filteredStudents.slice(0, visibleCount);
  const visibleVotes = filteredVotes.slice(0, visibleCount);

  const pickerQ = studentPickerQuery.trim().toLowerCase();
  const selectedStudentsList = selectedStudentIds
    .map((id) => data.students.find((s) => s.id === id))
    .filter((s): s is TeacherDashboardData['students'][number] => Boolean(s));
  const numberMatchesInQuery = findStudentIdsInText(studentPickerQuery).filter(
    (id) => !selectedStudentIds.includes(id)
  );
  const pickerSuggestions = pickerQ
    ? data.students
        .filter(
          (s) =>
            !selectedStudentIds.includes(s.id) &&
            (s.student_no.includes(pickerQ) ||
              s.full_name.toLowerCase().includes(pickerQ) ||
              String(s.order_no || '').includes(pickerQ))
        )
        .slice(0, 8)
    : [];

  const renderLoadMore = (shown: number, total: number) => {
    if (total <= PAGE_SIZE && shown >= total) return null;
    const hasMore = shown < total;
    return (
      <div
        ref={hasMore ? sentinelRef : undefined}
        className="no-print px-5 py-4 border-t border-neutral-100 flex items-center justify-between gap-3 text-[13px] text-neutral-500 bg-[#FAFBFD]"
      >
        <span>
          <strong className="font-mono text-neutral-800">{shown}</strong> /{' '}
          <span className="font-mono">{total}</span> kayıt gösteriliyor
        </span>
        {hasMore ? (
          <button
            type="button"
            onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
            className="px-3.5 py-1.5 rounded-lg bg-white border border-neutral-200 hover:bg-[#EBF3F9] text-[#0B3954] font-semibold cursor-pointer"
          >
            +{Math.min(PAGE_SIZE, total - shown)} daha yükle
          </button>
        ) : (
          <span className="text-neutral-400">Tümü yüklendi</span>
        )}
      </div>
    );
  };

  const NAV = [
    {
      key: 'upload' as const,
      label: 'Ödev Yükle',
      desc: 'Tekli yükle veya demo oluştur',
      icon: FileUp,
      count: null as number | null,
    },
    {
      key: 'works' as const,
      label: 'Yüklü Ödevler',
      desc: 'Önizle, güncelle veya sil',
      icon: FileText,
      count: data.totalWorks,
    },
    {
      key: 'results' as const,
      label: 'Sonuçlar',
      desc: 'Ortalamalar, harf notu ve Excel',
      icon: BarChart3,
      count: null as number | null,
    },
    {
      key: 'votes' as const,
      label: 'Oy Kayıtları',
      desc: 'Kim kime kaç puan verdi',
      icon: ListChecks,
      count: data.votes.length,
    },
    {
      key: 'students' as const,
      label: 'Öğrenciler',
      desc: 'Liste, ekle, düzenle, sil',
      icon: Users,
      count: data.totalStudents,
    },
  ];
  const activeNav = NAV.find((n) => n.key === tab) || NAV[0];
  const ActiveIcon = activeNav.icon;

  const renderNav = () => (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-3.5 px-5 py-5 border-b border-neutral-100">
        <img src="/caku-logo.png" alt="ÇAKÜ" className="w-11 h-11 object-contain shrink-0" />
        <div className="leading-snug min-w-0">
          <div className="text-[15px] font-semibold text-neutral-900 truncate">
            {data.sessionTitle}
          </div>
          <div className="text-[12px] text-neutral-500">Öğretim Üyesi · {data.totalStudents} öğrenci</div>
        </div>
      </div>

      <nav className="p-3 space-y-1.5 flex-1 overflow-y-auto">
        {NAV.map((n) => {
          const Icon = n.icon;
          const active = n.key === tab;
          return (
            <button
              key={n.key}
              type="button"
              onClick={() => {
                setTab(n.key);
                setSearch('');
                setNotice(null);
                setMenuOpen(false);
              }}
              className={`w-full flex items-center gap-3.5 px-3.5 py-3 rounded-xl text-left transition-colors cursor-pointer ${
                active ? 'bg-[#0B3954] text-white' : 'text-neutral-700 hover:bg-neutral-100'
              }`}
            >
              <Icon className={`w-5 h-5 shrink-0 ${active ? 'text-white' : 'text-[#4F86B0]'}`} />
              <div className="flex-1 min-w-0">
                <div className="text-[15px] font-medium">{n.label}</div>
                <div
                  className={`text-[12px] truncate ${
                    active ? 'text-white/75' : 'text-neutral-500'
                  }`}
                >
                  {n.desc}
                </div>
              </div>
              {n.count !== null && (
                <span
                  className={`text-[12px] font-mono px-2 py-0.5 rounded-full ${
                    active ? 'bg-white/20 text-white' : 'bg-neutral-100 text-neutral-600'
                  }`}
                >
                  {n.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 space-y-2.5 border-t border-neutral-100">
        {/* Classroom Board PIN Block */}
        <div className="rounded-xl bg-[#F4F8FB] border border-[#DCE8F2] p-3 space-y-2">
          <div className="flex items-center justify-between text-[12px]">
            <span className="font-semibold text-[#0B3954] flex items-center gap-1.5">
              <Hash className="w-3.5 h-3.5 text-[#4F86B0]" />
              Oylama Numarası
            </span>
            <span className="font-mono text-neutral-500">
              {data.joinedCount}/{data.totalStudents} girdi
            </span>
          </div>
          <div className="font-mono text-[22px] font-bold tracking-[0.14em] text-[#0B3954] text-center py-0.5 select-all">
            {formatPin(data.votingPin)}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setBoardOpen(true);
              }}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg bg-white border border-neutral-200 text-[#0B3954] hover:bg-[#EBF3F9] text-[12px] font-semibold cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              Tahtaya Yansıt
            </button>
            <button
              type="button"
              disabled={pinBusy}
              onClick={() => regeneratePin()}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-100 text-[12px] font-semibold cursor-pointer disabled:opacity-40"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${pinBusy ? 'animate-spin' : ''}`} />
              Yeni Kod
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between text-[13px] text-neutral-600 px-1 pt-0.5">
          <span className="flex items-center gap-2">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                connected ? 'bg-emerald-500' : 'bg-neutral-300'
              }`}
            />
            {realtimeMode === 'poll'
              ? 'Otomatik güncel'
              : connected
              ? 'Canlı bağlı'
              : 'Bağlanıyor…'}
          </span>
          <button
            type="button"
            disabled={refreshing}
            onClick={handleManualRefresh}
            className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#0B3954] hover:text-[#4F86B0] cursor-pointer disabled:opacity-50"
            title="Verileri yenile"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Yenile
          </button>
        </div>

        <button
          type="button"
          onClick={toggleVoting}
          className={`w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-[15px] font-semibold transition-colors cursor-pointer ${
            data.votingOpen
              ? 'bg-amber-100 text-amber-950 hover:bg-amber-200'
              : 'bg-emerald-600 text-white hover:bg-emerald-700'
          }`}
        >
          {data.votingOpen ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          {data.votingOpen ? 'Oylamayı Durdur' : 'Oylamayı Başlat'}
        </button>

        <button
          type="button"
          onClick={() => navigate('/cikis')}
          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-[14px] font-medium text-neutral-500 hover:bg-neutral-100 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          Çıkış Yap
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh bg-[#F1F5F9] lg:flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:block w-72 shrink-0 bg-white border-r border-neutral-200 sticky top-0 h-dvh">
        {renderNav()}
      </aside>

      {/* Mobile Hamburger Drawer */}
      <div
        className={`no-print lg:hidden fixed inset-0 z-50 transition ${
          menuOpen ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
      >
        <div
          onClick={() => setMenuOpen(false)}
          className={`absolute inset-0 bg-black/45 transition-opacity duration-300 ${
            menuOpen ? 'opacity-100' : 'opacity-0'
          }`}
        />
        <div
          className={`absolute left-0 top-0 h-full w-[84%] max-w-[320px] bg-white shadow-2xl transition-transform duration-300 ${
            menuOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <button
            type="button"
            onClick={() => setMenuOpen(false)}
            className="absolute right-3 top-4 p-2 rounded-xl text-neutral-500 hover:bg-neutral-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          {renderNav()}
        </div>
      </div>

      {/* Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile Slim Sticky Top Bar */}
        <header className="no-print lg:hidden sticky top-0 z-30 bg-white border-b border-neutral-200 h-14 px-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              className="p-2 -ml-2 rounded-xl text-neutral-800 hover:bg-neutral-100 cursor-pointer"
              aria-label="Menüyü aç"
            >
              <Menu className="w-6 h-6" />
            </button>
            <ActiveIcon className="w-5 h-5 text-[#4F86B0] shrink-0" />
            <span className="text-[16px] font-semibold text-neutral-900 truncate">
              {activeNav.label}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={refreshing}
              onClick={handleManualRefresh}
              className="p-2 rounded-full bg-[#F5F7FA] text-neutral-700 hover:bg-[#EBF3F9] hover:text-[#0B3954] cursor-pointer disabled:opacity-50"
              title="Yenile"
              aria-label="Yenile"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setBoardOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#EBF3F9] text-[#0B3954] font-mono text-[12px] font-bold cursor-pointer"
              title="Tahta kodunu büyüt"
            >
              <Hash className="w-3.5 h-3.5 text-[#4F86B0]" />
              {formatPin(data.votingPin)}
            </button>
            <button
              type="button"
              onClick={toggleVoting}
              className={`text-[12px] font-semibold px-2.5 py-1.5 rounded-full cursor-pointer ${
                data.votingOpen
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-neutral-100 text-neutral-600'
              }`}
            >
              {data.votingOpen ? 'Açık' : 'Kapalı'}
            </button>
          </div>
        </header>

        <main className="flex-1 w-full lg:max-w-5xl lg:mx-auto lg:px-8 lg:py-8">
          {/* Desktop Section Header */}
          <div className="no-print hidden lg:flex items-center justify-between gap-4 mb-6">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-white shadow-xs flex items-center justify-center">
                <ActiveIcon className="w-6 h-6 text-[#0B3954]" />
              </div>
              <div>
                <h1 className="text-2xl font-semibold text-neutral-900">{activeNav.label}</h1>
                <p className="text-[15px] text-neutral-500">{activeNav.desc}</p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={refreshing}
                onClick={handleManualRefresh}
                className="inline-flex items-center gap-2 px-4 py-3 rounded-2xl bg-white shadow-xs border border-neutral-200/80 hover:border-[#4F86B0] text-neutral-700 hover:text-[#0B3954] text-[14px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
                title="Sayfayı yenilemeden güncel verileri çek"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                Yenile
              </button>

              <button
                type="button"
                onClick={() => setBoardOpen(true)}
                className="inline-flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-white shadow-xs border border-neutral-200/80 hover:border-[#4F86B0] transition-colors cursor-pointer"
              >
                <div className="text-left">
                  <div className="text-[11px] font-medium text-neutral-500">Tahta Oylama Kodu</div>
                  <div className="font-mono text-[18px] font-bold tracking-[0.12em] text-[#0B3954] leading-tight">
                    {formatPin(data.votingPin)}
                  </div>
                </div>
                <Maximize2 className="w-4 h-4 text-[#4F86B0]" />
              </button>
            </div>
          </div>

          {notice && (
            <div
              className={`no-print px-5 py-4 lg:mb-5 lg:rounded-2xl text-[14px] font-medium flex items-center justify-between gap-3 ${
                notice.kind === 'error'
                  ? 'bg-red-50 text-red-800 border-b lg:border border-red-200'
                  : 'bg-[#EBF3F9] text-[#0B3954] border-b lg:border border-[#C7DCEB]'
              }`}
            >
              <span>{notice.text}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* ============================= */}
          {/* TAB 1: SESSION, UPLOAD & DEMO */}
          {/* ============================= */}
          {tab === 'upload' && (
            <div className="space-y-3 lg:space-y-6">
              {/* General Session / Course / Term Name */}
              <form
                onSubmit={handleSaveSessionTitle}
                className="bg-white lg:rounded-2xl lg:shadow-sm px-5 py-5 lg:p-6 space-y-3"
              >
                <div className="flex items-center gap-2.5">
                  <BookOpen className="w-5 h-5 text-[#4F86B0] shrink-0" />
                  <div>
                    <h2 className="text-[16px] font-semibold text-neutral-900">
                      Genel Ders / Ödev Adı
                    </h2>
                    <p className="text-[13px] text-neutral-500">
                      Tahta ekranında, öğrenci girişinde ve Excel çıktısında görünür.
                    </p>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={sessionTitleInput}
                    onChange={(e) => setSessionTitleInput(e.target.value)}
                    placeholder="Örn: Peyzaj Tasarımı III — 2025-2026 Güz Dönemi"
                    className="flex-1 px-4 py-3 rounded-xl bg-[#F8FAFC] border border-neutral-200 text-[15px] text-neutral-900 focus:outline-none focus:bg-white focus:border-[#0B3954]"
                  />
                  <button
                    type="submit"
                    disabled={
                      savingSessionTitle ||
                      !sessionTitleInput.trim() ||
                      sessionTitleInput.trim() === data.sessionTitle
                    }
                    className="px-5 py-3 rounded-xl bg-[#0B3954] hover:bg-[#104768] text-white text-[14px] font-semibold cursor-pointer disabled:opacity-40 shrink-0"
                  >
                    {savingSessionTitle ? 'Kaydediliyor…' : 'Kaydet'}
                  </button>
                </div>

                {/* Optional: Hide First Page / Cover Slide from Students (Blind Grading Privacy) */}
                <div className="pt-3 border-t border-neutral-100 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[14px] font-semibold text-neutral-900">
                      İlk Sayfayı / Kapağı Öğrencilere Gizle
                    </div>
                    <div className="text-[12px] text-neutral-500">
                      Çok sayfalı PDF ve PPTX sunumlarda isim yazan 1. sayfa (kapak) öğrencilere
                      gösterilmez, doğrudan 2. sayfadan başlar.
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={data.hideFirstPage}
                    onClick={() => toggleSetting({ hideFirstPage: !data.hideFirstPage })}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      data.hideFirstPage ? 'bg-[#0B3954]' : 'bg-neutral-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        data.hideFirstPage ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </form>

              {/* Smart Single or Group Student Upload (Auto-detects 1-3+ student numbers from filenames) */}
              <form
                onSubmit={handleUpload}
                className="bg-white lg:rounded-2xl lg:shadow-sm px-5 py-6 lg:p-7 space-y-5"
              >
                <div>
                  <h2 className="text-[17px] font-semibold text-neutral-900">
                    Öğrenci Adına Ödev Yükle
                  </h2>
                  <p className="text-[14px] text-neutral-500 mt-1">
                    Tek öğrenci veya 2–3 kişilik grup projesi yükleyebilirsiniz. Dosya adında geçen
                    öğrenci numaraları (ör.{' '}
                    <span className="font-mono text-[13px] text-neutral-700">
                      260203008_260203010_proje.pdf
                    </span>
                    ) otomatik tanınır.
                  </p>
                </div>

                <div className="space-y-5">
                  {/* 1. Files (Picking files auto-detects student numbers in filenames!) */}
                  <div>
                    <label className="block text-[14px] font-medium text-neutral-700 mb-2">
                      1. Dosyalar
                    </label>
                    <label className="flex items-center justify-between px-4 py-4 rounded-xl bg-[#F8FAFC] hover:bg-[#EBF3F9] border-2 border-dashed border-neutral-300 cursor-pointer text-[14px] text-neutral-600 transition-colors">
                      <span className="font-medium">
                        {files.length > 0
                          ? `${files.length} dosya seçildi`
                          : 'PDF, JPG, JPEG veya PPTX seçin'}
                      </span>
                      <span className="text-[13px] font-semibold text-[#0B3954] px-3 py-1.5 rounded-lg bg-white border border-neutral-200 shrink-0 ml-2">
                        Dosya Seç
                      </span>
                      <input
                        type="file"
                        multiple
                        accept=".pdf,.jpg,.jpeg,.pptx"
                        onChange={(e) => {
                          handleSelectUploadFiles(Array.from(e.target.files || []));
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                    {files.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-2 text-[13px] text-[#0B3954] font-mono">
                        {files.map((f, i) => (
                          <span
                            key={i}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#EBF3F9]"
                          >
                            {f.name} ({formatFileSize(f.size)})
                          </span>
                        ))}
                      </div>
                    )}
                    {autoMatchedInfo && (
                      <div className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 text-[13px] font-medium">
                        <Sparkles className="w-4 h-4 shrink-0" />
                        {autoMatchedInfo}
                      </div>
                    )}
                  </div>

                  {/* 2. Multi-Student Finder by Number or Name */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-[14px] font-medium text-neutral-700">
                        2. Öğrenciler ({selectedStudentsList.length} seçili)
                      </label>
                      {selectedStudentsList.length > 1 && (
                        <span className="px-2.5 py-0.5 rounded-full bg-[#EBF3F9] text-[#0B3954] text-[12px] font-semibold">
                          Grup Ödevi · {selectedStudentsList.length} kişi
                        </span>
                      )}
                    </div>

                    {/* Selected Student Chips */}
                    {selectedStudentsList.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {selectedStudentsList.map((st) => (
                          <span
                            key={st.id}
                            className="inline-flex items-center gap-2 pl-3 pr-2 py-1.5 rounded-xl bg-[#0B3954] text-white text-[13px] font-medium"
                          >
                            <span>{st.full_name}</span>
                            <span className="font-mono text-[11px] text-white/75">
                              {st.student_no}
                            </span>
                            <button
                              type="button"
                              onClick={() => toggleSelectedStudent(st.id)}
                              className="p-0.5 rounded-md hover:bg-white/20 cursor-pointer"
                              title="Kaldır"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Search / Paste Student Numbers */}
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={studentPickerQuery}
                          onChange={(e) => setStudentPickerQuery(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && studentPickerQuery.trim()) {
                              e.preventDefault();
                              if (numberMatchesInQuery.length > 0) {
                                addStudentsFromSearchNumbers();
                              } else if (pickerSuggestions.length === 1) {
                                toggleSelectedStudent(pickerSuggestions[0].id);
                                setStudentPickerQuery('');
                              }
                            }
                          }}
                          placeholder="Numara (birden fazla yapıştırılabilir) veya ad ile ara…"
                          className="w-full pl-10 pr-4 py-3 rounded-xl bg-[#F8FAFC] border border-neutral-200 text-[15px] focus:outline-none focus:bg-white focus:border-[#0B3954]"
                        />
                      </div>
                      {numberMatchesInQuery.length > 0 && (
                        <button
                          type="button"
                          onClick={addStudentsFromSearchNumbers}
                          className="px-4 py-3 rounded-xl bg-[#4F86B0] hover:bg-[#3e729b] text-white text-[13px] font-semibold shrink-0 cursor-pointer"
                        >
                          +{numberMatchesInQuery.length} Kişi Ekle
                        </button>
                      )}
                    </div>

                    {/* Instant Search Results Dropdown */}
                    {pickerSuggestions.length > 0 && (
                      <div className="rounded-xl border border-neutral-200 bg-white divide-y divide-neutral-100 overflow-hidden shadow-xs">
                        {pickerSuggestions.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => {
                              toggleSelectedStudent(s.id);
                              setStudentPickerQuery('');
                            }}
                            className="w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 hover:bg-[#EBF3F9] transition-colors cursor-pointer"
                          >
                            <div className="min-w-0">
                              <span className="text-[14px] font-semibold text-neutral-900">
                                {s.full_name}
                              </span>
                              <span className="font-mono text-[12px] text-neutral-500 ml-2">
                                {s.student_no}
                              </span>
                            </div>
                            <span className="text-[12px] font-semibold text-[#0B3954] shrink-0">
                              + Ekle
                            </span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Quick Select Dropdown Fallback (Always available for browsing) */}
                    {!pickerQ && (
                      <select
                        value=""
                        onChange={(e) => {
                          const id = Number(e.target.value);
                          if (id) toggleSelectedStudent(id);
                        }}
                        className="w-full px-4 py-3 rounded-xl bg-[#F8FAFC] border border-neutral-200 text-[14px] text-neutral-600 focus:outline-none focus:bg-white focus:border-[#0B3954]"
                      >
                        <option value="">
                          {selectedStudentsList.length === 0
                            ? 'Veya listeden öğrenci seçin…'
                            : 'Grup üyesi olarak başka öğrenci ekle…'}
                        </option>
                        {data.students
                          .filter((s) => !selectedStudentIds.includes(s.id))
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              #{s.order_no} · {s.student_no} — {s.full_name} ({s.works.length} ödev)
                            </option>
                          ))}
                      </select>
                    )}
                  </div>

                  {/* 3. Work Title */}
                  <div>
                    <label className="block text-[14px] font-medium text-neutral-700 mb-2">
                      3. Ödev adı (isteğe bağlı)
                    </label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Örn: Konsept Paftası"
                      className="w-full px-4 py-3.5 rounded-xl bg-[#F8FAFC] border border-neutral-200 text-[15px] text-neutral-900 focus:outline-none focus:bg-white focus:border-[#0B3954]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={uploading || selectedStudentIds.length === 0 || files.length === 0}
                  className="w-full sm:w-auto px-7 py-3.5 rounded-xl bg-[#0B3954] hover:bg-[#104768] text-white text-[15px] font-semibold cursor-pointer disabled:opacity-40 transition-colors"
                >
                  {uploading
                    ? 'Yükleniyor…'
                    : selectedStudentIds.length > 1
                    ? `${selectedStudentIds.length} Kişilik Grup Ödevini Yükle`
                    : 'Ödevi Yükle'}
                </button>
              </form>

              {/* Separate Clean Section for Demo Bulk Upload */}
              <div className="bg-white lg:rounded-2xl lg:shadow-sm px-5 py-6 lg:p-7 space-y-5">
                <div className="flex items-center gap-3">
                  <Sparkles className="w-5 h-5 text-[#4F86B0] shrink-0" />
                  <div>
                    <h2 className="text-[17px] font-semibold text-neutral-900">
                      Toplu Demo Ödev Yükle
                    </h2>
                    <p className="text-[14px] text-neutral-500 mt-0.5">
                      Kayıtlı {data.totalStudents} öğrencinin tamamına otomatik örnek dosya ekler.
                    </p>
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <div className="text-[14px] font-medium text-neutral-700 mb-2">Dosya türü</div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {(
                        [
                          ['pdf', 'PDF (3 Sayfa)'],
                          ['jpg', 'JPG (Pafta)'],
                          ['pptx', 'PPTX (Slayt)'],
                          ['mixed', 'Karışık'],
                        ] as const
                      ).map(([t, label]) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setDemoType(t)}
                          className={`py-3 px-3 rounded-xl text-[14px] font-semibold border transition-colors cursor-pointer ${
                            demoType === t
                              ? 'bg-[#0B3954] text-white border-[#0B3954]'
                              : 'bg-[#F8FAFC] text-neutral-700 border-neutral-200 hover:bg-neutral-100'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="text-[14px] font-medium text-neutral-700 mb-2">
                      Öğrenci başına ödev sayısı
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      {([1, 2] as const).map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setDemoPerStudent(n)}
                          className={`py-3 px-3 rounded-xl text-[14px] font-semibold border transition-colors cursor-pointer ${
                            demoPerStudent === n
                              ? 'bg-[#4F86B0] text-white border-[#4F86B0]'
                              : 'bg-[#F8FAFC] text-neutral-700 border-neutral-200 hover:bg-neutral-100'
                          }`}
                        >
                          {n} ödev ({n * data.totalStudents} toplam)
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={demoLoading}
                    onClick={() => setShowDemoModal(true)}
                    className="flex-1 sm:flex-none px-6 py-3.5 rounded-xl bg-[#0B3954] hover:bg-[#104768] text-white text-[15px] font-semibold cursor-pointer disabled:opacity-40"
                  >
                    {demoLoading ? 'Yükleniyor…' : `${data.totalStudents} Öğrenciye Demo Yükle`}
                  </button>
                  {data.totalWorks > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowResetWorksModal(true)}
                      className="inline-flex items-center gap-2 px-5 py-3.5 rounded-xl bg-red-50 text-red-700 hover:bg-red-100 text-[14px] font-semibold cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                      Ödevleri Sıfırla
                    </button>
                  )}
                </div>
              </div>

              {/* Compact Recent Uploads Preview (Latest 6 works — uncluttered) */}
              <div className="bg-white lg:rounded-2xl lg:shadow-sm overflow-hidden">
                <div className="px-5 py-4 border-b border-neutral-100 flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-[16px] font-semibold text-neutral-900">
                      Son Yüklenen Ödevler
                    </h2>
                    <p className="text-[13px] text-neutral-500">
                      Toplam {data.totalWorks} ödev kayıtlı
                    </p>
                  </div>
                  {data.totalWorks > 0 && (
                    <button
                      type="button"
                      onClick={() => setTab('works')}
                      className="text-[13px] font-semibold text-[#0B3954] hover:text-[#4F86B0] cursor-pointer shrink-0"
                    >
                      Tümünü Gör →
                    </button>
                  )}
                </div>

                {data.works.length === 0 ? (
                  <div className="px-5 py-8 text-center text-[14px] text-neutral-400">
                    Henüz ödev yüklenmedi.
                  </div>
                ) : (
                  <>
                    <div className="divide-y divide-neutral-100">
                      {data.works.slice(0, 6).map((w) => (
                        <div key={w.id} className="px-5 py-3.5 space-y-3">
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#EBF3F9] text-[#0B3954] shrink-0">
                                  {w.anonymous_code}
                                </span>
                                {w.isGroup && w.owners && (
                                  <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded-md bg-[#0B3954] text-white shrink-0">
                                    Grup · {w.owners.length}
                                  </span>
                                )}
                                <span className="text-[14px] font-semibold text-neutral-900 truncate">
                                  {w.student_name}
                                </span>
                              </div>
                              <div className="text-[12px] text-neutral-500 truncate mt-0.5">
                                {w.title} · {w.files.length} dosya
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => setPreviewId(previewId === w.id ? null : w.id)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] font-semibold cursor-pointer ${
                                  previewId === w.id
                                    ? 'bg-[#0B3954] text-white'
                                    : 'bg-[#F5F7FA] text-neutral-700 hover:bg-[#EBF3F9] hover:text-[#0B3954]'
                                }`}
                                title="İncele"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">
                                  {previewId === w.id ? 'Gizle' : 'İncele'}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditWork(w)}
                                className="p-2 rounded-lg text-neutral-500 hover:bg-[#F5F7FA] hover:text-[#0B3954] cursor-pointer"
                                title="Güncelle"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteWork(w.id)}
                                className="p-2 rounded-lg text-neutral-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                                title="Sil"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          {previewId === w.id && <FileViewer files={w.files} anonymousMode={false} />}
                        </div>
                      ))}
                    </div>

                    {data.works.length > 6 && (
                      <button
                        type="button"
                        onClick={() => setTab('works')}
                        className="w-full py-3.5 text-center text-[13px] font-semibold text-[#0B3954] bg-[#FAFBFD] hover:bg-[#EBF3F9] border-t border-neutral-100 transition-colors cursor-pointer"
                      >
                        Tüm {data.totalWorks} ödevi görüntüle →
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {/* ============================= */}
          {/* TAB 2: ONLY UPLOADED WORKS    */}
          {/* ============================= */}
          {tab === 'works' && (
            <div className="bg-white lg:rounded-2xl lg:shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-neutral-100 space-y-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Öğrenci adı, numarası veya kod ara…"
                    className="w-full pl-10 pr-4 py-3 rounded-xl bg-[#F8FAFC] border border-neutral-200 text-[15px] focus:outline-none focus:bg-white focus:border-[#0B3954]"
                  />
                </div>
                <div className="flex items-center justify-between text-[13px] text-neutral-500">
                  <span>Toplam {filteredWorks.length} ödev</span>
                  {data.totalWorks > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowResetWorksModal(true)}
                      className="inline-flex items-center gap-1.5 text-red-600 font-semibold cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Ödevleri Sıfırla
                    </button>
                  )}
                </div>
              </div>

              {filteredWorks.length === 0 ? (
                <div className="py-16 px-5 text-center space-y-3">
                  <div className="text-[15px] text-neutral-500">Henüz yüklü ödev yok.</div>
                  <button
                    type="button"
                    onClick={() => setTab('upload')}
                    className="px-5 py-2.5 rounded-xl bg-[#0B3954] text-white text-[14px] font-semibold cursor-pointer"
                  >
                    Ödev Yüklemeye Git
                  </button>
                </div>
              ) : (
                <>
                  <div className="divide-y divide-neutral-200">
                    {visibleWorks.map((w) => (
                    <div key={w.id} className="px-5 py-5 space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[12px] font-semibold px-2 py-0.5 rounded-md bg-[#EBF3F9] text-[#0B3954]">
                              {w.anonymous_code}
                            </span>
                            {w.isGroup && w.owners && (
                              <span className="text-[12px] font-semibold px-2 py-0.5 rounded-md bg-[#0B3954] text-white">
                                Grup · {w.owners.length} kişi
                              </span>
                            )}
                            {w.version > 1 && (
                              <span className="font-mono text-[12px] font-semibold px-2 py-0.5 rounded-md bg-amber-100 text-amber-900">
                                v{w.version}
                              </span>
                            )}
                          </div>
                          <div className="text-[16px] font-semibold text-neutral-900">
                            {w.student_name}
                          </div>
                          <div className="text-[14px] text-neutral-500">
                            {w.title} ·{' '}
                            <span className="font-mono text-[13px]">{w.student_no}</span>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="font-mono text-[20px] font-bold text-[#0B3954] leading-tight">
                            {formatScore(w.average)}
                          </div>
                          <div className="font-mono text-[12px] text-neutral-400 mt-0.5">
                            {w.voteCount}/{w.expectedPeers} oy
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setPreviewId(previewId === w.id ? null : w.id)}
                          className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#F5F7FA] hover:bg-[#EBF3F9] text-neutral-800 text-[13px] font-semibold cursor-pointer"
                        >
                          <Eye className="w-4 h-4" />
                          {previewId === w.id ? 'Gizle' : 'İncele'}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditWork(w)}
                          className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#F5F7FA] hover:bg-neutral-200 text-neutral-800 text-[13px] font-semibold cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                          Güncelle
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteWork(w.id)}
                          className="p-2.5 rounded-xl bg-red-50 text-red-600 hover:bg-red-100 cursor-pointer"
                          title="Sil"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      {previewId === w.id && <FileViewer files={w.files} anonymousMode={false} />}
                    </div>
                  ))}
                  </div>
                  {renderLoadMore(visibleWorks.length, filteredWorks.length)}
                </>
              )}
            </div>
          )}

          {/* ============================= */}
          {/* TAB 3: CLEAN RESULTS & SUMMARY */}
          {/* ============================= */}
          {tab === 'results' && (
            <div className="space-y-3 lg:space-y-5">
              {/* Clean Single-Row Summary Bar + Olympic Average Toggle */}
              <div className="no-print bg-white lg:rounded-2xl lg:shadow-sm px-5 py-4 space-y-4">
                <div className="grid grid-cols-3 gap-4 text-center sm:text-left">
                  <div>
                    <div className="text-[12px] text-neutral-500">
                      {data.olympicAverage ? 'Olimpik Ort.' : 'Sınıf Ort.'}
                    </div>
                    <div className="font-mono text-[22px] font-bold text-[#0B3954] mt-0.5">
                      {formatScore(data.classAverage)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] text-neutral-500">Verilen Oy</div>
                    <div className="font-mono text-[22px] font-bold text-neutral-900 mt-0.5">
                      {data.totalCastVotes}
                      <span className="text-[12px] font-normal text-neutral-400">
                        /{data.totalPossibleVotes}
                      </span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] text-neutral-500">Çevrimiçi</div>
                    <div className="font-mono text-[22px] font-bold text-neutral-900 mt-0.5">
                      {data.onlineCount}
                      <span className="text-[12px] font-normal text-neutral-400">
                        /{data.totalStudents}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Olympic Average Toggle (Drop 1 lowest & 1 highest vote) */}
                <div className="pt-3 border-t border-neutral-100 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[14px] font-semibold text-neutral-900">
                      Olimpik Ortalama (Uç Oy Koruması)
                    </div>
                    <div className="text-[12px] text-neutral-500">
                      3+ oy alan ödevlerde en düşük ve en yüksek 1&apos;er oyu hariç tutar.
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={data.olympicAverage}
                    onClick={() => toggleSetting({ olympicAverage: !data.olympicAverage })}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      data.olympicAverage ? 'bg-[#0B3954]' : 'bg-neutral-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        data.olympicAverage ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Suspicious Voter Alert Banner (Only visible when anomalies detected) */}
              {data.suspiciousCount > 0 && (
                <div className="no-print bg-amber-50 lg:rounded-2xl border-y lg:border border-amber-200 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 text-[14px] text-amber-950 font-medium">
                    <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0" />
                    <span>
                      <strong>{data.suspiciousCount}</strong> öğrencide şüpheli oy davranışı tespit
                      edildi.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOnlySuspicious((v) => !v)}
                    className={`px-3.5 py-1.5 rounded-xl text-[13px] font-semibold cursor-pointer ${
                      onlySuspicious
                        ? 'bg-amber-800 text-white'
                        : 'bg-white border border-amber-300 text-amber-900 hover:bg-amber-100'
                    }`}
                  >
                    {onlySuspicious ? 'Tümünü Göster' : 'Sadece Şüphelileri Göster'}
                  </button>
                </div>
              )}

              {/* Search + Compact Export Row + Clean Scannable List */}
              <div className="bg-white lg:rounded-2xl lg:shadow-sm overflow-hidden">
                <div className="no-print px-5 py-3.5 border-b border-neutral-100 flex items-center gap-2.5">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Öğrenci ara…"
                      className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-[#F8FAFC] border border-neutral-200 text-[15px] focus:outline-none focus:bg-white focus:border-[#0B3954]"
                    />
                  </div>

                  <a
                    href={getCsvExportUrl()}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#0B3954] hover:bg-[#104768] text-white text-[13px] font-semibold shrink-0"
                    title="Excel İndir"
                  >
                    <Download className="w-4 h-4" />
                    <span className="hidden sm:inline">Excel İndir</span>
                    <span className="sm:hidden">Excel</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setVisibleCount(resultStudents.length || 99999);
                      setTimeout(() => window.print(), 80);
                    }}
                    className="p-2.5 rounded-xl bg-[#F5F7FA] hover:bg-neutral-200 text-neutral-700 shrink-0 cursor-pointer"
                    title="Yazdır"
                    aria-label="Yazdır"
                  >
                    <Printer className="w-4 h-4" />
                  </button>
                </div>

                {/* Print-only Header */}
                <div className="hidden print:block px-5 py-4 border-b border-neutral-200">
                  <div className="text-lg font-bold text-neutral-900">{data.sessionTitle}</div>
                  <div className="text-sm text-neutral-600">
                    Sınıf Ortalaması: {formatScore(data.classAverage)} ({scoreToLetter(data.classAverage).letter})
                    {data.olympicAverage ? ' · Olimpik Ortalama' : ''} · Toplam {data.totalStudents} öğrenci
                  </div>
                </div>

                {/* Minimalist, Breathable Student Rows (Lazy 25 per scroll) */}
                <div className="divide-y divide-neutral-100">
                  {visibleResultStudents.map((s) => {
                    const lt = scoreToLetter(s.generalAverage);
                    const expanded = expandedStudentId === s.id;
                    const receivedVotes = data.votes.filter((v) =>
                      v.owner_ids ? v.owner_ids.includes(s.id) : v.owner_id === s.id
                    );
                    const givenVotes = data.votes.filter((v) => v.voter_id === s.id);
                    return (
                      <div key={s.id}>
                        <button
                          type="button"
                          onClick={() => setExpandedStudentId(expanded ? null : s.id)}
                          className="w-full text-left px-5 py-4 flex items-center justify-between gap-4 hover:bg-[#FAFBFD] active:bg-[#F1F5F9] transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-[15px] font-semibold text-neutral-900 truncate">
                                {s.full_name}
                              </span>
                              {s.isOnline && (
                                <span
                                  className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"
                                  title="Çevrimiçi"
                                />
                              )}
                              {s.suspiciousVoter && (
                                <span
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[11px] font-semibold shrink-0"
                                  title={s.suspiciousVoter.reason}
                                >
                                  <ShieldAlert className="w-3 h-3" />
                                  Şüpheli
                                </span>
                              )}
                            </div>
                            <div className="text-[13px] text-neutral-400 mt-1 flex items-center gap-2">
                              <span className="font-mono">{s.student_no}</span>
                              <span>·</span>
                              <span>
                                {s.votedCount}/{s.targetToVote} oy verdi
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`font-mono text-[19px] font-bold ${
                                s.generalAverage !== null ? 'text-[#0B3954]' : 'text-neutral-300'
                              }`}
                            >
                              {formatScore(s.generalAverage)}
                            </span>
                            {s.generalAverage !== null && (
                              <span
                                className={`px-2 py-0.5 rounded-md font-mono text-[11px] font-bold ${lt.badgeClass}`}
                              >
                                {lt.letter}
                              </span>
                            )}
                            {expanded ? (
                              <ChevronUp className="w-4 h-4 text-neutral-400 ml-0.5" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-neutral-400 ml-0.5" />
                            )}
                          </div>
                        </button>

                        {/* Expanded Details (Only shown when tapped) */}
                        {expanded && (
                          <div className="bg-[#F8FAFC] border-t border-neutral-100 px-5 py-4 space-y-5 text-[14px]">
                            {s.suspiciousVoter && (
                              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="flex items-start gap-2.5 text-[13px] text-amber-950">
                                  <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                                  <div>
                                    <div className="font-semibold">Şüpheli Oy Davranışı</div>
                                    <div className="text-amber-900">{s.suspiciousVoter.reason}</div>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => purgeStudentVotes(s.id, s.full_name)}
                                  className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[12px] font-semibold shrink-0 cursor-pointer"
                                >
                                  Verdiği Tüm Oyları Sil ({givenVotes.length})
                                </button>
                              </div>
                            )}

                            {s.works.length > 0 && (
                              <div>
                                <div className="text-[12px] font-semibold uppercase tracking-wide text-neutral-400 mb-2">
                                  Ödev Puanları
                                </div>
                                <div className="divide-y divide-neutral-200/70 bg-white rounded-xl px-3.5 border border-neutral-200/60">
                                  {s.works.map((w) => {
                                    const fullWork = data.works.find((x) => x.id === w.id);
                                    const isPreviewing = previewId === w.id;
                                    return (
                                      <div key={w.id} className="py-2.5 space-y-3">
                                        <div className="flex items-center justify-between gap-3">
                                          <div className="min-w-0">
                                            <div className="font-medium text-neutral-900 truncate">
                                              {w.title}
                                            </div>
                                            <div className="font-mono text-[12px] text-neutral-400">
                                              {w.anonymous_code} · {w.voteCount} oy
                                            </div>
                                          </div>
                                          <div className="flex items-center gap-2 shrink-0">
                                            <span className="font-mono text-[16px] font-bold text-[#0B3954]">
                                              {formatScore(w.average)}
                                            </span>
                                            {fullWork && fullWork.files.length > 0 && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setPreviewId(isPreviewing ? null : w.id)
                                                }
                                                className={`no-print inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] font-semibold cursor-pointer ${
                                                  isPreviewing
                                                    ? 'bg-[#0B3954] text-white'
                                                    : 'bg-[#F5F7FA] text-neutral-700 hover:bg-[#EBF3F9] hover:text-[#0B3954]'
                                                }`}
                                                title="Ödevi incele"
                                              >
                                                <Eye className="w-3.5 h-3.5" />
                                                <span>{isPreviewing ? 'Gizle' : 'İncele'}</span>
                                              </button>
                                            )}
                                          </div>
                                        </div>
                                        {isPreviewing && fullWork && (
                                          <div className="no-print">
                                            <FileViewer
                                              files={fullWork.files}
                                              anonymousMode={false}
                                            />
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            <div className="grid sm:grid-cols-2 gap-5">
                              <div>
                                <div className="text-[12px] font-semibold uppercase tracking-wide text-neutral-400 mb-2">
                                  Gelen Oylar ({receivedVotes.length})
                                </div>
                                {receivedVotes.length === 0 ? (
                                  <div className="text-[13px] text-neutral-400">
                                    Henüz oy gelmedi.
                                  </div>
                                ) : (
                                  <div className="divide-y divide-neutral-200/70 bg-white rounded-xl px-3.5 border border-neutral-200/60">
                                    {receivedVotes.map((v) => (
                                      <div
                                        key={v.id}
                                        className="py-2 flex items-center justify-between gap-2"
                                      >
                                        <span className="text-neutral-700 truncate">
                                          {v.voter_name}
                                        </span>
                                        <span className="font-mono font-bold text-[#0B3954] shrink-0">
                                          {formatScore(v.score)}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>

                              <div>
                                <div className="text-[12px] font-semibold uppercase tracking-wide text-neutral-400 mb-2">
                                  Verdiği Oylar ({givenVotes.length} · {s.remainingToVote} kaldı)
                                </div>
                                {givenVotes.length === 0 ? (
                                  <div className="text-[13px] text-neutral-400">
                                    Henüz oy vermedi.
                                  </div>
                                ) : (
                                  <div className="divide-y divide-neutral-200/70 bg-white rounded-xl px-3.5 border border-neutral-200/60">
                                    {givenVotes.map((v) => (
                                      <div
                                        key={v.id}
                                        className="py-2 flex items-center justify-between gap-2"
                                      >
                                        <span className="text-neutral-700 truncate">
                                          {v.owner_name}
                                        </span>
                                        <span className="font-mono font-bold text-neutral-900 shrink-0">
                                          {formatScore(v.score)}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                {renderLoadMore(visibleResultStudents.length, resultStudents.length)}
              </div>
            </div>
          )}

          {/* ============================= */}
          {/* TAB 4: ONLY VOTE AUDIT LOG    */}
          {/* ============================= */}
          {tab === 'votes' && (
            <div className="bg-white lg:rounded-2xl lg:shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-neutral-100">
                <div className="relative">
                  <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Oylayan, ödev sahibi veya PFT kodu ara…"
                    className="w-full pl-10 pr-4 py-3 rounded-xl bg-[#F8FAFC] border border-neutral-200 text-[15px] focus:outline-none focus:bg-white focus:border-[#0B3954]"
                  />
                </div>
              </div>

              {filteredVotes.length === 0 ? (
                <div className="py-16 text-center text-[15px] text-neutral-400">
                  Henüz oy kaydı yok.
                </div>
              ) : (
                <>
                  <div className="divide-y divide-neutral-200">
                    {visibleVotes.map((v) => {
                    const lt = scoreToLetter(v.score);
                    return (
                      <div
                        key={v.id}
                        className="px-5 py-4 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="text-[15px] font-semibold text-neutral-900">
                            {v.voter_name} <span className="text-[#4F86B0] mx-1">→</span>{' '}
                            {v.owner_name}
                          </div>
                          <div className="text-[13px] text-neutral-500">
                            <span className="font-mono font-medium text-[#0B3954]">
                              {v.anonymous_code}
                            </span>{' '}
                            · {v.work_title} ·{' '}
                            <span className="font-mono text-neutral-400">
                              {formatTimeShort(v.updated_at)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono text-[19px] font-bold text-[#0B3954]">
                            {formatScore(v.score)}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-lg font-mono text-[12px] font-bold ${lt.badgeClass}`}
                          >
                            {lt.letter}
                          </span>
                          <button
                            type="button"
                            onClick={() => deleteVote(v.id)}
                            className="p-2.5 rounded-xl bg-red-50 text-red-600 hover:bg-red-100 cursor-pointer"
                            title="Oyu sil"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  </div>
                  {renderLoadMore(visibleVotes.length, filteredVotes.length)}
                </>
              )}
            </div>
          )}

          {/* ============================= */}
          {/* TAB 5: DEDICATED STUDENTS TAB */}
          {/* ============================= */}
          {tab === 'students' && (
            <div className="space-y-3 lg:space-y-5">
              {/* Top Search + "+ Yeni Öğrenci" Toggle */}
              <div className="bg-white lg:rounded-2xl lg:shadow-sm px-5 py-4 space-y-4">
                <div className="flex items-center gap-2.5">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Öğrenci adı veya numarası ara…"
                      className="w-full pl-10 pr-4 py-3 rounded-xl bg-[#F8FAFC] border border-neutral-200 text-[15px] focus:outline-none focus:bg-white focus:border-[#0B3954]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAddStudentForm((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-4 py-3 rounded-xl bg-[#0B3954] hover:bg-[#104768] text-white text-[14px] font-semibold shrink-0 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Ekle</span>
                  </button>
                </div>

                {/* Single-Device Lock Bar */}
                <div className="pt-3 border-t border-neutral-100 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Lock className="w-4 h-4 text-[#0B3954] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[14px] font-semibold text-neutral-900">
                        Tek Cihaz Kilidi
                      </div>
                      <div className="text-[12px] text-neutral-500">
                        Kodu giren cihazı öğrenciye kilitler ({data.lockedCount} kilitli).
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    {data.lockedCount > 0 && (
                      <button
                        type="button"
                        onClick={unlockAllStudents}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F5F7FA] hover:bg-[#EBF3F9] text-[#0B3954] text-[12px] font-semibold cursor-pointer"
                      >
                        <Unlock className="w-3.5 h-3.5" />
                        Tüm Kilitleri Aç
                      </button>
                    )}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={data.deviceLockEnabled}
                      onClick={() =>
                        toggleSetting({ deviceLockEnabled: !data.deviceLockEnabled })
                      }
                      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                        data.deviceLockEnabled ? 'bg-[#0B3954]' : 'bg-neutral-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                          data.deviceLockEnabled ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {showAddStudentForm && (
                  <form
                    onSubmit={handleAddStudent}
                    className="pt-4 border-t border-neutral-100 space-y-3"
                  >
                    <div className="flex items-center gap-2 text-[15px] font-semibold text-neutral-900">
                      <UserPlus className="w-4 h-4 text-[#0B3954]" />
                      Yeni Öğrenci Ekle
                    </div>
                    <div className="grid sm:grid-cols-12 gap-3">
                      <input
                        type="number"
                        value={newStOrder}
                        onChange={(e) => setNewStOrder(e.target.value)}
                        placeholder="Sıra (oto)"
                        className="sm:col-span-3 px-4 py-3 rounded-xl bg-[#F8FAFC] border border-neutral-200 font-mono text-[15px]"
                      />
                      <input
                        type="text"
                        required
                        value={newStNo}
                        onChange={(e) => setNewStNo(e.target.value)}
                        placeholder="Öğrenci No"
                        className="sm:col-span-4 px-4 py-3 rounded-xl bg-[#F8FAFC] border border-neutral-200 font-mono text-[15px]"
                      />
                      <input
                        type="text"
                        required
                        value={newStName}
                        onChange={(e) => setNewStName(e.target.value)}
                        placeholder="Ad Soyad"
                        className="sm:col-span-5 px-4 py-3 rounded-xl bg-[#F8FAFC] border border-neutral-200 text-[15px]"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        disabled={addingStudent}
                        className="px-5 py-2.5 rounded-xl bg-[#0B3954] text-white text-[14px] font-semibold cursor-pointer disabled:opacity-40"
                      >
                        {addingStudent ? 'Ekleniyor…' : 'Kaydet'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowAddStudentForm(false)}
                        className="px-4 py-2.5 rounded-xl bg-neutral-100 text-neutral-700 text-[14px] font-semibold cursor-pointer"
                      >
                        İptal
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Dedicated Clean Student List (Lazy 25 per scroll) */}
              <div className="bg-white lg:rounded-2xl lg:shadow-sm overflow-hidden">
                <div className="divide-y divide-neutral-200">
                  {visibleStudents.map((s) => {
                  const isEditing = editingStudentId === s.id;
                  return (
                    <div key={s.id} className="px-5 py-4">
                      {isEditing ? (
                        <div className="space-y-3">
                          <div className="grid sm:grid-cols-12 gap-2.5">
                            <input
                              type="number"
                              value={editStOrder}
                              onChange={(e) => setEditStOrder(e.target.value)}
                              placeholder="Sıra"
                              className="sm:col-span-3 px-3.5 py-2.5 rounded-xl border border-neutral-300 font-mono text-[15px]"
                            />
                            <input
                              type="text"
                              value={editStNo}
                              onChange={(e) => setEditStNo(e.target.value)}
                              className="sm:col-span-4 px-3.5 py-2.5 rounded-xl border border-neutral-300 font-mono text-[15px]"
                            />
                            <input
                              type="text"
                              value={editStName}
                              onChange={(e) => setEditStName(e.target.value)}
                              className="sm:col-span-5 px-3.5 py-2.5 rounded-xl border border-neutral-300 text-[15px]"
                            />
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={savingStudent}
                              onClick={() => saveEditStudent(s.id)}
                              className="px-4 py-2 rounded-xl bg-[#0B3954] text-white text-[14px] font-semibold cursor-pointer"
                            >
                              Kaydet
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingStudentId(null)}
                              className="px-4 py-2 rounded-xl bg-neutral-100 text-neutral-700 text-[14px] font-semibold cursor-pointer"
                            >
                              İptal
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3.5 min-w-0">
                            <span className="font-mono text-[14px] text-neutral-400 w-7 shrink-0">
                              #{s.order_no ?? '—'}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-[16px] font-semibold text-neutral-900 truncate">
                                  {s.full_name}
                                </span>
                                {s.isDeviceLocked && (
                                  <span
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#EBF3F9] text-[#0B3954] text-[11px] font-semibold shrink-0"
                                    title="Cihaza kilitli"
                                  >
                                    <Lock className="w-3 h-3" />
                                    Kilitli
                                  </span>
                                )}
                              </div>
                              <div className="font-mono text-[13px] text-neutral-500 mt-0.5">
                                {s.student_no} · {s.works.length} ödev
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {s.isDeviceLocked && (
                              <button
                                type="button"
                                onClick={() => unlockStudent(s.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-amber-50 text-amber-800 hover:bg-amber-100 text-[12px] font-semibold cursor-pointer"
                                title="Cihaz kilidini aç"
                              >
                                <Unlock className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Kilidi Aç</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => startEditStudent(s)}
                              className="p-2.5 rounded-xl bg-[#F5F7FA] text-neutral-700 hover:bg-[#EBF3F9] hover:text-[#0B3954] cursor-pointer"
                              title="Düzenle"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteStudent(s.id, s.full_name)}
                              className="p-2.5 rounded-xl bg-red-50 text-red-600 hover:bg-red-100 cursor-pointer"
                              title="Sil"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
                </div>
                {renderLoadMore(visibleStudents.length, filteredStudents.length)}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* MODAL: CLASSROOM BOARD PIN PROJECTION */}
      {boardOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#0B3954] text-white flex flex-col justify-between p-6 sm:p-10"
          onClick={() => setBoardOpen(false)}
        >
          <div
            className="max-w-3xl w-full mx-auto flex items-center justify-between gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <img
                src="/caku-logo.png"
                alt="ÇAKÜ"
                className="w-11 h-11 object-contain bg-white rounded-full p-1"
              />
              <div>
                <div className="text-[15px] font-semibold">{data.sessionTitle}</div>
                <div className="text-[13px] text-white/70">NotVer ÇAKÜ · Sınıf Oylama Oturumu</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setBoardOpen(false)}
              className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              aria-label="Kapat"
            >
              <X className="w-6 h-6" />
            </button>
          </div>

          <div
            className="max-w-3xl w-full mx-auto text-center space-y-6 my-auto py-8"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/10 text-[14px] font-medium">
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  data.votingOpen ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                }`}
              />
              {data.votingOpen ? 'Oylama Açık' : 'Oylama Henüz Başlatılmadı'}
            </div>

            <div className="space-y-2">
              <div className="text-[15px] sm:text-[18px] uppercase tracking-[0.2em] text-white/70 font-medium">
                Oylama Numarası
              </div>
              <div className="font-mono text-6xl sm:text-8xl md:text-9xl font-bold tracking-[0.16em] text-white select-all">
                {formatPin(data.votingPin)}
              </div>
            </div>

            <div className="text-[16px] sm:text-[18px] text-white/80">
              <span className="font-mono font-bold text-white">{data.joinedCount}</span> /{' '}
              {data.totalStudents} öğrenci numarayı girerek katıldı
            </div>

            {customPinMode && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  regeneratePin(customPinVal);
                }}
                className="max-w-xs mx-auto flex items-center gap-2 pt-2"
              >
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={8}
                  value={customPinVal}
                  onChange={(e) => setCustomPinVal(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="4-8 haneli kod"
                  autoFocus
                  className="flex-1 px-4 py-2.5 rounded-xl bg-white text-neutral-900 font-mono text-[18px] text-center tracking-widest focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={pinBusy || customPinVal.length < 4}
                  className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-[14px] font-semibold cursor-pointer disabled:opacity-40"
                >
                  Kaydet
                </button>
              </form>
            )}

            {pinError && (
              <div className="text-[14px] text-amber-300 font-medium">{pinError}</div>
            )}
          </div>

          <div
            className="max-w-3xl w-full mx-auto flex flex-wrap items-center justify-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={toggleVoting}
              className={`inline-flex items-center gap-2 px-5 py-3 rounded-xl text-[15px] font-semibold cursor-pointer ${
                data.votingOpen
                  ? 'bg-amber-400 text-amber-950 hover:bg-amber-300'
                  : 'bg-emerald-500 text-white hover:bg-emerald-400'
              }`}
            >
              {data.votingOpen ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              {data.votingOpen ? 'Oylamayı Durdur' : 'Oylamayı Başlat'}
            </button>

            <button
              type="button"
              disabled={pinBusy}
              onClick={() => regeneratePin()}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white/15 hover:bg-white/25 text-white text-[15px] font-semibold cursor-pointer disabled:opacity-40"
            >
              <RefreshCw className={`w-4 h-4 ${pinBusy ? 'animate-spin' : ''}`} />
              Yeni Kod Üret
            </button>

            <button
              type="button"
              onClick={() => {
                setCustomPinMode((v) => !v);
                setPinError(null);
              }}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-[15px] font-medium cursor-pointer"
            >
              <Pencil className="w-4 h-4" />
              Özel Kod Yaz
            </button>
          </div>
        </div>
      )}

      {/* MODAL: UPLOAD WORK CONFIRMATION */}
      {showUploadConfirmModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => !uploading && setShowUploadConfirmModal(false)}
        >
          <div
            className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-[#EBF3F9] text-[#0B3954] flex items-center justify-center shrink-0">
                <FileUp className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[18px] font-semibold text-neutral-900">
                  Ödevi Yüklemek İstediğinize Emin misiniz?
                </h3>
                <p className="text-[13px] text-neutral-500 mt-0.5">
                  Yüklemeden önce öğrenci ve dosya bilgilerini kontrol edin.
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-[#F8FAFC] border border-neutral-200 p-4 space-y-3 text-[14px]">
              <div>
                <div className="text-[12px] font-semibold uppercase tracking-wide text-neutral-400 mb-1.5">
                  {selectedStudentsList.length > 1
                    ? `Grup Üyeleri (${selectedStudentsList.length} kişi)`
                    : 'Öğrenci'}
                </div>
                <div className="space-y-1">
                  {selectedStudentsList.map((st) => (
                    <div key={st.id} className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-neutral-900">{st.full_name}</span>
                      <span className="font-mono text-[12px] text-neutral-500">{st.student_no}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-2.5 border-t border-neutral-200/80 flex items-center justify-between gap-2">
                <span className="text-neutral-500">Ödev adı:</span>
                <span className="font-semibold text-neutral-900 text-right">
                  {title.trim() || '(Otomatik isimlendirilecek)'}
                </span>
              </div>

              <div className="pt-2.5 border-t border-neutral-200/80 space-y-1">
                <div className="text-[12px] font-semibold uppercase tracking-wide text-neutral-400">
                  Dosyalar ({files.length})
                </div>
                {files.map((f, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 font-mono text-[12px] text-[#0B3954]"
                  >
                    <span className="truncate">{f.name}</span>
                    <span className="text-neutral-400 shrink-0">{formatFileSize(f.size)}</span>
                  </div>
                ))}
              </div>
            </div>

            {data.votingOpen && (
              <div className="px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-[13px] leading-relaxed">
                Oylama şu an <strong>açık</strong>. Onayladığınızda bu ödev anında diğer
                öğrencilerin puanlama sırasına düşer.
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={uploading}
                onClick={() => setShowUploadConfirmModal(false)}
                className="px-4 py-3 rounded-xl bg-neutral-100 text-neutral-700 text-[14px] font-semibold cursor-pointer"
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={uploading}
                onClick={confirmAndUploadWork}
                className="px-5 py-3 rounded-xl bg-[#0B3954] hover:bg-[#104768] text-white text-[14px] font-semibold cursor-pointer disabled:opacity-40"
              >
                {uploading ? 'Yükleniyor…' : 'Onayla ve Yükle'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: GENERIC BRANDED CONFIRMATION DIALOG */}
      {confirmDialog && (
        <div
          className="fixed inset-0 z-[60] bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => !confirmBusy && setConfirmDialog(null)}
        >
          <div
            className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3.5">
              <div
                className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                  confirmDialog.tone === 'danger'
                    ? 'bg-red-100 text-red-700'
                    : confirmDialog.tone === 'warning'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-[#EBF3F9] text-[#0B3954]'
                }`}
              >
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[18px] font-semibold text-neutral-900">
                  {confirmDialog.title}
                </h3>
                {confirmDialog.subtitle && (
                  <p className="text-[13px] text-neutral-500 mt-0.5 truncate">
                    {confirmDialog.subtitle}
                  </p>
                )}
              </div>
            </div>

            <p className="text-[14px] text-neutral-700 leading-relaxed">{confirmDialog.body}</p>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmDialog(null)}
                className="px-4 py-3 rounded-xl bg-neutral-100 text-neutral-700 text-[14px] font-semibold cursor-pointer"
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={async () => {
                  setConfirmBusy(true);
                  try {
                    await confirmDialog.onConfirm();
                    setConfirmDialog(null);
                  } catch (err: any) {
                    setConfirmDialog(null);
                    setNotice({ kind: 'error', text: err.message });
                  } finally {
                    setConfirmBusy(false);
                  }
                }}
                className={`px-5 py-3 rounded-xl text-white text-[14px] font-semibold cursor-pointer disabled:opacity-40 ${
                  confirmDialog.tone === 'danger'
                    ? 'bg-red-600 hover:bg-red-700'
                    : confirmDialog.tone === 'warning'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-[#0B3954] hover:bg-[#104768]'
                }`}
              >
                {confirmBusy ? 'İşleniyor…' : confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: DEMO BULK UPLOAD WARNING & CONFIRMATION */}
      {showDemoModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => !demoLoading && setShowDemoModal(false)}
        >
          <div
            className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[18px] font-semibold text-neutral-900">
                  Demo Ödev Yükleme Uyarısı
                </h3>
                <p className="text-[13px] text-amber-800 font-medium mt-0.5">
                  Bu işlem yalnızca deneme / test amaçlıdır
                </p>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-[14px] text-amber-950 space-y-2 leading-relaxed">
              <p>
                Bu buton <strong>gerçek öğrenci ödevlerini yüklemez</strong>. Sistem tarafından
                otomatik oluşturulmuş örnek (demo) dosyalar tüm öğrencilere dağıtılır.
              </p>
              <p className="text-[13px] text-amber-900">
                Onayladığınızda <strong>{data.totalStudents} öğrenciye</strong> kişi başı{' '}
                <strong>{demoPerStudent} adet</strong> ({demoType.toUpperCase()}) olmak üzere toplam{' '}
                <strong>{data.totalStudents * demoPerStudent} adet demo ödev</strong> eklenecektir.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={demoLoading}
                onClick={() => setShowDemoModal(false)}
                className="px-4 py-3 rounded-xl bg-neutral-100 text-neutral-700 text-[14px] font-semibold cursor-pointer"
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={demoLoading}
                onClick={confirmDemoSeed}
                className="px-5 py-3 rounded-xl bg-[#0B3954] hover:bg-[#104768] text-white text-[14px] font-semibold cursor-pointer disabled:opacity-40"
              >
                {demoLoading ? 'Yükleniyor…' : 'Anladım, Demo Yükle'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: RESET ALL WORKS & VOTES CONFIRMATION */}
      {showResetWorksModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => !resettingWorks && setShowResetWorksModal(false)}
        >
          <div
            className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-red-100 text-red-700 flex items-center justify-center shrink-0">
                <RotateCcw className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[18px] font-semibold text-neutral-900">
                  Tüm Ödevleri Sıfırla
                </h3>
                <p className="text-[13px] text-red-700 font-medium mt-0.5">
                  Bu işlem geri alınamaz
                </p>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-[14px] text-red-950 leading-relaxed">
              Sistemdeki <strong>{data.totalWorks} adet ödev</strong> ve bu ödevlere verilmiş{' '}
              <strong>{data.totalCastVotes} adet oy</strong> kalıcı olarak silinecektir. Kayıtlı{' '}
              <strong>{data.totalStudents} öğrenci listesi korunur</strong>.
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={resettingWorks}
                onClick={() => setShowResetWorksModal(false)}
                className="px-4 py-3 rounded-xl bg-neutral-100 text-neutral-700 text-[14px] font-semibold cursor-pointer"
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={resettingWorks}
                onClick={confirmClearAllWorks}
                className="px-5 py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-[14px] font-semibold cursor-pointer disabled:opacity-40"
              >
                {resettingWorks ? 'Sıfırlanıyor…' : 'Evet, Ödevleri Sıfırla'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: WORK UPDATE + STRICT VOTE RESET RULE */}
      {editingWork && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => !updatingWork && setEditingWork(null)}
        >
          <div
            className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-neutral-100">
              <div>
                <div className="font-mono text-[12px] text-[#4F86B0] font-semibold">
                  {editingWork.anonymous_code} · v{editingWork.version} · {editingWork.student_name}
                </div>
                <h3 className="text-[18px] font-semibold text-neutral-900 mt-0.5">
                  Ödevi Güncelle
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingWork(null)}
                className="p-2 rounded-xl text-neutral-400 hover:bg-neutral-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {editWorkError && (
              <div className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-[13px] font-medium">
                {editWorkError}
              </div>
            )}

            <form onSubmit={handleUpdateWork} className="space-y-4">
              <div>
                <label className="block text-[14px] font-medium text-neutral-700 mb-1.5">
                  Ödev adı
                </label>
                <input
                  type="text"
                  required
                  value={editWorkTitle}
                  onChange={(e) => setEditWorkTitle(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl bg-[#F8FAFC] border border-neutral-200 text-[15px] focus:outline-none focus:bg-white focus:border-[#0B3954]"
                />
              </div>

              <div>
                <label className="block text-[14px] font-medium text-neutral-700 mb-1.5">
                  Yeni dosya yükle (isteğe bağlı)
                </label>
                <label className="flex items-center justify-between px-4 py-3.5 rounded-xl bg-[#F8FAFC] border-2 border-dashed border-neutral-300 cursor-pointer text-[14px] text-neutral-600">
                  <span>
                    {editWorkFiles.length > 0
                      ? `${editWorkFiles.length} yeni dosya seçildi`
                      : 'PDF, JPG, JPEG veya PPTX seçin'}
                  </span>
                  <span className="font-semibold text-[#0B3954]">Seç</span>
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.jpg,.jpeg,.pptx"
                    onChange={(e) => {
                      setEditWorkFiles(Array.from(e.target.files || []).slice(0, 10));
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              </div>

              {(data.votingOpen || editingWork.voteCount > 0) && (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-2.5 text-[13px] text-amber-950">
                  <div className="font-semibold">
                    {data.votingOpen
                      ? 'Oylama aktifken doğrudan düzenleme yapılamaz.'
                      : `Bu ödevde ${editingWork.voteCount} adet kayıtlı oy var.`}
                  </div>
                  <p className="text-amber-900/90 leading-relaxed">
                    Güncellemeyi onaylarsanız bu ödeve verilen mevcut{' '}
                    <strong>{editingWork.voteCount} oy sıfırlanır</strong> ve ödev yeni sürümüyle (
                    <span className="font-mono">v{editingWork.version + 1}</span>) tüm öğrencilerin
                    karşısına tekrar puanlanmak üzere düşer.
                  </p>
                  <label className="flex items-start gap-2.5 pt-1 cursor-pointer font-semibold">
                    <input
                      type="checkbox"
                      checked={confirmResetVotes}
                      onChange={(e) => setConfirmResetVotes(e.target.checked)}
                      className="mt-1 w-4 h-4 accent-[#0B3954]"
                    />
                    <span>Oyların sıfırlanmasını ve yeni sürümün yayınlanmasını onaylıyorum.</span>
                  </label>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={updatingWork}
                  onClick={() => setEditingWork(null)}
                  className="px-4 py-3 rounded-xl bg-neutral-100 text-neutral-700 text-[14px] font-semibold cursor-pointer"
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  disabled={
                    updatingWork ||
                    ((data.votingOpen || editingWork.voteCount > 0) && !confirmResetVotes)
                  }
                  className="px-5 py-3 rounded-xl bg-[#0B3954] hover:bg-[#104768] text-white text-[14px] font-semibold cursor-pointer disabled:opacity-40"
                >
                  {updatingWork
                    ? 'Güncelleniyor…'
                    : data.votingOpen || editingWork.voteCount > 0
                    ? 'Oyları Sıfırla ve Güncelle'
                    : 'Kaydet'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
