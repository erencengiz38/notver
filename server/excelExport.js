import ExcelJS from 'exceljs';

function scoreToLetter(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '-';
  const s = Number(val);
  if (s >= 96) return 'A1';
  if (s >= 93) return 'A2';
  if (s >= 90) return 'A3';
  if (s >= 86) return 'B1';
  if (s >= 80) return 'B2';
  if (s >= 75) return 'B3';
  if (s >= 70) return 'C1';
  if (s >= 65) return 'C2';
  if (s >= 60) return 'C3';
  return 'F3';
}

function gradeStyle(letter) {
  if (letter.startsWith('A')) return { bg: 'FFDCFCE7', fg: 'FF14532D' }; // Emerald
  if (letter.startsWith('B')) return { bg: 'FFDBEAFE', fg: 'FF0B3954' }; // Steel Blue
  if (letter.startsWith('C')) return { bg: 'FFFEF3C7', fg: 'FF92400E' }; // Warm Amber
  if (letter === 'F3') return { bg: 'FFFEE2E2', fg: 'FF991B1B' }; // Soft Red
  return { bg: 'FFF3F4F6', fg: 'FF6B7280' }; // Neutral
}

const THIN_BORDER = {
  top: { style: 'thin', color: { argb: 'FFD9E2EC' } },
  left: { style: 'thin', color: { argb: 'FFD9E2EC' } },
  bottom: { style: 'thin', color: { argb: 'FFD9E2EC' } },
  right: { style: 'thin', color: { argb: 'FFD9E2EC' } },
};

const HEADER_BORDER = {
  top: { style: 'thin', color: { argb: 'FFFFFFFF' } },
  left: { style: 'thin', color: { argb: 'FFFFFFFF' } },
  bottom: { style: 'medium', color: { argb: 'FF0B3954' } },
  right: { style: 'thin', color: { argb: 'FFFFFFFF' } },
};

export async function buildStyledExcelBuffer(state) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'NotVer ÇAKÜ';
  wb.created = new Date();

  const today = new Date().toLocaleDateString('tr-TR');
  const avgMethod = state.olympicAverage
    ? 'Olimpik Ortalama (En düşük/yüksek 1 oy hariç)'
    : 'Standart Ortalama';

  // ==========================================
  // SHEET 1: NOT LİSTESİ (STUDENT GRADES)
  // ==========================================
  const ws = wb.addWorksheet('Not Listesi', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });

  ws.columns = [
    { key: 'order', width: 10 },
    { key: 'studentNo', width: 16 },
    { key: 'fullName', width: 28 },
    { key: 'works', width: 46 },
    { key: 'voting', width: 24 },
    { key: 'avg', width: 16 },
    { key: 'letter', width: 13 },
  ];

  // Row 1: Main Title Banner
  ws.mergeCells('A1:G1');
  const titleCell = ws.getCell('A1');
  titleCell.value = `ÇANKIRI KARATEKİN ÜNİVERSİTESİ — ${state.sessionTitle.toLocaleUpperCase('tr-TR')}`;
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B3954' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(1).height = 34;

  // Row 2: Metadata Info Strip
  ws.mergeCells('A2:G2');
  const metaCell = ws.getCell('A2');
  metaCell.value = `Tarih: ${today}   |   Öğrenci: ${state.totalStudents}   |   Yüklü Ödev: ${state.totalWorks}   |   Verilen Oy: ${state.totalCastVotes}/${state.totalPossibleVotes}   |   Yöntem: ${avgMethod}`;
  metaCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0B3954' } };
  metaCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEBF3F9' } };
  metaCell.alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(2).height = 22;

  // Row 3: Visual Spacer
  ws.getRow(3).height = 8;

  // Row 4: Color-Grouped Bold Column Headers
  const headerDefs = [
    { label: 'SIRA NO', bg: 'FF0B3954' },       // Identity group: Deep Navy
    { label: 'ÖĞRENCİ NO', bg: 'FF0B3954' },    // Identity group: Deep Navy
    { label: 'AD SOYAD', bg: 'FF0B3954' },      // Identity group: Deep Navy
    { label: 'ÖDEV PUANLARI', bg: 'FF286387' }, // Work breakdown: Steel Blue
    { label: 'OYLAMA DURUMU', bg: 'FF3D5A73' }, // Participation: Slate Blue
    { label: 'GENEL ORTALAMA', bg: 'FF0F6B4F' },// Final Grade: Deep Emerald
    { label: 'HARF NOTU', bg: 'FF0F6B4F' },     // Final Grade: Deep Emerald
  ];

  const headerRow = ws.getRow(4);
  headerRow.height = 28;
  headerDefs.forEach((h, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = h.label;
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: h.bg } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = HEADER_BORDER;
  });

  ws.autoFilter = { from: 'A4', to: 'G4' };

  // Data Rows
  state.students.forEach((s, idx) => {
    const worksSummary =
      s.works.length > 0
        ? s.works.map((w) => `${w.title}: ${w.average ?? '-'} (${w.voteCount} oy)`).join('  |  ')
        : 'Ödev yok';
    const letter = scoreToLetter(s.generalAverage);
    const votingText = s.suspiciousVoter
      ? `${s.votedCount}/${s.targetToVote} (Şüpheli Oy)`
      : `${s.votedCount}/${s.targetToVote} (${s.remainingToVote} kaldı)`;

    const row = ws.addRow([
      s.order_no ?? '',
      s.student_no,
      s.full_name,
      worksSummary,
      votingText,
      s.generalAverage !== null ? Number(s.generalAverage) : '-',
      letter,
    ]);

    const isEven = idx % 2 === 1;
    const zebraBg = isEven ? 'FFF8FAFC' : 'FFFFFFFF';
    row.height = s.works.length > 2 ? 32 : 23;

    for (let c = 1; c <= 7; c++) {
      const cell = row.getCell(c);
      cell.font = { name: 'Calibri', size: 11, color: { argb: 'FF1F2937' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebraBg } };
      cell.border = THIN_BORDER;
      cell.alignment = { vertical: 'middle', horizontal: c === 3 || c === 4 ? 'left' : 'center' };
    }

    // Order & Student No monospace-like emphasis
    row.getCell(1).font = { name: 'Calibri', size: 10, color: { argb: 'FF64748B' } };
    row.getCell(2).font = { name: 'Consolas', size: 10, color: { argb: 'FF0B3954' } };
    row.getCell(3).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
    row.getCell(4).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    row.getCell(4).font = { name: 'Calibri', size: 10, color: { argb: 'FF334155' } };

    // Participation highlight
    if (s.suspiciousVoter) {
      row.getCell(5).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
      row.getCell(5).font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF92400E' } };
    } else if (s.targetToVote > 0 && s.remainingToVote === 0) {
      row.getCell(5).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
      row.getCell(5).font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF065F46' } };
    }

    // Numeric Average Styling
    const avgCell = row.getCell(6);
    if (s.generalAverage !== null) {
      avgCell.numFmt = '0.00';
      avgCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0B3954' } };
      avgCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F6FB' } };
    } else {
      avgCell.font = { name: 'Calibri', size: 11, color: { argb: 'FF94A3B8' } };
    }

    // Color-Coded Letter Grade Badge Cell
    const gs = gradeStyle(letter);
    const letterCell = row.getCell(7);
    letterCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: gs.bg } };
    letterCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: gs.fg } };
  });

  // Summary Row: SINIF ORTALAMASI
  const classLetter = scoreToLetter(state.classAverage);
  const sumRow = ws.addRow([
    '',
    '',
    'SINIF ORTALAMASI',
    `${state.totalWorks} ödev değerlendirildi`,
    `${state.totalCastVotes} / ${state.totalPossibleVotes} oy`,
    state.classAverage !== null ? Number(state.classAverage) : '-',
    classLetter,
  ]);
  sumRow.height = 28;
  for (let c = 1; c <= 7; c++) {
    const cell = sumRow.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B3954' } };
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.border = HEADER_BORDER;
    cell.alignment = { vertical: 'middle', horizontal: c === 3 || c === 4 ? 'left' : 'center' };
  }
  if (state.classAverage !== null) {
    sumRow.getCell(6).numFmt = '0.00';
  }

  // ==========================================
  // SHEET 2: OY KAYITLARI (TRANSPARENT LOG)
  // ==========================================
  const wsVotes = wb.addWorksheet('Oy Kayıtları', {
    views: [{ state: 'frozen', ySplit: 3 }],
  });

  wsVotes.columns = [
    { key: 'voterName', width: 26 },
    { key: 'voterNo', width: 15 },
    { key: 'ownerName', width: 32 },
    { key: 'code', width: 13 },
    { key: 'title', width: 30 },
    { key: 'score', width: 14 },
    { key: 'letter', width: 12 },
  ];

  wsVotes.mergeCells('A1:G1');
  const vTitle = wsVotes.getCell('A1');
  vTitle.value = `OY KAYITLARI — ${state.sessionTitle.toLocaleUpperCase('tr-TR')} (${state.votes.length} oy)`;
  vTitle.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
  vTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B3954' } };
  vTitle.alignment = { vertical: 'middle', horizontal: 'center' };
  wsVotes.getRow(1).height = 30;
  wsVotes.getRow(2).height = 8;

  const vHeaders = [
    { label: 'OYLAYAN ÖĞRENCİ', bg: 'FF0B3954' },
    { label: 'OYLAYAN NO', bg: 'FF0B3954' },
    { label: 'ÖDEV SAHİBİ', bg: 'FF286387' },
    { label: 'ANONİM KOD', bg: 'FF286387' },
    { label: 'ÖDEV ADI', bg: 'FF286387' },
    { label: 'VERİLEN PUAN', bg: 'FF0F6B4F' },
    { label: 'HARF NOTU', bg: 'FF0F6B4F' },
  ];

  const vHeaderRow = wsVotes.getRow(3);
  vHeaderRow.height = 26;
  vHeaders.forEach((h, i) => {
    const cell = vHeaderRow.getCell(i + 1);
    cell.value = h.label;
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: h.bg } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = HEADER_BORDER;
  });

  wsVotes.autoFilter = { from: 'A3', to: 'G3' };

  state.votes.forEach((v, idx) => {
    const lt = scoreToLetter(v.score);
    const row = wsVotes.addRow([
      v.voter_name,
      v.voter_no,
      v.owner_name,
      v.anonymous_code,
      v.work_title,
      Number(v.score),
      lt,
    ]);
    row.height = 22;
    const zebraBg = idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
    for (let c = 1; c <= 7; c++) {
      const cell = row.getCell(c);
      cell.font = { name: 'Calibri', size: 10.5, color: { argb: 'FF1F2937' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebraBg } };
      cell.border = THIN_BORDER;
      cell.alignment = {
        vertical: 'middle',
        horizontal: c === 1 || c === 3 || c === 5 ? 'left' : 'center',
      };
    }
    row.getCell(1).font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF0F172A' } };
    row.getCell(2).font = { name: 'Consolas', size: 10, color: { argb: 'FF475569' } };
    row.getCell(4).font = { name: 'Consolas', size: 10, bold: true, color: { argb: 'FF0B3954' } };
    row.getCell(6).numFmt = '0.00';
    row.getCell(6).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0B3954' } };

    const gs = gradeStyle(lt);
    row.getCell(7).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: gs.bg } };
    row.getCell(7).font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: gs.fg } };
  });

  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
