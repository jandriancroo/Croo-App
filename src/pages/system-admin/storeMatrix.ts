// Store matrix: group stores by brand → org and work out each integration cell and flag.
export type MatrixStore = {
  location_id: string;
  location_name: string;
  brand_name: string;
  org_name: string;
  is_active: boolean;
  is_test: boolean;
  fresh_kds_active: boolean;
  integrations: Record<string, boolean>;
};

export const POS_KEYS = ['qubeyond', 'clover', 'toast', 'aloha'];
export const MATRIX_COLUMNS = [
  { key: 'qubeyond', label: 'QU POS' },
  { key: 'clover', label: 'Clover' },
  { key: 'toast', label: 'Toast' },
  { key: 'aloha', label: 'Aloha' },
  { key: 'pfg', label: 'PFG' },
  { key: 'produce_alliance', label: 'Produce Alliance' },
  { key: 'kds', label: 'Fresh KDS' },
] as const;

export type Cell = 'on' | 'off' | 'none';
export type MatrixRow =
  | { kind: 'brand'; label: string; sub: string }
  | { kind: 'org'; label: string; sub: string }
  | { kind: 'store'; label: string; active: boolean; test: boolean; cells: Cell[]; flag: string };

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function storeFlag(s: MatrixStore): string {
  const wired = Object.keys(s.integrations);
  const anyOn = Object.values(s.integrations).some(Boolean);
  if (!s.is_active && anyOn) return 'Store off, integration still on';
  if (s.is_active && !s.is_test && !wired.some((k) => POS_KEYS.includes(k))) return 'No POS wired';
  if (s.is_active && wired.some((k) => POS_KEYS.includes(k) && s.integrations[k] === false)) return 'POS wired but off';
  return '';
}

export function buildMatrix(stores: MatrixStore[], showTest: boolean) {
  const list = stores.filter((s) => showTest || !s.is_test);
  const rows: MatrixRow[] = [];
  let lastBrand: string | null = null;
  let lastOrg: string | null = null;
  let flags = 0;
  for (const s of list) {
    if (s.brand_name !== lastBrand) {
      const inBrand = list.filter((x) => x.brand_name === s.brand_name);
      rows.push({ kind: 'brand', label: s.brand_name, sub: `${plural(new Set(inBrand.map((x) => x.org_name)).size, 'org')} · ${plural(inBrand.length, 'store')}` });
      lastBrand = s.brand_name;
      lastOrg = null;
    }
    if (s.org_name !== lastOrg) {
      rows.push({ kind: 'org', label: s.org_name, sub: plural(list.filter((x) => x.brand_name === s.brand_name && x.org_name === s.org_name).length, 'store') });
      lastOrg = s.org_name;
    }
    const cells = MATRIX_COLUMNS.map(({ key }): Cell => {
      if (key === 'kds') return s.fresh_kds_active ? (s.is_active ? 'on' : 'off') : 'none';
      if (!(key in s.integrations)) return 'none';
      return s.integrations[key] ? 'on' : 'off';
    });
    const flag = storeFlag(s);
    if (flag) flags++;
    rows.push({ kind: 'store', label: s.location_name, active: s.is_active, test: s.is_test, cells, flag });
  }
  return {
    rows,
    totals: {
      brands: new Set(list.map((s) => s.brand_name)).size,
      orgs: new Set(list.map((s) => `${s.brand_name}|${s.org_name}`)).size,
      active: list.filter((s) => s.is_active).length,
      inactive: list.filter((s) => !s.is_active).length,
      flags,
    },
  };
}
