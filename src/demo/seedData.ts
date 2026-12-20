export interface DemoProjectState {
  id: string;
  name: string;
  location: string;
  build_mode: 'turnkey' | 'self_managed';
  share_materials_with_owner: number;
  share_payroll_with_owner: number;
  contract_amount_centavos: number;
  downpayment_pct_bps: number;
  downpayment_paid_centavos: number;
  retention_pct_bps: number;
  default_cutoff_mode: 'mon_sat' | 'mon_sun';
  sunday_multiplier_bps: number;
  status: string;
  created_at: string;
  foreman_pin_hash: string | null;
  owner_pin_hash: string | null;
}

export interface DemoStore {
  project: DemoProjectState;
  milestones: any[];
  suppliers: any[];
  bomItems: any[];
  quotes: any[];
  deliveryReceipts: any[];
  workers: any[];
  openAttendance: any[];
  openVales: any[];
  finalizedRuns: any[];
  sitePhotos: any[];
  changeOrders: any[];
  billings: any[];
  paymentProofs: any[];
  ledgerEntries: { milestone_id: string | null; entry_type: string; amount_centavos: number }[];
}

export const DEMO_PROJECT_ID = 'demo-baguio-3storey';

export function createInitialDemoStore(): DemoStore {
  const todayIso = '2026-12-19';
  const weekDates = [
    '2026-12-14',
    '2026-12-15',
    '2026-12-16',
    '2026-12-17',
    '2026-12-18',
    '2026-12-19',
  ];

  const milestones = [
    {
      id: 'ms-1',
      project_id: DEMO_PROJECT_ID,
      sort_order: 1,
      name: 'Excavation & Site Prep',
      weight_bps: 1000,
      accomplished_bps: 10000,
      status: 'completed',
      material_budget_centavos: 18_000_000,
      labor_budget_centavos: 14_000_000,
    },
    {
      id: 'ms-2',
      project_id: DEMO_PROJECT_ID,
      sort_order: 2,
      name: 'Footings & Tie Beams',
      weight_bps: 2000,
      accomplished_bps: 10000,
      status: 'completed',
      material_budget_centavos: 65_000_000,
      labor_budget_centavos: 32_000_000,
    },
    {
      id: 'ms-3',
      project_id: DEMO_PROJECT_ID,
      sort_order: 3,
      name: 'Columns & Slabs',
      weight_bps: 2500,
      accomplished_bps: 6600,
      status: 'active',
      material_budget_centavos: 92_000_000,
      labor_budget_centavos: 44_000_000,
    },
    {
      id: 'ms-4',
      project_id: DEMO_PROJECT_ID,
      sort_order: 4,
      name: 'Masonry & Roofing',
      weight_bps: 2000,
      accomplished_bps: 0,
      status: 'upcoming',
      material_budget_centavos: 74_000_000,
      labor_budget_centavos: 36_000_000,
    },
    {
      id: 'ms-5',
      project_id: DEMO_PROJECT_ID,
      sort_order: 5,
      name: 'Rough-ins (Electrical & Plumbing)',
      weight_bps: 1000,
      accomplished_bps: 0,
      status: 'upcoming',
      material_budget_centavos: 38_000_000,
      labor_budget_centavos: 21_000_000,
    },
    {
      id: 'ms-6',
      project_id: DEMO_PROJECT_ID,
      sort_order: 6,
      name: 'Finishing & Punchlist',
      weight_bps: 1500,
      accomplished_bps: 0,
      status: 'upcoming',
      material_budget_centavos: 62_000_000,
      labor_budget_centavos: 30_000_000,
    },
  ];

  const suppliers = [
    {
      id: 'sup-baguio',
      project_id: DEMO_PROJECT_ID,
      name: 'Baguio Lumber & Hardware',
      phone: '0917-554-2210',
      delivery_fee_centavos: 150_000,
      free_delivery_threshold_centavos: 4_500_000,
    },
    {
      id: 'sup-cordillera',
      project_id: DEMO_PROJECT_ID,
      name: 'Cordillera Steel & Builders',
      phone: '0918-812-3304',
      delivery_fee_centavos: 200_000,
      free_delivery_threshold_centavos: 6_000_000,
    },
    {
      id: 'sup-latrinidad',
      project_id: DEMO_PROJECT_ID,
      name: 'La Trinidad Builders Supply',
      phone: '0927-441-9088',
      delivery_fee_centavos: 120_000,
      free_delivery_threshold_centavos: 3_500_000,
    },
  ];

  const bomItems = [
    {
      id: 'bom-cement',
      project_id: DEMO_PROJECT_ID,
      milestone_id: 'ms-3',
      name: 'Portland Cement (40kg)',
      unit: 'bags',
      quantity: 180,
      estimated_unit_centavos: 25_000,
      status: 'po_approved',
      awarded_supplier_id: 'sup-latrinidad',
      awarded_unit_centavos: 23_800,
    },
    {
      id: 'bom-rebar16',
      project_id: DEMO_PROJECT_ID,
      milestone_id: 'ms-3',
      name: '16mm Deformed Rebar (6m)',
      unit: 'pcs',
      quantity: 220,
      estimated_unit_centavos: 39_500,
      status: 'po_approved',
      awarded_supplier_id: 'sup-cordillera',
      awarded_unit_centavos: 37_200,
    },
    {
      id: 'bom-rebar10',
      project_id: DEMO_PROJECT_ID,
      milestone_id: 'ms-3',
      name: '10mm Deformed Rebar (6m)',
      unit: 'pcs',
      quantity: 160,
      estimated_unit_centavos: 16_500,
      status: 'canvassing',
      awarded_supplier_id: null,
      awarded_unit_centavos: null,
    },
    {
      id: 'bom-sand',
      project_id: DEMO_PROJECT_ID,
      milestone_id: 'ms-3',
      name: 'Washed Vibro Sand',
      unit: 'cu.m',
      quantity: 18,
      estimated_unit_centavos: 185_000,
      status: 'canvassing',
      awarded_supplier_id: null,
      awarded_unit_centavos: null,
    },
    {
      id: 'bom-gravel',
      project_id: DEMO_PROJECT_ID,
      milestone_id: 'ms-3',
      name: '3/4 Crushed Gravel',
      unit: 'cu.m',
      quantity: 22,
      estimated_unit_centavos: 195_000,
      status: 'canvassing',
      awarded_supplier_id: null,
      awarded_unit_centavos: null,
    },
    {
      id: 'bom-plywood',
      project_id: DEMO_PROJECT_ID,
      milestone_id: 'ms-3',
      name: 'Phenolic Board 1/2" (4x8)',
      unit: 'pcs',
      quantity: 45,
      estimated_unit_centavos: 105_000,
      status: 'received',
      awarded_supplier_id: 'sup-baguio',
      awarded_unit_centavos: 98_500,
    },
  ];

  const quotes = [
    // Cement
    { id: 'q-1', bom_item_id: 'bom-cement', supplier_id: 'sup-baguio', unit_price_centavos: 24_500 },
    { id: 'q-2', bom_item_id: 'bom-cement', supplier_id: 'sup-cordillera', unit_price_centavos: 25_200 },
    { id: 'q-3', bom_item_id: 'bom-cement', supplier_id: 'sup-latrinidad', unit_price_centavos: 23_800 },
    // Rebar 16mm
    { id: 'q-4', bom_item_id: 'bom-rebar16', supplier_id: 'sup-baguio', unit_price_centavos: 39_000 },
    { id: 'q-5', bom_item_id: 'bom-rebar16', supplier_id: 'sup-cordillera', unit_price_centavos: 37_200 },
    { id: 'q-6', bom_item_id: 'bom-rebar16', supplier_id: 'sup-latrinidad', unit_price_centavos: 38_800 },
    // Rebar 10mm
    { id: 'q-7', bom_item_id: 'bom-rebar10', supplier_id: 'sup-baguio', unit_price_centavos: 16_200 },
    { id: 'q-8', bom_item_id: 'bom-rebar10', supplier_id: 'sup-cordillera', unit_price_centavos: 15_400 },
    { id: 'q-9', bom_item_id: 'bom-rebar10', supplier_id: 'sup-latrinidad', unit_price_centavos: 16_000 },
    // Sand
    { id: 'q-10', bom_item_id: 'bom-sand', supplier_id: 'sup-baguio', unit_price_centavos: 185_000 },
    { id: 'q-11', bom_item_id: 'bom-sand', supplier_id: 'sup-cordillera', unit_price_centavos: 192_000 },
    { id: 'q-12', bom_item_id: 'bom-sand', supplier_id: 'sup-latrinidad', unit_price_centavos: 175_000 },
    // Gravel
    { id: 'q-13', bom_item_id: 'bom-gravel', supplier_id: 'sup-baguio', unit_price_centavos: 192_000 },
    { id: 'q-14', bom_item_id: 'bom-gravel', supplier_id: 'sup-cordillera', unit_price_centavos: 198_000 },
    { id: 'q-15', bom_item_id: 'bom-gravel', supplier_id: 'sup-latrinidad', unit_price_centavos: 186_000 },
    // Phenolic Board
    { id: 'q-16', bom_item_id: 'bom-plywood', supplier_id: 'sup-baguio', unit_price_centavos: 98_500 },
    { id: 'q-17', bom_item_id: 'bom-plywood', supplier_id: 'sup-cordillera', unit_price_centavos: 104_000 },
    { id: 'q-18', bom_item_id: 'bom-plywood', supplier_id: 'sup-latrinidad', unit_price_centavos: 101_500 },
  ];

  const workers = [
    { id: 'wrk-1', project_id: DEMO_PROJECT_ID, name: 'Mang Jun', trade: 'Lead Mason', daily_rate_centavos: 85_000, active: 1 },
    { id: 'wrk-2', project_id: DEMO_PROJECT_ID, name: 'Kuya Rodel', trade: 'Karpintero', daily_rate_centavos: 80_000, active: 1 },
    { id: 'wrk-3', project_id: DEMO_PROJECT_ID, name: 'Bong', trade: 'Steelman', daily_rate_centavos: 78_000, active: 1 },
    { id: 'wrk-4', project_id: DEMO_PROJECT_ID, name: 'Arnel', trade: 'Electrician', daily_rate_centavos: 85_000, active: 1 },
    { id: 'wrk-5', project_id: DEMO_PROJECT_ID, name: 'Dante', trade: 'Mason', daily_rate_centavos: 72_000, active: 1 },
    { id: 'wrk-6', project_id: DEMO_PROJECT_ID, name: 'Jomar', trade: 'Helper', daily_rate_centavos: 60_000, active: 1 },
  ];

  const openAttendance: any[] = [];
  for (const worker of workers) {
    for (let dayIdx = 0; dayIdx < weekDates.length; dayIdx++) {
      const workDate = weekDates[dayIdx];
      let status: 'full' | 'half' | 'ot' | 'absent' = 'full';
      let otHours = 0;
      if (worker.id === 'wrk-1' && dayIdx === 4) {
        status = 'ot';
        otHours = 2;
      } else if (worker.id === 'wrk-3' && dayIdx === 5) {
        status = 'ot';
        otHours = 3;
      } else if (worker.id === 'wrk-5' && dayIdx === 2) {
        status = 'half';
      } else if (worker.id === 'wrk-6' && dayIdx === 3) {
        status = 'absent';
      }
      openAttendance.push({
        id: `att-${worker.id}-${workDate}`,
        project_id: DEMO_PROJECT_ID,
        worker_id: worker.id,
        milestone_id: 'ms-3',
        work_date: workDate,
        status,
        ot_hours: otHours,
        payroll_run_id: null,
      });
    }
  }

  const openVales = [
    {
      id: 'vale-1',
      project_id: DEMO_PROJECT_ID,
      worker_id: 'wrk-1',
      amount_centavos: 100_000,
      note: 'Mid-week grocery',
      vale_date: '2026-12-16',
      payroll_run_id: null,
    },
    {
      id: 'vale-2',
      project_id: DEMO_PROJECT_ID,
      worker_id: 'wrk-6',
      amount_centavos: 120_000,
      note: 'School allowance',
      vale_date: '2026-12-17',
      payroll_run_id: null,
    },
  ];

  const changeOrders = [
    {
      id: 'co-1',
      project_id: DEMO_PROJECT_ID,
      milestone_id: 'ms-2',
      co_number: 1,
      title: 'Rear Slope Retaining Wall Extension (+4.5m)',
      description: 'Additional reinforced concrete riprap and weep holes along west perimeter.',
      base_cost_centavos: 12_000_000,
      markup_bps: 1500,
      total_centavos: 13_800_000,
      status: 'approved',
      billed_in_progress_billing_id: null,
      approved_at: '2026-12-12T08:30:00.000Z',
    },
  ];

  const billings = [
    {
      id: 'bill-1',
      project_id: DEMO_PROJECT_ID,
      billing_number: 1,
      accomplished_bps_snapshot: 3000,
      gross_accomplished_centavos: 195_000_000,
      dp_recoupment_centavos: 39_000_000,
      retention_centavos: 19_500_000,
      previous_billings_centavos: 0,
      change_orders_centavos: 0,
      net_collectible_centavos: 136_500_000,
      status: 'paid',
      issued_at: '2026-11-28T06:00:00.000Z',
      approved_at: '2026-11-29T04:15:00.000Z',
    },
    {
      id: 'bill-2',
      project_id: DEMO_PROJECT_ID,
      billing_number: 2,
      accomplished_bps_snapshot: 4650,
      gross_accomplished_centavos: 302_250_000,
      dp_recoupment_centavos: 60_450_000,
      retention_centavos: 30_225_000,
      previous_billings_centavos: 136_500_000,
      change_orders_centavos: 13_800_000,
      net_collectible_centavos: 88_875_000,
      status: 'issued',
      issued_at: '2026-12-18T09:15:00.000Z',
      approved_at: null,
    },
  ];

  const paymentProofs = [
    {
      id: 'proof-1',
      progress_billing_id: 'bill-1',
      method: 'bank_transfer',
      reference_no: 'BPI-20261129-88421',
      amount_centavos: 136_500_000,
      photo_r2_key: null,
      uploaded_by_role: 'owner',
      verified_at: '2026-11-29T08:00:00.000Z',
    },
  ];

  const ledgerEntries = [
    { milestone_id: 'ms-1', entry_type: 'material_actual', amount_centavos: 17_250_000 },
    { milestone_id: 'ms-1', entry_type: 'labor_actual', amount_centavos: 13_400_000 },
    { milestone_id: 'ms-2', entry_type: 'material_actual', amount_centavos: 63_800_000 },
    { milestone_id: 'ms-2', entry_type: 'labor_actual', amount_centavos: 31_200_000 },
    { milestone_id: 'ms-3', entry_type: 'material_actual', amount_centavos: 41_850_000 },
    { milestone_id: 'ms-3', entry_type: 'labor_actual', amount_centavos: 22_900_000 },
    { milestone_id: null, entry_type: 'owner_payment', amount_centavos: 136_500_000 },
  ];

  return {
    project: {
      id: DEMO_PROJECT_ID,
      name: '3-Storey Residence — Irisan',
      location: 'Irisan, Baguio City',
      build_mode: 'turnkey',
      share_materials_with_owner: 0,
      share_payroll_with_owner: 0,
      contract_amount_centavos: 650_000_000,
      downpayment_pct_bps: 2000,
      downpayment_paid_centavos: 130_000_000,
      retention_pct_bps: 1000,
      default_cutoff_mode: 'mon_sat',
      sunday_multiplier_bps: 13000,
      status: 'active',
      created_at: `${todayIso}T00:00:00.000Z`,
      foreman_pin_hash: null,
      owner_pin_hash: null,
    },
    milestones,
    suppliers,
    bomItems,
    quotes,
    deliveryReceipts: [
      {
        id: 'dr-1',
        project_id: DEMO_PROJECT_ID,
        bom_item_id: 'bom-plywood',
        supplier_id: 'sup-baguio',
        dr_number: 'DR-4018',
        qty_received: 45,
        unit_price_centavos: 98_500,
        total_centavos: 4_432_500,
        received_at: '2026-12-15T05:40:00.000Z',
      },
    ],
    workers,
    openAttendance,
    openVales,
    finalizedRuns: [
      {
        id: 'run-prev-1',
        project_id: DEMO_PROJECT_ID,
        start_date: '2026-12-07',
        end_date: '2026-12-12',
        cutoff_mode: 'mon_sat',
        total_gross_centavos: 2_820_000,
        total_vale_centavos: 350_000,
        total_net_centavos: 2_470_000,
        finalized_at: '2026-12-12T09:00:00.000Z',
      },
    ],
    sitePhotos: [
      {
        id: 'photo-1',
        project_id: DEMO_PROJECT_ID,
        milestone_id: 'ms-3',
        caption: '2F Column rebar stirrups & 16mm main bars checked before buhos',
        r2_key: 'data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A//www.w3.org/2000/svg%22%20viewBox%3D%220%200%20400%20240%22%3E%3Cdefs%3E%3ClinearGradient%20id%3D%22sky%22%20x1%3D%220%22%20y1%3D%220%22%20x2%3D%220%22%20y2%3D%221%22%3E%3Cstop%20offset%3D%220%25%22%20stop-color%3D%22%231e293b%22/%3E%3Cstop%20offset%3D%22100%25%22%20stop-color%3D%22%23334155%22/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect%20width%3D%22400%22%20height%3D%22240%22%20fill%3D%22url%28%23sky%29%22/%3E%3Crect%20y%3D%22168%22%20width%3D%22400%22%20height%3D%2272%22%20fill%3D%22%23475569%22/%3E%3Cg%20stroke%3D%22%23f59e0b%22%20stroke-width%3D%224%22%3E%3Cline%20x1%3D%2290%22%20y1%3D%2236%22%20x2%3D%2290%22%20y2%3D%22190%22/%3E%3Cline%20x1%3D%22114%22%20y1%3D%2236%22%20x2%3D%22114%22%20y2%3D%22190%22/%3E%3Cline%20x1%3D%22286%22%20y1%3D%2236%22%20x2%3D%22286%22%20y2%3D%22190%22/%3E%3Cline%20x1%3D%22310%22%20y1%3D%2236%22%20x2%3D%22310%22%20y2%3D%22190%22/%3E%3C/g%3E%3Cg%20stroke%3D%22%23fbbf24%22%20stroke-width%3D%222%22%3E%3Cline%20x1%3D%2284%22%20y1%3D%2260%22%20x2%3D%22120%22%20y2%3D%2260%22/%3E%3Cline%20x1%3D%2284%22%20y1%3D%2290%22%20x2%3D%22120%22%20y2%3D%2290%22/%3E%3Cline%20x1%3D%2284%22%20y1%3D%22120%22%20x2%3D%22120%22%20y2%3D%22120%22/%3E%3Cline%20x1%3D%2284%22%20y1%3D%22150%22%20x2%3D%22120%22%20y2%3D%22150%22/%3E%3Cline%20x1%3D%22280%22%20y1%3D%2260%22%20x2%3D%22316%22%20y2%3D%2260%22/%3E%3Cline%20x1%3D%22280%22%20y1%3D%2290%22%20x2%3D%22316%22%20y2%3D%2290%22/%3E%3Cline%20x1%3D%22280%22%20y1%3D%22120%22%20x2%3D%22316%22%20y2%3D%22120%22/%3E%3Cline%20x1%3D%22280%22%20y1%3D%22150%22%20x2%3D%22316%22%20y2%3D%22150%22/%3E%3C/g%3E%3Crect%20x%3D%2275%22%20y%3D%22156%22%20width%3D%22250%22%20height%3D%2218%22%20rx%3D%222%22%20fill%3D%22%2394a3b8%22/%3E%3Ctext%20x%3D%2220%22%20y%3D%22218%22%20fill%3D%22%23f8fafc%22%20font-family%3D%22sans-serif%22%20font-size%3D%2213%22%20font-weight%3D%22700%22%3ESTAGE%203%20%C2%B7%202F%20COLUMNS%20%26amp%3B%20SLAB%20REBAR%3C/text%3E%3C/svg%3E',
        uploaded_by_role: 'foreman',
        taken_at: '2026-12-18T02:15:00.000Z',
      },
      {
        id: 'photo-2',
        project_id: DEMO_PROJECT_ID,
        milestone_id: 'ms-2',
        caption: 'Tie beam curing complete — ready for column formwork',
        r2_key: 'data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A//www.w3.org/2000/svg%22%20viewBox%3D%220%200%20400%20240%22%3E%3Cdefs%3E%3ClinearGradient%20id%3D%22bg%22%20x1%3D%220%22%20y1%3D%220%22%20x2%3D%221%22%20y2%3D%221%22%3E%3Cstop%20offset%3D%220%25%22%20stop-color%3D%22%230f172a%22/%3E%3Cstop%20offset%3D%22100%25%22%20stop-color%3D%22%231e3a5f%22/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect%20width%3D%22400%22%20height%3D%22240%22%20fill%3D%22url%28%23bg%29%22/%3E%3Crect%20x%3D%2230%22%20y%3D%22130%22%20width%3D%22340%22%20height%3D%2228%22%20rx%3D%224%22%20fill%3D%22%23cbd5e1%22/%3E%3Crect%20x%3D%2270%22%20y%3D%2295%22%20width%3D%2244%22%20height%3D%2263%22%20rx%3D%222%22%20fill%3D%22%2394a3b8%22/%3E%3Crect%20x%3D%22178%22%20y%3D%2295%22%20width%3D%2244%22%20height%3D%2263%22%20rx%3D%222%22%20fill%3D%22%2394a3b8%22/%3E%3Crect%20x%3D%22286%22%20y%3D%2295%22%20width%3D%2244%22%20height%3D%2263%22%20rx%3D%222%22%20fill%3D%22%2394a3b8%22/%3E%3Crect%20y%3D%22158%22%20width%3D%22400%22%20height%3D%2282%22%20fill%3D%22%23334155%22/%3E%3Ctext%20x%3D%2220%22%20y%3D%22218%22%20fill%3D%22%23f8fafc%22%20font-family%3D%22sans-serif%22%20font-size%3D%2213%22%20font-weight%3D%22700%22%3ESTAGE%202%20%C2%B7%20FOOTINGS%20%26amp%3B%20TIE%20BEAMS%20%28100%25%29%3C/text%3E%3C/svg%3E',
        uploaded_by_role: 'foreman',
        taken_at: '2026-12-10T07:45:00.000Z',
      },
    ],
    changeOrders,
    billings,
    paymentProofs,
    ledgerEntries,
  };
}
