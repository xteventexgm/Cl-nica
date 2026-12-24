import {
  BatchStatus,
  CabinetStatus,
  DeviceStatus,
  EncounterStatus,
  IotDeviceType,
  OpportunityStage,
  PatientSegment,
  PrismaClient,
  RoleCode,
} from '@prisma/client';

const prisma = new PrismaClient();

function addDays(base: Date, days: number): Date {
  const d = new Date(base);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

async function main() {
  const now = new Date();

  // 1. Organización y Sedes (Sede Norte y Sede Sur — Machala)
  const org = await prisma.organization.upsert({
    where: { code: 'csl' },
    update: { name: 'Clínica Santa Lucía — Machala' },
    create: { code: 'csl', name: 'Clínica Santa Lucía — Machala' },
  });

  const sedeNorte = await prisma.branch.upsert({
    where: { code: 'sede-norte' },
    update: { name: 'Clínica Santa Lucía — Sede Norte' },
    create: {
      organizationId: org.id,
      code: 'sede-norte',
      name: 'Clínica Santa Lucía — Sede Norte',
      address: 'Av. 25 de Junio y Rocafuerte, Machala',
    },
  });

  const sedeSur = await prisma.branch.upsert({
    where: { code: 'sede-sur' },
    update: { name: 'Clínica Santa Lucía — Sede Sur' },
    create: {
      organizationId: org.id,
      code: 'sede-sur',
      name: 'Clínica Santa Lucía — Sede Sur',
      address: 'Av. Palmeras y Circunvalación Sur, Machala',
    },
  });

  // 2. Gabinetes inteligentes
  const gabNorte = await prisma.cabinet.upsert({
    where: { branchId_code: { branchId: sedeNorte.id, code: 'gab-01' } },
    update: { status: CabinetStatus.ONLINE },
    create: {
      branchId: sedeNorte.id,
      code: 'gab-01',
      name: 'Gabinete Custodia Quirófano Norte',
      location: 'Piso 2 — Quirófano Central',
      tempMinC: 2.0,
      tempMaxC: 8.0,
      status: CabinetStatus.ONLINE,
      lastSeenAt: now,
    },
  });

  const gabSur = await prisma.cabinet.upsert({
    where: { branchId_code: { branchId: sedeSur.id, code: 'gab-02' } },
    update: { status: CabinetStatus.ONLINE },
    create: {
      branchId: sedeSur.id,
      code: 'gab-02',
      name: 'Gabinete Custodia UCI Sur',
      location: 'Piso 1 — Unidad de Cuidados Intensivos',
      tempMinC: 2.0,
      tempMaxC: 8.0,
      status: CabinetStatus.ONLINE,
      lastSeenAt: now,
    },
  });

  // 3. Usuarios oficiales (7 roles — alineados con Keycloak realm)
  const usersSpec = [
    {
      oidcSub: 'kc-medico-norte',
      email: 'medico.norte@clinicasantalucia.ec',
      fullName: 'Dr. Carlos Mendoza',
      role: RoleCode.MEDICO,
      isGlobalScope: false,
      branches: [sedeNorte.id],
    },
    {
      oidcSub: 'kc-enfermeria-norte',
      email: 'enfermeria.norte@clinicasantalucia.ec',
      fullName: 'Lic. Lucía Paredes',
      role: RoleCode.ENFERMERIA,
      isGlobalScope: false,
      branches: [sedeNorte.id],
    },
    {
      oidcSub: 'kc-farmacia-norte',
      email: 'farmacia.norte@clinicasantalucia.ec',
      fullName: 'QF. Andrés Vera',
      role: RoleCode.FARMACIA,
      isGlobalScope: false,
      branches: [sedeNorte.id],
    },
    {
      oidcSub: 'kc-farmacia-sur',
      email: 'farmacia.sur@clinicasantalucia.ec',
      fullName: 'QF. María Elena Castro',
      role: RoleCode.FARMACIA,
      isGlobalScope: false,
      branches: [sedeSur.id],
    },
    {
      oidcSub: 'kc-facturacion-norte',
      email: 'facturacion.norte@clinicasantalucia.ec',
      fullName: 'Sofía Zambrano',
      role: RoleCode.FACTURACION,
      isGlobalScope: false,
      branches: [sedeNorte.id],
    },
    {
      oidcSub: 'kc-gerencia-global',
      email: 'gerencia@clinicasantalucia.ec',
      fullName: 'Ing. Valeria Torres',
      role: RoleCode.GERENCIA,
      isGlobalScope: true,
      branches: [sedeNorte.id, sedeSur.id],
    },
    {
      oidcSub: 'kc-auditoria-global',
      email: 'auditoria@clinicasantalucia.ec',
      fullName: 'CPA. Diego Rojas',
      role: RoleCode.AUDITORIA,
      isGlobalScope: true,
      branches: [sedeNorte.id, sedeSur.id],
    },
    {
      oidcSub: 'kc-admin-ti',
      email: 'admin.ti@clinicasantalucia.ec',
      fullName: 'Jairo Salvatierra',
      role: RoleCode.ADMIN_TI,
      isGlobalScope: true,
      branches: [sedeNorte.id, sedeSur.id],
    },
  ];

  const usersByEmail: Record<string, { id: string }> = {};
  for (const spec of usersSpec) {
    const user = await prisma.user.upsert({
      where: { email: spec.email },
      update: { fullName: spec.fullName, role: spec.role, isGlobalScope: spec.isGlobalScope },
      create: {
        oidcSub: spec.oidcSub,
        email: spec.email,
        fullName: spec.fullName,
        role: spec.role,
        isGlobalScope: spec.isGlobalScope,
      },
    });
    usersByEmail[spec.email] = user;
    for (const branchId of spec.branches) {
      await prisma.userBranch.upsert({
        where: { userId_branchId: { userId: user.id, branchId } },
        update: {},
        create: { userId: user.id, branchId },
      });
    }
  }

  // 4. Parámetros de negocio (cambio sorpresivo en defensa < 30 min)
  const settings = [
    { key: 'EXPIRY_WARNING_DAYS', value: '30', valueType: 'number', description: 'Ventana de días para alerta de vencimiento y capital en riesgo' },
    { key: 'EXPIRY_CRITICAL_DAYS', value: '15', valueType: 'number', description: 'Ventana crítica de vencimiento próximo' },
    { key: 'APPROVAL_ESCALATION_MINUTES', value: '15', valueType: 'number', description: 'Minutos antes de escalar aprobación crítica a gerencia (F2)' },
    { key: 'TEMP_MIN_C', value: '2', valueType: 'number', description: 'Temperatura mínima permitida cadena de frío (°C)' },
    { key: 'TEMP_MAX_C', value: '8', valueType: 'number', description: 'Temperatura máxima permitida cadena de frío (°C)' },
    { key: 'WASTAGE_APPROVAL_THRESHOLD_USD', value: '50', valueType: 'number', description: 'Monto USD mínimo de merma que requiere aprobación gerencial SoD' },
  ];

  for (const s of settings) {
    await prisma.systemSetting.upsert({
      where: { key: s.key },
      update: {},
      create: { ...s, updatedById: usersByEmail['admin.ti@clinicasantalucia.ec'].id },
    });
  }

  // 5. Productos (medicamentos controlados e insumos de alto costo)
  const fentanilo = await prisma.product.upsert({
    where: { sku: 'MED-FEN-050' },
    update: {},
    create: {
      sku: 'MED-FEN-050',
      name: 'Fentanilo Citrato 0.05 mg/mL Ampolla 10 mL',
      category: 'ANESTESICO_CONTROLADO',
      unitOfMeasure: 'AMPOLLA',
      isControlled: true,
      requiresColdChain: false,
      unitCostUsd: 18.5,
      unitPriceUsd: 35.0,
      minStockThreshold: 12,
      reorderQuantity: 40,
    },
  });

  const propofol = await prisma.product.upsert({
    where: { sku: 'MED-PRO-200' },
    update: {},
    create: {
      sku: 'MED-PRO-200',
      name: 'Propofol Emulsión 200 mg/20 mL (Cadena de Frío)',
      category: 'ANESTESICO_CONTROLADO',
      unitOfMeasure: 'VIAL',
      isControlled: true,
      requiresColdChain: true,
      tempMinC: 2.0,
      tempMaxC: 8.0,
      unitCostUsd: 24.0,
      unitPriceUsd: 48.0,
      minStockThreshold: 10,
      reorderQuantity: 30,
    },
  });

  const stent = await prisma.product.upsert({
    where: { sku: 'INS-STE-300' },
    update: {},
    create: {
      sku: 'INS-STE-300',
      name: 'Stent Coronario Farmacoactivo 3.0 x 18 mm',
      category: 'INSUMO_ALTO_COSTO',
      unitOfMeasure: 'UNIDAD',
      isControlled: true,
      requiresColdChain: false,
      unitCostUsd: 680.0,
      unitPriceUsd: 1150.0,
      minStockThreshold: 4,
      reorderQuantity: 8,
    },
  });

  // 6. Lotes escalonados para pruebas FEFO, R2 (vencido) y R3 (cadena de frío)
  const batchPropNear = await prisma.inventoryBatch.upsert({
    where: {
      branchId_productId_batchNumber: {
        branchId: sedeNorte.id,
        productId: propofol.id,
        batchNumber: 'LOT-PRO-2026-A',
      },
    },
    update: {},
    create: {
      branchId: sedeNorte.id,
      cabinetId: gabNorte.id,
      productId: propofol.id,
      batchNumber: 'LOT-PRO-2026-A',
      expiresAt: addDays(now, 20), // En riesgo (< 30d), primero por FEFO
      quantityInitial: 20,
      quantityAvailable: 20,
      unitCostUsd: 24.0,
      status: BatchStatus.DISPONIBLE,
    },
  });

  await prisma.inventoryBatch.upsert({
    where: {
      branchId_productId_batchNumber: {
        branchId: sedeNorte.id,
        productId: propofol.id,
        batchNumber: 'LOT-PRO-2026-B',
      },
    },
    update: {},
    create: {
      branchId: sedeNorte.id,
      cabinetId: gabNorte.id,
      productId: propofol.id,
      batchNumber: 'LOT-PRO-2026-B',
      expiresAt: addDays(now, 150),
      quantityInitial: 30,
      quantityAvailable: 30,
      unitCostUsd: 24.0,
      status: BatchStatus.DISPONIBLE,
    },
  });

  await prisma.inventoryBatch.upsert({
    where: {
      branchId_productId_batchNumber: {
        branchId: sedeNorte.id,
        productId: fentanilo.id,
        batchNumber: 'LOT-FEN-EXP-001',
      },
    },
    update: {},
    create: {
      branchId: sedeNorte.id,
      cabinetId: gabNorte.id,
      productId: fentanilo.id,
      batchNumber: 'LOT-FEN-EXP-001',
      expiresAt: addDays(now, -5), // Vencido para probar bloqueo R2
      quantityInitial: 5,
      quantityAvailable: 5,
      unitCostUsd: 18.5,
      status: BatchStatus.VENCIDO,
    },
  });

  const batchFenLoad = await prisma.inventoryBatch.upsert({
    where: {
      branchId_productId_batchNumber: {
        branchId: sedeNorte.id,
        productId: fentanilo.id,
        batchNumber: 'LOT-FEN-2026-LOAD10',
      },
    },
    update: {},
    create: {
      branchId: sedeNorte.id,
      cabinetId: gabNorte.id,
      productId: fentanilo.id,
      batchNumber: 'LOT-FEN-2026-LOAD10',
      expiresAt: addDays(now, 90),
      quantityInitial: 10,
      quantityAvailable: 10, // Ideal para prueba k6 50 vs 10
      unitCostUsd: 18.5,
      status: BatchStatus.DISPONIBLE,
    },
  });

  await prisma.inventoryBatch.upsert({
    where: {
      branchId_productId_batchNumber: {
        branchId: sedeSur.id,
        productId: stent.id,
        batchNumber: 'LOT-STE-SUR-01',
      },
    },
    update: {},
    create: {
      branchId: sedeSur.id,
      cabinetId: gabSur.id,
      productId: stent.id,
      batchNumber: 'LOT-STE-SUR-01',
      expiresAt: addDays(now, 180),
      quantityInitial: 6,
      quantityAvailable: 6,
      unitCostUsd: 680.0,
      status: BatchStatus.DISPONIBLE,
    },
  });

  // 7. Etiquetas RFID vinculadas a lotes
  await prisma.rfidTag.upsert({
    where: { tagId: 'RFID-PRO-A-001' },
    update: {},
    create: {
      tagId: 'RFID-PRO-A-001',
      branchId: sedeNorte.id,
      cabinetId: gabNorte.id,
      batchId: batchPropNear.id,
    },
  });

  await prisma.rfidTag.upsert({
    where: { tagId: 'RFID-FEN-L10-001' },
    update: {},
    create: {
      tagId: 'RFID-FEN-L10-001',
      branchId: sedeNorte.id,
      cabinetId: gabNorte.id,
      batchId: batchFenLoad.id,
    },
  });

  // 8. Pacientes ficticios, oportunidades y expedientes activos (CRM 360°)
  const patientNorte = await prisma.patient.upsert({
    where: { documentNumber: '0701234567' },
    update: {},
    create: {
      branchId: sedeNorte.id,
      documentNumber: '0701234567',
      fullName: 'Paciente Ficticio A. Morales',
      email: 'paciente.a@example.invalid',
      phone: '+593990000001',
      segment: PatientSegment.ALTO_RIESGO,
      allergies: 'Penicilina',
    },
  });

  const patientSur = await prisma.patient.upsert({
    where: { documentNumber: '0707654321' },
    update: {},
    create: {
      branchId: sedeSur.id,
      documentNumber: '0707654321',
      fullName: 'Paciente Ficticio B. Delgado',
      email: 'paciente.b@example.invalid',
      phone: '+593990000002',
      segment: PatientSegment.CRONICO,
    },
  });

  await prisma.encounter.upsert({
    where: { code: 'EXP-NORTE-2026-001' },
    update: {},
    create: {
      branchId: sedeNorte.id,
      patientId: patientNorte.id,
      code: 'EXP-NORTE-2026-001',
      attendingDoctorId: usersByEmail['medico.norte@clinicasantalucia.ec'].id,
      procedureName: 'Cirugía Laparoscópica Programada',
      status: EncounterStatus.ACTIVO,
    },
  });

  const existingOpp = await prisma.careOpportunity.findFirst({
    where: { patientId: patientNorte.id, title: 'Intervención Cardiológica Programada' },
  });
  if (!existingOpp) {
    await prisma.careOpportunity.create({
      data: {
        branchId: sedeNorte.id,
        patientId: patientNorte.id,
        title: 'Intervención Cardiológica Programada',
        stage: OpportunityStage.PROGRAMADO,
        estimatedCostUsd: 2450.0,
        assignedDoctorId: usersByEmail['medico.norte@clinicasantalucia.ec'].id,
        expectedDate: addDays(now, 7),
      },
    });
  }

  await prisma.encounter.upsert({
    where: { code: 'EXP-SUR-2026-001' },
    update: {},
    create: {
      branchId: sedeSur.id,
      patientId: patientSur.id,
      code: 'EXP-SUR-2026-001',
      attendingDoctorId: usersByEmail['medico.norte@clinicasantalucia.ec'].id,
      procedureName: 'Cateterismo Diagnóstico',
      status: EncounterStatus.ACTIVO,
    },
  });

  // 9. Proveedores SCM
  await prisma.supplier.upsert({
    where: { code: 'PROV-FARMA-01' },
    update: {},
    create: {
      code: 'PROV-FARMA-01',
      name: 'Distribuidora Médica Pacífico S.A.',
      taxId: '0991234567001',
      contactEmail: 'pedidos@pacificomedica.example.invalid',
      contactPhone: '+59342000111',
      leadTimeDays: 3,
      rating: 4.85,
    },
  });

  // 10. Dispositivos IoT base (convención clinic/csl/...)
  await prisma.iotDevice.upsert({
    where: { deviceId: 'csl-sede-norte-gab-01-sensor-01' },
    update: { status: DeviceStatus.ONLINE, lastSeenAt: now },
    create: {
      deviceId: 'csl-sede-norte-gab-01-sensor-01',
      branchId: sedeNorte.id,
      cabinetId: gabNorte.id,
      deviceType: IotDeviceType.TEMP_HUMIDITY,
      firmwareVersion: '1.2.0',
      status: DeviceStatus.ONLINE,
      uptimeSeconds: 86400,
      lastSeenAt: now,
    },
  });

  await prisma.iotDevice.upsert({
    where: { deviceId: 'csl-sede-norte-gab-01-rfid-01' },
    update: { status: DeviceStatus.ONLINE, lastSeenAt: now },
    create: {
      deviceId: 'csl-sede-norte-gab-01-rfid-01',
      branchId: sedeNorte.id,
      cabinetId: gabNorte.id,
      deviceType: IotDeviceType.RFID_READER,
      firmwareVersion: '1.2.0',
      status: DeviceStatus.ONLINE,
      uptimeSeconds: 86400,
      lastSeenAt: now,
    },
  });

  await prisma.iotDevice.upsert({
    where: { deviceId: 'csl-sede-sur-gab-02-sensor-01' },
    update: { status: DeviceStatus.ONLINE, lastSeenAt: now },
    create: {
      deviceId: 'csl-sede-sur-gab-02-sensor-01',
      branchId: sedeSur.id,
      cabinetId: gabSur.id,
      deviceType: IotDeviceType.TEMP_HUMIDITY,
      firmwareVersion: '1.2.0',
      status: DeviceStatus.ONLINE,
      uptimeSeconds: 43200,
      lastSeenAt: now,
    },
  });

  // 11. Pronóstico semilla para KPI/Analytics (Equipo 3A)
  await prisma.demandForecast.upsert({
    where: {
      branchId_productId_periodStart_modelVersion: {
        branchId: sedeNorte.id,
        productId: propofol.id,
        periodStart: new Date('2026-12-01T00:00:00Z'),
        modelVersion: 'holt-winters-v1',
      },
    },
    update: {},
    create: {
      branchId: sedeNorte.id,
      productId: propofol.id,
      periodStart: new Date('2026-12-01T00:00:00Z'),
      periodEnd: new Date('2026-12-31T00:00:00Z'),
      predictedQuantity: 45.0,
      actualQuantity: 42.0,
      baselineMovingAvg: 38.5,
      mapePct: 7.14,
      modelVersion: 'holt-winters-v1',
    },
  });

  console.log('Seed completado para Clínica Santa Lucía (Sede Norte y Sede Sur).');
}

main()
  .catch((err) => {
    console.error('Error en seed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
