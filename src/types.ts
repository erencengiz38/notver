export interface User {
  id: number;
  order_no: number | null;
  student_no: string | null;
  username: string | null;
  full_name: string;
  role: 'teacher' | 'student';
}

export interface SubmissionFile {
  id?: number;
  file_token: string;
  original_name?: string;
  anonymous_label: string;
  mime_type: string;
  file_ext: string;
  size_bytes: number;
  sort_order: number;
}

export interface TeacherWorkOwner {
  id: number;
  order_no: number | null;
  student_no: string;
  full_name: string;
}

export interface TeacherWork {
  id: number;
  student_id: number;
  student_name: string;
  student_no: string;
  order_no: number | null;
  owners?: TeacherWorkOwner[];
  isGroup?: boolean;
  anonymous_code: string;
  title: string;
  version: number;
  created_at: string;
  updated_at?: string;
  files: SubmissionFile[];
  voteCount: number;
  expectedPeers: number;
  remainingPeers: number;
  average: number | null;
}

export interface TeacherStudentRow {
  id: number;
  order_no: number | null;
  student_no: string;
  full_name: string;
  isOnline: boolean;
  hasJoinedPin: boolean;
  isDeviceLocked: boolean;
  givenAverage: number | null;
  suspiciousVoter: { reason: string } | null;
  works: {
    id: number;
    anonymous_code: string;
    title: string;
    average: number | null;
    voteCount: number;
    expectedPeers: number;
  }[];
  generalAverage: number | null;
  votedCount: number;
  targetToVote: number;
  remainingToVote: number;
}

export interface TeacherVoteRow {
  id: number;
  work_id: number;
  voter_id: number;
  owner_id: number;
  owner_ids?: number[];
  voter_name: string;
  voter_no: string;
  owner_name: string;
  owner_no: string;
  anonymous_code: string;
  work_title: string;
  score: number;
  updated_at: string;
}

export interface TeacherDashboardData {
  votingOpen: boolean;
  votingPin: string;
  sessionTitle: string;
  deviceLockEnabled: boolean;
  olympicAverage: boolean;
  hideFirstPage: boolean;
  joinedCount: number;
  lockedCount: number;
  suspiciousCount: number;
  onlineCount: number;
  totalStudents: number;
  totalWorks: number;
  totalCastVotes: number;
  totalPossibleVotes: number;
  classAverage: number | null;
  students: TeacherStudentRow[];
  works: TeacherWork[];
  votes: TeacherVoteRow[];
}

export interface StudentPeerWork {
  id: number;
  anonymous_code: string;
  title: string;
  version: number;
  files: SubmissionFile[];
  myScore: number | null;
}

export interface StudentOwnWork {
  id: number;
  anonymous_code: string;
  title: string;
  version: number;
  groupSize?: number;
  files: SubmissionFile[];
  voteCount: number;
  expectedPeers: number;
  remainingPeers: number;
  average: number | null;
}

export interface StudentDashboardData {
  votingOpen: boolean;
  pinVerified: boolean;
  deviceBlocked: boolean;
  olympicAverage: boolean;
  hideFirstPage: boolean;
  sessionTitle: string;
  totalPeerWorks: number;
  peerWorks: StudentPeerWork[];
  myWorks: StudentOwnWork[];
  generalAverage: number | null;
}
