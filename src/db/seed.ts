import { db } from './index.ts';
import {
  plans,
  tenants,
  subscriptions,
  subscriptionInvoices,
  schoolProfiles,
  academicYears,
  semesters,
  employees,
  schoolClasses,
  subjects,
  teacherAssignments,
  students,
  guardians,
  studentGuardians,
  enrollments,
  items,
  stockMovements,
  distributions,
  invoices,
  payments,
  paymentAllocations,
  notifications,
  auditLogs,
  supportTickets,
  tenantMemberships,
} from './schema.ts';
import { eq } from 'drizzle-orm';

let seedPromise: Promise<void> | null = null;

export async function ensureSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runSeedIfEmpty().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}

async function runSeedIfEmpty(): Promise<void> {
  const existingPlans = await db.select().from(plans).limit(1);
  if (existingPlans.length > 0) {
    return;
  }

  // 1. Seed Plans (M01)
  const [starterPlan, growthPlan, foundationPlan] = await db
    .insert(plans)
    .values([
      {
        code: 'starter',
        name: 'Starter Sekolah',
        targetAudience: 'Untuk TK & SD skala rintisan hingga 200 siswa',
        monthlyPrice: 450000,
        yearlyPrice: 4500000,
        maxStudents: 200,
        features: {
          billing: true,
          distribution: true,
          parentPortal: true,
          attendance: false,
          academics: false,
          cbt: false,
          ppdb: false,
        },
      },
      {
        code: 'growth',
        name: 'Growth Terpadu',
        targetAudience: 'Untuk sekolah swasta berkembang hingga 600 siswa',
        monthlyPrice: 950000,
        yearlyPrice: 9500000,
        maxStudents: 600,
        features: {
          billing: true,
          distribution: true,
          parentPortal: true,
          attendance: true,
          academics: true,
          cbt: false,
          ppdb: false,
        },
      },
      {
        code: 'foundation',
        name: 'Yayasan Enterprise',
        targetAudience: 'Untuk yayasan multi-jenjang hingga 2.000 siswa',
        monthlyPrice: 1850000,
        yearlyPrice: 18500000,
        maxStudents: 2000,
        features: {
          billing: true,
          distribution: true,
          parentPortal: true,
          attendance: true,
          academics: true,
          cbt: true,
          ppdb: true,
        },
      },
    ])
    .returning();

  // 2. Seed Two Isolated Demo Tenants
  const [tenantSD, tenantSMA] = await db
    .insert(tenants)
    .values([
      {
        slug: 'sdit-cahaya-nusantara',
        name: 'SDIT Cahaya Nusantara',
        jenjang: 'SD',
        npsn: '20261045',
        address: 'Jl. Cendana Raya No. 18, Depok, Jawa Barat',
        phone: '021-77218490',
        email: 'admin@cahayanusantara.sch.id',
        brandColor: '#1B7A9E',
        status: 'active',
        gracePeriodDays: 14,
        readOnlyOnExpire: true,
      },
      {
        slug: 'sma-harapan-bangsa',
        name: 'SMA Harapan Bangsa',
        jenjang: 'SMA',
        npsn: '20268812',
        address: 'Jl. Merdeka Selatan No. 92, Bandung, Jawa Barat',
        phone: '022-4231990',
        email: 'tu@harapanbangsa.sch.id',
        brandColor: '#2E7D6F',
        status: 'trial',
        gracePeriodDays: 14,
        readOnlyOnExpire: true,
      },
    ])
    .returning();

  // 3. Subscriptions & Subscription Invoices (Manual Verification)
  const [subSD, subSMA] = await db
    .insert(subscriptions)
    .values([
      {
        tenantId: tenantSD.id,
        planId: growthPlan.id,
        billingCycle: 'monthly',
        status: 'active',
        trialEndsAt: null,
        currentPeriodStart: '2026-12-01',
        currentPeriodEnd: '2026-12-31',
      },
      {
        tenantId: tenantSMA.id,
        planId: starterPlan.id,
        billingCycle: 'monthly',
        status: 'trial',
        trialEndsAt: '2026-12-22',
        currentPeriodStart: '2026-12-01',
        currentPeriodEnd: '2026-12-22',
      },
    ])
    .returning();

  await db.insert(subscriptionInvoices).values([
    {
      subscriptionId: subSD.id,
      tenantId: tenantSD.id,
      invoiceNumber: 'SUB-2026-1201',
      periodLabel: 'Desember 2026',
      amount: growthPlan.monthlyPrice,
      dueDate: '2026-12-05',
      status: 'paid',
      proofNote: 'Transfer BCA a.n. Yayasan Cahaya Nusantara',
      proofRef: 'TRF-BCA-889102',
      verifiedAt: new Date('2026-12-02T09:15:00Z'),
    },
    {
      subscriptionId: subSMA.id,
      tenantId: tenantSMA.id,
      invoiceNumber: 'SUB-2026-1202',
      periodLabel: 'Aktivasi Paket Starter — Januari 2027',
      amount: starterPlan.monthlyPrice,
      dueDate: '2026-12-20',
      status: 'pending_verification',
      proofNote: 'Transfer Mandiri Bendahara SMA Harapan Bangsa',
      proofRef: 'TRF-MDR-442918',
    },
  ]);

  // 4. School Profiles
  await db.insert(schoolProfiles).values([
    {
      tenantId: tenantSD.id,
      vision: 'Membentuk generasi berakhlak mulia, literat, dan kolaboratif di era digital.',
      headmasterName: 'Dra. Ratna Wulandari',
      operationalHours: 'Senin - Jumat, 07:00 - 15:00 WIB',
      bankAccountInfo: 'Bank Syariah Indonesia (BSI) 7120-9910-44 a.n. Yayasan Cahaya Nusantara',
      receiptPrefix: 'KWT-CN',
    },
    {
      tenantId: tenantSMA.id,
      vision: 'Unggul dalam prestasi sains, kepemimpinan, dan karakter kebangsaan.',
      headmasterName: 'Drs. Eko Prasetyo, M.Pd.',
      operationalHours: 'Senin - Jumat, 06:45 - 15:30 WIB',
      bankAccountInfo: 'Bank Mandiri 131-0098-4412-9 a.n. SMA Harapan Bangsa Bandung',
      receiptPrefix: 'KWT-HB',
    },
  ]);

  // ==================== TENANT 1: SDIT CAHAYA NUSANTARA ====================
  const [aySDPrev, aySDCurr] = await db
    .insert(academicYears)
    .values([
      {
        tenantId: tenantSD.id,
        name: '2025/2026',
        startDate: '2025-07-14',
        endDate: '2026-06-20',
        isActive: false,
      },
      {
        tenantId: tenantSD.id,
        name: '2026/2027',
        startDate: '2026-07-13',
        endDate: '2027-06-19',
        isActive: true,
      },
    ])
    .returning();

  await db.insert(semesters).values([
    { tenantId: tenantSD.id, academicYearId: aySDCurr.id, name: 'Ganjil', isActive: true },
    { tenantId: tenantSD.id, academicYearId: aySDCurr.id, name: 'Genap', isActive: false },
  ]);

  const [empRatna, empBudi, empSari, empHendra, empRina] = await db
    .insert(employees)
    .values([
      {
        tenantId: tenantSD.id,
        nip: '19780412-001',
        fullName: 'Dra. Ratna Wulandari',
        position: 'Kepala Sekolah',
        employmentStatus: 'Tetap',
        phone: '0812-8801-1001',
        email: 'ratna@cahayanusantara.sch.id',
        joinDate: '2018-07-01',
      },
      {
        tenantId: tenantSD.id,
        nip: '19910520-004',
        fullName: 'Budi Santoso, S.Pd.',
        position: 'Guru',
        employmentStatus: 'Tetap',
        phone: '0813-7721-2004',
        email: 'budi@cahayanusantara.sch.id',
        joinDate: '2021-07-12',
      },
      {
        tenantId: tenantSD.id,
        nip: '19891103-002',
        fullName: 'Sari Lestari, S.E.',
        position: 'Bendahara',
        employmentStatus: 'Tetap',
        phone: '0812-9044-3002',
        email: 'sari@cahayanusantara.sch.id',
        joinDate: '2019-01-15',
      },
      {
        tenantId: tenantSD.id,
        nip: '19940219-005',
        fullName: 'Hendra Wijaya',
        position: 'TU',
        employmentStatus: 'Tetap',
        phone: '0856-9120-4005',
        email: 'hendra@cahayanusantara.sch.id',
        joinDate: '2022-02-01',
      },
      {
        tenantId: tenantSD.id,
        nip: '19960811-008',
        fullName: 'Rina Kartika',
        position: 'Petugas Distribusi',
        employmentStatus: 'Kontrak',
        phone: '0857-1182-5008',
        email: 'rina@cahayanusantara.sch.id',
        joinDate: '2023-07-01',
      },
    ])
    .returning();

  const [cls1A, cls2A, cls3A] = await db
    .insert(schoolClasses)
    .values([
      {
        tenantId: tenantSD.id,
        academicYearId: aySDCurr.id,
        name: '1A',
        gradeLevel: 'Kelas 1',
        roomName: 'Ruang Anggrek',
        homeroomEmployeeId: empBudi.id,
        capacity: 28,
      },
      {
        tenantId: tenantSD.id,
        academicYearId: aySDCurr.id,
        name: '2A',
        gradeLevel: 'Kelas 2',
        roomName: 'Ruang Melati',
        homeroomEmployeeId: empBudi.id,
        capacity: 28,
      },
      {
        tenantId: tenantSD.id,
        academicYearId: aySDCurr.id,
        name: '3A',
        gradeLevel: 'Kelas 3',
        roomName: 'Ruang Dahlia',
        homeroomEmployeeId: empRatna.id,
        capacity: 30,
      },
    ])
    .returning();

  const [subMtk, subBind, subIpas] = await db
    .insert(subjects)
    .values([
      {
        tenantId: tenantSD.id,
        code: 'MTK-SD',
        name: 'Matematika',
        curriculum: 'Kurikulum Merdeka',
        gradeLevel: 'Kelas 1-3',
      },
      {
        tenantId: tenantSD.id,
        code: 'BIN-SD',
        name: 'Bahasa Indonesia',
        curriculum: 'Kurikulum Merdeka',
        gradeLevel: 'Kelas 1-3',
      },
      {
        tenantId: tenantSD.id,
        code: 'IPAS-SD',
        name: 'Ilmu Pengetahuan Alam & Sosial',
        curriculum: 'Kurikulum Merdeka',
        gradeLevel: 'Kelas 1-3',
      },
    ])
    .returning();

  // Teacher Budi is assigned ONLY to 1A and 2A (NOT 3A — for PDD RBAC test!)
  await db.insert(teacherAssignments).values([
    {
      tenantId: tenantSD.id,
      employeeId: empBudi.id,
      academicYearId: aySDCurr.id,
      classId: cls1A.id,
      subjectId: subMtk.id,
      isHomeroom: true,
      scheduleLabel: 'Senin & Rabu, 07:30 - 09:00',
    },
    {
      tenantId: tenantSD.id,
      employeeId: empBudi.id,
      academicYearId: aySDCurr.id,
      classId: cls2A.id,
      subjectId: subIpas.id,
      isHomeroom: false,
      scheduleLabel: 'Selasa & Kamis, 09:30 - 11:00',
    },
  ]);

  const [stDimas, stAulia, stFajar, stKirana, stRafi, stNabila] = await db
    .insert(students)
    .values([
      {
        tenantId: tenantSD.id,
        nis: '260101',
        nisn: '0198810101',
        fullName: 'Dimas Pratama',
        gender: 'L',
        birthDate: '2019-04-12',
        address: 'Perum Pesona Khayangan Blok B4, Depok',
        status: 'active',
        achievements: ['Juara 2 Lomba Membaca Puisi Tingkat Gugus 2026'],
        restrictedNote: 'Alergi kacang ringan — koordinasi dengan UKS.',
      },
      {
        tenantId: tenantSD.id,
        nis: '260102',
        nisn: '0188810102',
        fullName: 'Aulia Rahma',
        gender: 'P',
        birthDate: '2018-09-21',
        address: 'Perum Pesona Khayangan Blok B4, Depok',
        status: 'active',
        achievements: ['Siswa Teladan Kedisiplinan Semester Ganjil'],
        restrictedNote: '',
      },
      {
        tenantId: tenantSD.id,
        nis: '260103',
        nisn: '0187720103',
        fullName: 'Fajar Nugroho',
        gender: 'L',
        birthDate: '2018-02-14',
        address: 'Jl. Margonda Residence No. 22, Depok',
        status: 'active',
        achievements: [],
        restrictedNote: '',
      },
      {
        tenantId: tenantSD.id,
        nis: '260104',
        nisn: '0187720104',
        fullName: 'Kirana Putri',
        gender: 'P',
        birthDate: '2018-11-05',
        address: 'Jl. Nusantara Raya No. 7, Depok',
        status: 'active',
        achievements: ['Finalis Olimpiade Sains Mini 2026'],
        restrictedNote: '',
      },
      {
        tenantId: tenantSD.id,
        nis: '260105',
        nisn: '0176630105',
        fullName: 'Rafi Ramadhan',
        gender: 'L',
        birthDate: '2017-06-30',
        address: 'Jl. Sawangan Indah No. 11, Depok',
        status: 'active',
        achievements: [],
        restrictedNote: 'Penerima keringanan beasiswa prestasi 25%.',
      },
      {
        tenantId: tenantSD.id,
        nis: '260106',
        nisn: '0176630106',
        fullName: 'Nabila Azzahra',
        gender: 'P',
        birthDate: '2017-08-19',
        address: 'Jl. Sawangan Indah No. 11, Depok',
        status: 'active',
        achievements: ['Juara 1 Tahfidz Juz 30 Tingkat Sekolah'],
        restrictedNote: '',
      },
    ])
    .returning();

  const [grdAgus, grdDewi, grdBambang, grdSiti] = await db
    .insert(guardians)
    .values([
      {
        tenantId: tenantSD.id,
        fullName: 'Agus Pratama',
        relation: 'Ayah',
        phone: '0812-3456-7801',
        email: 'agus.pratama@contoh.id',
        address: 'Perum Pesona Khayangan Blok B4, Depok',
      },
      {
        tenantId: tenantSD.id,
        fullName: 'Dewi Anggraini',
        relation: 'Ibu',
        phone: '0813-9876-5402',
        email: 'dewi.anggraini@contoh.id',
        address: 'Jl. Margonda Residence No. 22, Depok',
      },
      {
        tenantId: tenantSD.id,
        fullName: 'Bambang Susilo',
        relation: 'Ayah',
        phone: '0811-2233-4403',
        email: 'bambang.susilo@contoh.id',
        address: 'Jl. Nusantara Raya No. 7, Depok',
      },
      {
        tenantId: tenantSD.id,
        fullName: 'Siti Aminah',
        relation: 'Ibu',
        phone: '0856-7788-9904',
        email: 'siti.aminah@contoh.id',
        address: 'Jl. Sawangan Indah No. 11, Depok',
      },
    ])
    .returning();

  // Verified Guardian-Student links (Agus has 2 children: Dimas & Aulia)
  await db.insert(studentGuardians).values([
    {
      tenantId: tenantSD.id,
      studentId: stDimas.id,
      guardianId: grdAgus.id,
      relationship: 'Ayah Kandung',
      isPrimary: true,
      verifiedAt: new Date('2026-07-10T08:00:00Z'),
    },
    {
      tenantId: tenantSD.id,
      studentId: stAulia.id,
      guardianId: grdAgus.id,
      relationship: 'Ayah Kandung',
      isPrimary: true,
      verifiedAt: new Date('2026-07-10T08:00:00Z'),
    },
    {
      tenantId: tenantSD.id,
      studentId: stFajar.id,
      guardianId: grdDewi.id,
      relationship: 'Ibu Kandung',
      isPrimary: true,
      verifiedAt: new Date('2026-07-10T08:30:00Z'),
    },
    {
      tenantId: tenantSD.id,
      studentId: stKirana.id,
      guardianId: grdBambang.id,
      relationship: 'Ayah Kandung',
      isPrimary: true,
      verifiedAt: new Date('2026-07-11T09:00:00Z'),
    },
    {
      tenantId: tenantSD.id,
      studentId: stRafi.id,
      guardianId: grdSiti.id,
      relationship: 'Ibu Kandung',
      isPrimary: true,
      verifiedAt: new Date('2026-07-11T09:15:00Z'),
    },
    {
      tenantId: tenantSD.id,
      studentId: stNabila.id,
      guardianId: grdSiti.id,
      relationship: 'Ibu Kandung',
      isPrimary: true,
      verifiedAt: new Date('2026-07-11T09:15:00Z'),
    },
  ]);

  // Enrollments (history preserved + one active per period)
  await db.insert(enrollments).values([
    { tenantId: tenantSD.id, studentId: stAulia.id, academicYearId: aySDPrev.id, classId: cls1A.id, status: 'promoted' },
    { tenantId: tenantSD.id, studentId: stDimas.id, academicYearId: aySDCurr.id, classId: cls1A.id, status: 'active' },
    { tenantId: tenantSD.id, studentId: stAulia.id, academicYearId: aySDCurr.id, classId: cls1A.id, status: 'active' },
    { tenantId: tenantSD.id, studentId: stFajar.id, academicYearId: aySDCurr.id, classId: cls2A.id, status: 'active' },
    { tenantId: tenantSD.id, studentId: stKirana.id, academicYearId: aySDCurr.id, classId: cls2A.id, status: 'active' },
    { tenantId: tenantSD.id, studentId: stRafi.id, academicYearId: aySDCurr.id, classId: cls3A.id, status: 'active' },
    { tenantId: tenantSD.id, studentId: stNabila.id, academicYearId: aySDCurr.id, classId: cls3A.id, status: 'active' },
  ]);

  // Books & Uniforms Inventory (M06)
  const [itBuku1, itBuku2, itBatikM, itOlahragaL] = await db
    .insert(items)
    .values([
      {
        tenantId: tenantSD.id,
        code: 'BK-K1',
        name: 'Paket Buku Tematik Kelas 1 (4 Jilid)',
        category: 'buku',
        sizeVariant: 'Paket Kelas 1',
        unitPrice: 280000,
        stockQty: 14,
      },
      {
        tenantId: tenantSD.id,
        code: 'BK-K2',
        name: 'Paket Buku Tematik Kelas 2 (4 Jilid)',
        category: 'buku',
        sizeVariant: 'Paket Kelas 2',
        unitPrice: 295000,
        stockQty: 2,
      },
      {
        tenantId: tenantSD.id,
        code: 'SR-BTK-M',
        name: 'Seragam Batik Cahaya Nusantara',
        category: 'seragam',
        sizeVariant: 'Ukuran M',
        unitPrice: 145000,
        stockQty: 18,
      },
      {
        tenantId: tenantSD.id,
        code: 'SR-OLR-L',
        name: 'Seragam Olahraga Sekolah',
        category: 'seragam',
        sizeVariant: 'Ukuran L',
        unitPrice: 135000,
        stockQty: 1,
      },
    ])
    .returning();

  await db.insert(stockMovements).values([
    { tenantId: tenantSD.id, itemId: itBuku1.id, movementType: 'in', quantity: 20, note: 'Stok awal Tahun Ajaran 2026/2027' },
    { tenantId: tenantSD.id, itemId: itBuku2.id, movementType: 'in', quantity: 4, note: 'Pengiriman batch pertama penerbit' },
    { tenantId: tenantSD.id, itemId: itBatikM.id, movementType: 'in', quantity: 22, note: 'Stok awal konveksi resmi' },
    { tenantId: tenantSD.id, itemId: itOlahragaL.id, movementType: 'in', quantity: 3, note: 'Stok tersisa batch 1' },
  ]);

  await db.insert(distributions).values([
    {
      tenantId: tenantSD.id,
      studentId: stDimas.id,
      academicYearId: aySDCurr.id,
      itemId: itBuku1.id,
      allocatedQty: 2,
      takenQty: 2,
      status: 'completed',
      lastTakenAt: new Date('2026-07-15T09:00:00Z'),
      officerName: 'Rina Kartika',
      receiptNote: 'Diterima langsung oleh Ayah (Agus Pratama)',
    },
    {
      tenantId: tenantSD.id,
      studentId: stDimas.id,
      academicYearId: aySDCurr.id,
      itemId: itBatikM.id,
      allocatedQty: 2,
      takenQty: 1,
      status: 'partial',
      lastTakenAt: new Date('2026-07-18T10:15:00Z'),
      officerName: 'Rina Kartika',
      receiptNote: 'Diambil 1 stel, sisa 1 stel menunggu jadwal berikutnya',
    },
    {
      tenantId: tenantSD.id,
      studentId: stAulia.id,
      academicYearId: aySDCurr.id,
      itemId: itBuku1.id,
      allocatedQty: 1,
      takenQty: 0,
      status: 'unclaimed',
      officerName: null,
      receiptNote: null,
    },
    {
      tenantId: tenantSD.id,
      studentId: stFajar.id,
      academicYearId: aySDCurr.id,
      itemId: itBuku2.id,
      allocatedQty: 2,
      takenQty: 0,
      status: 'unclaimed',
      officerName: null,
      receiptNote: null,
    },
    {
      tenantId: tenantSD.id,
      studentId: stRafi.id,
      academicYearId: aySDCurr.id,
      itemId: itOlahragaL.id,
      allocatedQty: 2,
      takenQty: 0,
      status: 'unclaimed',
      officerName: null,
      receiptNote: null,
    },
  ]);

  // Billing & Invoices (M07) — Cover all statuses: paid, partial, unpaid, overdue, pending proof, rejected proof
  const [invDimasNov, invDimasDes, invAuliaDes, invFajarNov, invKiranaDes, invRafiDes, invNabilaDes] = await db
    .insert(invoices)
    .values([
      {
        tenantId: tenantSD.id,
        studentId: stDimas.id,
        academicYearId: aySDCurr.id,
        invoiceNumber: 'INV-CN-202611-001',
        billingType: 'SPP',
        periodMonth: '2026-11',
        title: 'SPP Bulan November 2026',
        grossAmount: 650000,
        discountAmount: 0,
        discountType: 'none',
        netAmount: 650000,
        paidAmount: 650000,
        dueDate: '2026-11-10',
        status: 'paid',
      },
      {
        tenantId: tenantSD.id,
        studentId: stDimas.id,
        academicYearId: aySDCurr.id,
        invoiceNumber: 'INV-CN-202612-001',
        billingType: 'SPP',
        periodMonth: '2026-12',
        title: 'SPP Bulan Desember 2026',
        grossAmount: 650000,
        discountAmount: 0,
        discountType: 'none',
        netAmount: 650000,
        paidAmount: 300000,
        dueDate: '2026-12-20',
        status: 'partial',
      },
      {
        tenantId: tenantSD.id,
        studentId: stAulia.id,
        academicYearId: aySDCurr.id,
        invoiceNumber: 'INV-CN-202612-002',
        billingType: 'SPP',
        periodMonth: '2026-12',
        title: 'SPP Bulan Desember 2026',
        grossAmount: 650000,
        discountAmount: 50000,
        discountType: 'potongan',
        netAmount: 600000,
        paidAmount: 0,
        dueDate: '2026-12-20',
        status: 'unpaid',
      },
      {
        tenantId: tenantSD.id,
        studentId: stFajar.id,
        academicYearId: aySDCurr.id,
        invoiceNumber: 'INV-CN-202611-003',
        billingType: 'SPP',
        periodMonth: '2026-11',
        title: 'SPP Bulan November 2026',
        grossAmount: 650000,
        discountAmount: 0,
        discountType: 'none',
        netAmount: 650000,
        paidAmount: 0,
        dueDate: '2026-11-10',
        status: 'overdue',
      },
      {
        tenantId: tenantSD.id,
        studentId: stKirana.id,
        academicYearId: aySDCurr.id,
        invoiceNumber: 'INV-CN-202612-004',
        billingType: 'SPP',
        periodMonth: '2026-12',
        title: 'SPP Bulan Desember 2026',
        grossAmount: 650000,
        discountAmount: 0,
        discountType: 'none',
        netAmount: 650000,
        paidAmount: 650000,
        dueDate: '2026-12-20',
        status: 'paid',
      },
      {
        tenantId: tenantSD.id,
        studentId: stRafi.id,
        academicYearId: aySDCurr.id,
        invoiceNumber: 'INV-CN-202612-005',
        billingType: 'SPP',
        periodMonth: '2026-12',
        title: 'SPP Bulan Desember 2026',
        grossAmount: 650000,
        discountAmount: 162500,
        discountType: 'beasiswa',
        netAmount: 487500,
        paidAmount: 0,
        dueDate: '2026-12-05',
        status: 'overdue',
      },
      {
        tenantId: tenantSD.id,
        studentId: stNabila.id,
        academicYearId: aySDCurr.id,
        invoiceNumber: 'INV-CN-202612-006',
        billingType: 'Kegiatan',
        periodMonth: '2026-12',
        title: 'Field Trip Sains & Edukasi Semester Ganjil',
        grossAmount: 250000,
        discountAmount: 0,
        discountType: 'none',
        netAmount: 250000,
        paidAmount: 250000,
        dueDate: '2026-12-15',
        status: 'paid',
      },
    ])
    .returning();

  // Seed Payments (Verified, Pending Verification, Rejected)
  const [payDimasNov, payDimasCicil, payKiranaDes, payNabilaDes, payFajarPending, payAuliaRejected] = await db
    .insert(payments)
    .values([
      {
        tenantId: tenantSD.id,
        studentId: stDimas.id,
        receiptNumber: 'KWT-CN-202611-001',
        method: 'manual_transfer',
        amount: 650000,
        paymentDate: '2026-11-05',
        proofReference: 'BSI-TRF-261105-991',
        proofFileName: 'bukti-bsi-dimas-nov.jpg',
        payerNote: 'Transfer SPP November Dimas',
        status: 'verified',
        verifiedAt: new Date('2026-11-05T14:20:00Z'),
      },
      {
        tenantId: tenantSD.id,
        studentId: stDimas.id,
        receiptNumber: 'KWT-CN-202612-002',
        method: 'cash',
        amount: 300000,
        paymentDate: '2026-12-03',
        proofReference: 'TUNAI-LOKET-01',
        payerNote: 'Cicilan tahap 1 SPP Desember',
        status: 'verified',
        verifiedAt: new Date('2026-12-03T09:10:00Z'),
      },
      {
        tenantId: tenantSD.id,
        studentId: stKirana.id,
        receiptNumber: 'KWT-CN-202612-003',
        method: 'manual_transfer',
        amount: 650000,
        paymentDate: '2026-12-04',
        proofReference: 'BCA-TRF-261204-512',
        proofFileName: 'struk-kirana-des.png',
        payerNote: 'SPP Desember Kirana 2A',
        status: 'verified',
        verifiedAt: new Date('2026-12-04T11:30:00Z'),
      },
      {
        tenantId: tenantSD.id,
        studentId: stNabila.id,
        receiptNumber: 'KWT-CN-202612-004',
        method: 'cash',
        amount: 250000,
        paymentDate: '2026-12-06',
        proofReference: 'TUNAI-LOKET-02',
        payerNote: 'Lunas kegiatan field trip',
        status: 'verified',
        verifiedAt: new Date('2026-12-06T10:00:00Z'),
      },
      {
        tenantId: tenantSD.id,
        studentId: stFajar.id,
        receiptNumber: 'KWT-CN-202612-005',
        method: 'manual_transfer',
        amount: 650000,
        paymentDate: '2026-12-08',
        proofReference: 'BRI-TRF-261208-773',
        proofFileName: 'transfer-fajar-nov.jpg',
        payerNote: 'Mohon verifikasi pelunasan SPP November Fajar',
        status: 'pending_verification',
      },
      {
        tenantId: tenantSD.id,
        studentId: stAulia.id,
        receiptNumber: 'KWT-CN-202612-006',
        method: 'manual_transfer',
        amount: 600000,
        paymentDate: '2026-12-07',
        proofReference: 'BSI-TRF-UNCLEAR',
        proofFileName: 'foto-struk-buram.jpg',
        payerNote: 'Transfer SPP Aulia',
        status: 'rejected',
        rejectionReason: 'Nominal pada foto bukti transfer terpotong dan nomor referensi tidak terbaca. Mohon unggah ulang bukti yang jelas.',
      },
    ])
    .returning();

  // Payment Allocations (ONLY verified payments affect invoice.paidAmount; pending & rejected hold planned allocations for verification)
  await db.insert(paymentAllocations).values([
    { tenantId: tenantSD.id, paymentId: payDimasNov.id, invoiceId: invDimasNov.id, allocatedAmount: 650000 },
    { tenantId: tenantSD.id, paymentId: payDimasCicil.id, invoiceId: invDimasDes.id, allocatedAmount: 300000 },
    { tenantId: tenantSD.id, paymentId: payKiranaDes.id, invoiceId: invKiranaDes.id, allocatedAmount: 650000 },
    { tenantId: tenantSD.id, paymentId: payNabilaDes.id, invoiceId: invNabilaDes.id, allocatedAmount: 250000 },
    { tenantId: tenantSD.id, paymentId: payFajarPending.id, invoiceId: invFajarNov.id, allocatedAmount: 650000 },
    { tenantId: tenantSD.id, paymentId: payAuliaRejected.id, invoiceId: invAuliaDes.id, allocatedAmount: 600000 },
  ]);

  // Notifications & Announcements (M08)
  await db.insert(notifications).values([
    {
      tenantId: tenantSD.id,
      targetType: 'school',
      category: 'announcement',
      title: 'Jadwal Pembagian Rapor Semester Ganjil 2026/2027',
      message: 'Yth. Bapak/Ibu Wali Murid SDIT Cahaya Nusantara, pembagian hasil belajar semester ganjil dilaksanakan pada Sabtu, 19 Desember 2026 pukul 08:00 - 11:30 WIB di ruang kelas masing-masing.',
    },
    {
      tenantId: tenantSD.id,
      targetType: 'class',
      targetClassId: cls1A.id,
      category: 'announcement',
      title: 'Pengumuman Kelas 1A — Membawa Perlengkapan Mewarnai',
      message: 'Untuk kegiatan proyek P5 hari Jumat, siswa Kelas 1A diharapkan membawa krayon dan kertas gambar A4.',
    },
    {
      tenantId: tenantSD.id,
      targetType: 'guardian',
      targetGuardianId: grdAgus.id,
      category: 'spp_reminder',
      title: 'Pengingat SPP Desember 2026 — Aulia Rahma',
      message: 'Yth. Bapak Agus Pratama, tagihan SPP Bulan Desember 2026 ananda Aulia Rahma sebesar Rp600.000 jatuh tempo pada 20 Desember 2026. Mohon abaikan bila sudah melunasi.',
      dedupeKey: `spp:${invAuliaDes.id}:before_due`,
    },
    {
      tenantId: tenantSD.id,
      targetType: 'guardian',
      targetGuardianId: grdAgus.id,
      category: 'distribution_reminder',
      title: 'Pengambilan Sisa Seragam Batik & Paket Buku',
      message: 'Sisa 1 stel Seragam Batik (Dimas Pratama) dan 1 Paket Buku Tematik Kelas 1 (Aulia Rahma) sudah tersedia di Ruang Distribusi pada jam kerja.',
    },
  ]);

  // ==================== TENANT 2: SMA HARAPAN BANGSA ====================
  const [aySMACurr] = await db
    .insert(academicYears)
    .values([
      {
        tenantId: tenantSMA.id,
        name: '2026/2027',
        startDate: '2026-07-13',
        endDate: '2027-06-19',
        isActive: true,
      },
    ])
    .returning();

  await db.insert(semesters).values([
    { tenantId: tenantSMA.id, academicYearId: aySMACurr.id, name: 'Ganjil', isActive: true },
  ]);

  const [empEko, empNadia, empJoko] = await db
    .insert(employees)
    .values([
      {
        tenantId: tenantSMA.id,
        nip: '19750910-101',
        fullName: 'Drs. Eko Prasetyo, M.Pd.',
        position: 'Kepala Sekolah',
        employmentStatus: 'Tetap',
        phone: '0812-2200-1101',
        email: 'eko@harapanbangsa.sch.id',
        joinDate: '2016-07-01',
      },
      {
        tenantId: tenantSMA.id,
        nip: '19880314-102',
        fullName: 'Nadia Kusuma, M.Pd.',
        position: 'Guru',
        employmentStatus: 'Tetap',
        phone: '0813-2200-1102',
        email: 'nadia@harapanbangsa.sch.id',
        joinDate: '2020-07-01',
      },
      {
        tenantId: tenantSMA.id,
        nip: '19900722-103',
        fullName: 'Joko Santosa, S.Ak.',
        position: 'Bendahara',
        employmentStatus: 'Tetap',
        phone: '0815-2200-1103',
        email: 'joko@harapanbangsa.sch.id',
        joinDate: '2021-01-10',
      },
    ])
    .returning();

  const [clsXIPA1, clsXIIPS1] = await db
    .insert(schoolClasses)
    .values([
      {
        tenantId: tenantSMA.id,
        academicYearId: aySMACurr.id,
        name: 'X IPA 1',
        gradeLevel: 'Kelas X',
        roomName: 'Gedung B-201',
        homeroomEmployeeId: empNadia.id,
        capacity: 32,
      },
      {
        tenantId: tenantSMA.id,
        academicYearId: aySMACurr.id,
        name: 'XI IPS 1',
        gradeLevel: 'Kelas XI',
        roomName: 'Gedung B-204',
        homeroomEmployeeId: empEko.id,
        capacity: 32,
      },
    ])
    .returning();

  const [subFisika, subEkonomi] = await db
    .insert(subjects)
    .values([
      { tenantId: tenantSMA.id, code: 'FIS-X', name: 'Fisika', curriculum: 'Kurikulum Merdeka', gradeLevel: 'Kelas X' },
      { tenantId: tenantSMA.id, code: 'EKO-XI', name: 'Ekonomi', curriculum: 'Kurikulum Merdeka', gradeLevel: 'Kelas XI' },
    ])
    .returning();

  await db.insert(teacherAssignments).values([
    {
      tenantId: tenantSMA.id,
      employeeId: empNadia.id,
      academicYearId: aySMACurr.id,
      classId: clsXIPA1.id,
      subjectId: subFisika.id,
      isHomeroom: true,
      scheduleLabel: 'Senin & Kamis, 08:00 - 09:30',
    },
  ]);

  const [stBagas, stCitra, stKevin] = await db
    .insert(students)
    .values([
      {
        tenantId: tenantSMA.id,
        nis: '261001',
        nisn: '0109910001',
        fullName: 'Bagas Aditya',
        gender: 'L',
        birthDate: '2010-05-11',
        address: 'Jl. Dago Pakar No. 5, Bandung',
        status: 'active',
        achievements: ['Medali Perunggu OSN Fisika Kota Bandung'],
        restrictedNote: '',
      },
      {
        tenantId: tenantSMA.id,
        nis: '261002',
        nisn: '0109910002',
        fullName: 'Citra Maharani',
        gender: 'P',
        birthDate: '2010-10-02',
        address: 'Jl. Setiabudi No. 41, Bandung',
        status: 'active',
        achievements: [],
        restrictedNote: '',
      },
      {
        tenantId: tenantSMA.id,
        nis: '261003',
        nisn: '0098810003',
        fullName: 'Kevin Gunawan',
        gender: 'L',
        birthDate: '2009-03-27',
        address: 'Jl. Riau No. 19, Bandung',
        status: 'active',
        achievements: [],
        restrictedNote: '',
      },
    ])
    .returning();

  const [grdHendro, grdLilis] = await db
    .insert(guardians)
    .values([
      {
        tenantId: tenantSMA.id,
        fullName: 'Hendro Aditya',
        relation: 'Ayah',
        phone: '0812-2001-8891',
        email: 'hendro.aditya@contoh.id',
        address: 'Jl. Dago Pakar No. 5, Bandung',
      },
      {
        tenantId: tenantSMA.id,
        fullName: 'Lilis Suryani',
        relation: 'Ibu',
        phone: '0813-2001-8892',
        email: 'lilis.suryani@contoh.id',
        address: 'Jl. Setiabudi No. 41, Bandung',
      },
    ])
    .returning();

  await db.insert(studentGuardians).values([
    { tenantId: tenantSMA.id, studentId: stBagas.id, guardianId: grdHendro.id, relationship: 'Ayah', isPrimary: true, verifiedAt: new Date('2026-07-12T08:00:00Z') },
    { tenantId: tenantSMA.id, studentId: stCitra.id, guardianId: grdLilis.id, relationship: 'Ibu', isPrimary: true, verifiedAt: new Date('2026-07-12T08:00:00Z') },
    { tenantId: tenantSMA.id, studentId: stKevin.id, guardianId: grdLilis.id, relationship: 'Wali', isPrimary: true, verifiedAt: new Date('2026-07-12T08:00:00Z') },
  ]);

  await db.insert(enrollments).values([
    { tenantId: tenantSMA.id, studentId: stBagas.id, academicYearId: aySMACurr.id, classId: clsXIPA1.id, status: 'active' },
    { tenantId: tenantSMA.id, studentId: stCitra.id, academicYearId: aySMACurr.id, classId: clsXIPA1.id, status: 'active' },
    { tenantId: tenantSMA.id, studentId: stKevin.id, academicYearId: aySMACurr.id, classId: clsXIIPS1.id, status: 'active' },
  ]);

  const [itAlmamater] = await db
    .insert(items)
    .values([
      {
        tenantId: tenantSMA.id,
        code: 'ALM-L',
        name: 'Jas Almamater SMA Harapan Bangsa',
        category: 'seragam',
        sizeVariant: 'Ukuran L',
        unitPrice: 240000,
        stockQty: 10,
      },
    ])
    .returning();

  await db.insert(distributions).values([
    {
      tenantId: tenantSMA.id,
      studentId: stBagas.id,
      academicYearId: aySMACurr.id,
      itemId: itAlmamater.id,
      allocatedQty: 1,
      takenQty: 1,
      status: 'completed',
      lastTakenAt: new Date('2026-07-20T10:00:00Z'),
      officerName: 'Joko Santosa, S.Ak.',
      receiptNote: 'Diterima siswa langsung',
    },
    {
      tenantId: tenantSMA.id,
      studentId: stCitra.id,
      academicYearId: aySMACurr.id,
      itemId: itAlmamater.id,
      allocatedQty: 1,
      takenQty: 0,
      status: 'unclaimed',
    },
  ]);

  const [invBagasDes, invCitraDes] = await db
    .insert(invoices)
    .values([
      {
        tenantId: tenantSMA.id,
        studentId: stBagas.id,
        academicYearId: aySMACurr.id,
        invoiceNumber: 'INV-HB-202612-001',
        billingType: 'SPP',
        periodMonth: '2026-12',
        title: 'SPP Bulan Desember 2026',
        grossAmount: 1100000,
        discountAmount: 0,
        discountType: 'none',
        netAmount: 1100000,
        paidAmount: 1100000,
        dueDate: '2026-12-15',
        status: 'paid',
      },
      {
        tenantId: tenantSMA.id,
        studentId: stCitra.id,
        academicYearId: aySMACurr.id,
        invoiceNumber: 'INV-HB-202612-002',
        billingType: 'SPP',
        periodMonth: '2026-12',
        title: 'SPP Bulan Desember 2026',
        grossAmount: 1100000,
        discountAmount: 0,
        discountType: 'none',
        netAmount: 1100000,
        paidAmount: 0,
        dueDate: '2026-12-15',
        status: 'unpaid',
      },
    ])
    .returning();

  const [payBagasDes] = await db
    .insert(payments)
    .values([
      {
        tenantId: tenantSMA.id,
        studentId: stBagas.id,
        receiptNumber: 'KWT-HB-202612-001',
        method: 'manual_transfer',
        amount: 1100000,
        paymentDate: '2026-12-03',
        proofReference: 'MDR-TRF-261203-112',
        payerNote: 'SPP Desember Bagas X IPA 1',
        status: 'verified',
        verifiedAt: new Date('2026-12-03T13:00:00Z'),
      },
    ])
    .returning();

  await db.insert(paymentAllocations).values([
    { tenantId: tenantSMA.id, paymentId: payBagasDes.id, invoiceId: invBagasDes.id, allocatedAmount: 1100000 },
  ]);

  await db.insert(notifications).values([
    {
      tenantId: tenantSMA.id,
      targetType: 'school',
      category: 'announcement',
      title: 'Pelaksanaan Penilaian Akhir Semester (PAS) Ganjil',
      message: 'PAS Ganjil SMA Harapan Bangsa berlangsung 14 - 18 Desember 2026. Kartu ujian dapat diambil di ruang TU.',
    },
  ]);

  // Seed Support Ticket & Initial Audit Log
  await db.insert(supportTickets).values([
    {
      tenantId: tenantSMA.id,
      createdByEmail: 'tu@harapanbangsa.sch.id',
      subject: 'Konfirmasi Aktivasi Paket Starter Pasca Trial',
      message: 'Halo tim SekolahHub, kami sudah mengunggah referensi transfer aktivasi paket Starter untuk periode Januari 2027. Mohon dibantu verifikasi manualnya.',
      status: 'open',
    },
  ]);

  await db.insert(auditLogs).values([
    {
      tenantId: tenantSD.id,
      actorEmail: 'sari@cahayanusantara.sch.id',
      actorRole: 'treasurer',
      action: 'PAYMENT_VERIFIED',
      entityType: 'payment',
      entityId: String(payDimasNov.id),
      reason: 'Mutasi BSI terkonfirmasi sesuai nominal tagihan',
      metadata: { receiptNumber: payDimasNov.receiptNumber, amount: 650000 },
    },
    {
      tenantId: tenantSD.id,
      actorEmail: 'sari@cahayanusantara.sch.id',
      actorRole: 'treasurer',
      action: 'PAYMENT_REJECTED',
      entityType: 'payment',
      entityId: String(payAuliaRejected.id),
      reason: 'Foto bukti transfer buram dan nomor referensi tidak terbaca',
      metadata: { receiptNumber: payAuliaRejected.receiptNumber, amount: 600000 },
    },
  ]);
}

/**
 * Provision multi-role memberships for a newly signed-in user so they can operate
 * all 5 portals across the 2 seeded demo schools with genuine server-side RBAC.
 */
export async function ensureUserMemberships(userId: number): Promise<void> {
  if (process.env.ENABLE_DEMO_PROVISIONING !== 'true') {
    return;
  }

  const existing = await db
    .select()
    .from(tenantMemberships)
    .where(eq(tenantMemberships.userId, userId));

  if (existing.length > 0) {
    return;
  }

  const allTenants = await db.select().from(tenants);
  const tenantSD = allTenants.find((t) => t.slug === 'sdit-cahaya-nusantara');
  const tenantSMA = allTenants.find((t) => t.slug === 'sma-harapan-bangsa');

  const membershipsToInsert: Array<{
    userId: number;
    tenantId: number | null;
    role: string;
    label: string;
    employeeId?: number | null;
    studentId?: number | null;
    guardianId?: number | null;
  }> = [
    {
      userId,
      tenantId: null,
      role: 'saas_owner',
      label: 'SaaS Owner — Platform SekolahHub',
    },
  ];

  if (tenantSD) {
    const sdEmployees = await db.select().from(employees).where(eq(employees.tenantId, tenantSD.id));
    const sdStudents = await db.select().from(students).where(eq(students.tenantId, tenantSD.id));
    const sdGuardians = await db.select().from(guardians).where(eq(guardians.tenantId, tenantSD.id));

    const guruBudi = sdEmployees.find((e) => e.fullName.includes('Budi'));
    const siswaDimas = sdStudents.find((s) => s.nis === '260101');
    const waliAgus = sdGuardians.find((g) => g.fullName.includes('Agus'));

    membershipsToInsert.push(
      { userId, tenantId: tenantSD.id, role: 'school_admin', label: 'Admin Sekolah — SDIT Cahaya Nusantara' },
      { userId, tenantId: tenantSD.id, role: 'principal', label: 'Kepala Sekolah — SDIT Cahaya Nusantara' },
      { userId, tenantId: tenantSD.id, role: 'treasurer', label: 'Bendahara — SDIT Cahaya Nusantara' },
      { userId, tenantId: tenantSD.id, role: 'tu_staff', label: 'Tata Usaha (TU) — SDIT Cahaya Nusantara' },
      { userId, tenantId: tenantSD.id, role: 'distribution_officer', label: 'Petugas Distribusi — SDIT Cahaya Nusantara' },
      {
        userId,
        tenantId: tenantSD.id,
        role: 'teacher',
        label: 'Guru / Wali Kelas (Budi Santoso) — SDIT Cahaya Nusantara',
        employeeId: guruBudi?.id ?? null,
      },
      {
        userId,
        tenantId: tenantSD.id,
        role: 'student',
        label: 'Siswa (Dimas Pratama • 1A) — SDIT Cahaya Nusantara',
        studentId: siswaDimas?.id ?? null,
      },
      {
        userId,
        tenantId: tenantSD.id,
        role: 'parent',
        label: 'Wali Murid (Agus Pratama • 2 Anak) — SDIT Cahaya Nusantara',
        guardianId: waliAgus?.id ?? null,
      }
    );
  }

  if (tenantSMA) {
    membershipsToInsert.push(
      { userId, tenantId: tenantSMA.id, role: 'school_admin', label: 'Admin Sekolah — SMA Harapan Bangsa' },
      { userId, tenantId: tenantSMA.id, role: 'treasurer', label: 'Bendahara — SMA Harapan Bangsa' }
    );
  }

  await db.insert(tenantMemberships).values(membershipsToInsert);
}
