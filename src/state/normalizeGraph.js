/*
 * graph.json 正規化轉接層（直接使用 Excel 原始分類與顏色）
 */

// 節點色彩：對齊「南澳虛擬博物館」知識圖譜的低彩度色系
// （木材綠 #5f9a4c、聚落藍 #3f82a6、菇農紅 #b85a48、政策墨綠 #2d5a3d、組織深藍 #26457a、琥珀 #b27745）
// 資料表（Apps Script 推送）裡附帶的亮色會被這裡覆蓋，讓展品與博物館風格一致。
const DEFAULT_NODE_COLORS = {
  人物: '#b85a48',
  族群: '#c98a76',
  群體: '#a5776a',
  空間: '#3f82a6',
  地點: '#6a9fbd',
  物件: '#5f9a4c',
  產業: '#8aa35a',
  事件: '#2d5a3d',
  '行動/活動': '#b27745',
  健康議題: '#5f8f88',
  政府機關: '#26457a',
  政府機構: '#26457a',
  組織: '#26457a',
  非營利組織: '#4f6fa0',
  私人企業: '#a48358',
  大學: '#7c8ab0',
  在地學校: '#6d93a8',
  其他: '#9aa096',
};

// 關係色彩：沿用節點色系，連線一律偏淡
const DEFAULT_LINK_COLORS = {
  空間關係: '#3f82a6',
  人地關係: '#6a9fbd',
  事地關係: '#2d5a3d',
  人際關係: '#b85a48',
  政策推動: '#2d5a3d',
  產業關聯: '#8aa35a',
  '活動/行動 參與': '#b27745',
  '活動/行動參與': '#b27745',
  組織關聯: '#26457a',
  物件關聯: '#5f9a4c',
  社會關聯: '#a5776a',
  健康議題關係: '#5f8f88',
  其他: '#b9bdb0',
};

// 容錯解析年份函式（支援 number, string 以及多種欄位命名）
function parseYear(val) {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = parseInt(val.trim(), 10);
    return isNaN(parsed) ? null : parsed;
  }
  return null;
}

function computeYearRange(nodes) {
  let min = Infinity, max = -Infinity;
  for (const n of nodes) {
    for (const y of [n.year, n.start_year, n.end_year]) {
      if (typeof y === 'number' && Number.isFinite(y)) {
        if (y < min) min = y;
        if (y > max) max = y;
      }
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [1868, 2026];
  return [min, max];
}

export function normalizeGraph(raw) {
  if (!raw) return { nodes: [], links: [], meta_groups: [], meta_relations: [], stats: {} };

  const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : [];
  const rawLinks = Array.isArray(raw.links) ? raw.links : [];

  const nodeColors = { ...(raw.node_colors || {}), ...DEFAULT_NODE_COLORS };
  const linkColors = { ...(raw.link_colors || {}), ...DEFAULT_LINK_COLORS };

  // 1) 處理節點（加上年份多屬性解析與數值轉換）
  const nodes = rawNodes
    .filter((n) => n.group !== '自動增加')
    .map((n) => {
      const groupName = (n.group || '其他').trim();
      
      // 解析年份（同時支援 start_year, year, date, time）
      const parsedStartYear = parseYear(n.start_year ?? n.year ?? n.date ?? n.time);
      const parsedEndYear = parseYear(n.end_year);

      return {
        ...n,
        node_Group: groupName,
        meta_group: groupName,
        color: nodeColors[groupName] || n.color || '#9aa096',
        breakthrough_note: n.breakthrough_note || '',
        sources: n.sources || [],
        year: parsedStartYear,               // 💡 補上時間軸最常讀取的 year
        start_year: parsedStartYear,         // 💡 轉為安全的數字或 null
        end_year: parsedEndYear,
      };
    });

  const idSet = new Set(nodes.map((n) => n.id));

  // 2) 處理關係
  const links = rawLinks
    .filter((l) => {
      const s = typeof l.source === 'object' ? l.source.id : l.source;
      const t = typeof l.target === 'object' ? l.target.id : l.target;
      return idSet.has(s) && idSet.has(t);
    })
    .map((l) => {
      const relationName = (l.relation || l.group || l.label || '其他').trim();
      return {
        ...l,
        label: relationName,
        meta_relation: relationName,
        color: linkColors[relationName] || '#b9bdb0',
        info: l.info || '',
        year: parseYear(l.year),             // 💡 關係年份同樣進行容錯解析
      };
    });

  // 3) 動態產生前端圖例（Legend）
  const groupCount = {};
  for (const n of nodes) groupCount[n.meta_group] = (groupCount[n.meta_group] || 0) + 1;
  const relCount = {};
  for (const l of links) relCount[l.meta_relation] = (relCount[l.meta_relation] || 0) + 1;

  const meta_groups = Object.keys(groupCount).map((grp) => ({
    id: grp,
    color: nodeColors[grp] || '#9aa096',
    count: groupCount[grp],
  }));

  const meta_relations = Object.keys(relCount).map((rel) => ({
    id: rel,
    color: linkColors[rel] || '#b9bdb0',
    count: relCount[rel],
  }));

  const stats = {
    nodes: nodes.length,
    links: links.length,
    breakthroughs: nodes.filter((n) => n.breakthrough_note).length,
    by_meta_group: groupCount,
    by_meta_relation: relCount,
    year_range: computeYearRange(nodes),
  };

  return {
    ...raw,
    nodes,
    links,
    meta_groups,
    meta_relations,
    node_groups: Object.keys(groupCount).sort(),
    stats,
  };
}
