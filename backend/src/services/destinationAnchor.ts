const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
export const normalizePlaceName = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/đ/g,'d').trim();
// A landmark query must not silently resolve to its province/city centre.
export function destinationCandidates(query: string, results: unknown[]) {
  const name = normalizePlaceName(query.split(',')[0]!);
  const matches = results.filter(record).filter(p=>{
    const candidate = normalizePlaceName(typeof p.name==='string' ? p.name : typeof p.display_name==='string' ? p.display_name.split(',')[0]! : '');

return (
  candidate === name ||
  (name.length >= 6 && candidate.includes(name))
) &&
['node', 'way', 'relation'].includes(String(p.osm_type)) &&
/^\d+$/.test(String(p.osm_id)) &&
p.lat != null && p.lon != null &&
p.lat !== '' && p.lon !== '' &&
Number.isFinite(Number(p.lat)) &&
Number.isFinite(Number(p.lon)) &&
Math.abs(Number(p.lat)) <= 90 &&
Math.abs(Number(p.lon)) <= 180 &&
record(p.address) &&
p.address.country_code === 'vn';
  });

  // Xác định tỉnh/thành người dùng nhập
  const province = normalizePlaceName(query.split(',')[1] ?? '');



  // Chỉ giữ địa điểm thuộc đúng tỉnh/thành
  const valid = matches.filter(p => {
    const address = p.address;
    if (!record(address)) return false;

    const correctProvince = !province || [
      'state', 'province', 'city',
      'town', 'county', 'state_district'
    ].some(key =>
      typeof address[key] === 'string' &&
      normalizePlaceName(address[key]).replace(/^(tinh|thanh pho|tp)\s+/, '') === province.replace(/^(tinh|thanh pho|tp)\s+/, '')
    );

    const isAdministrativeArea =
      ['city', 'town', 'state', 'county', 'administrative']
        .includes(String(p.type)) ||
      ['city', 'town', 'state', 'county']
        .includes(String(p.addresstype));

    return correctProvince && !isAdministrativeArea;
  });

  return [...new Map(valid.map(p=>[`${p.osm_type}-${p.osm_id}`,p])).values()];
}
export function selectDestinationAnchor(query: string, results: unknown[]) {
  const matches = destinationCandidates(query, results);
  return matches.length === 1 ? matches[0] : undefined;
}
