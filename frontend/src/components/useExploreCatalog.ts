import { useEffect, useState } from 'react';
import { featuredDestinations, loadFeatured, type FeaturedEntry, type FeaturedPlace } from './featuredDestinations';

// Candidates only: an entry is displayed after entity, coordinates and licensed photo verification.
const additional = [
  'Sa Pa','Tam Đảo','Mộc Châu','Đà Lạt','Phú Quốc','Côn Đảo','Lý Sơn','Cù lao Chàm',
  'Bãi biển Mỹ Khê','Bãi biển Non Nước','Bãi biển Cửa Lò','Bãi biển Sầm Sơn','Bãi biển Thiên Cầm',
  'Mũi Né','Mũi Kê Gà','Mũi Điện','Mũi Cà Mau','Vịnh Vĩnh Hy','Vịnh Cam Ranh','Vịnh Xuân Đài',
  'Đầm Ô Loan','Đầm Lập An','Hồ Tuyền Lâm','Hồ Thác Bà','Hồ Tà Đùng','Hồ Dầu Tiếng','Hồ Tây',
  'Thác Datanla','Thác Pongour','Thác Prenn','Thác Dambri','Thác Dray Nur','Thác Dray Sáp',
  'Núi Yên Tử','Núi Bà Rá','Núi Cấm','Núi Sam','Núi Hàm Rồng','Núi Chứa Chan',
  'Chùa Hương','Chùa Thiên Mụ','Chùa Keo','Chùa Bút Tháp','Chùa Dâu','Chùa Vĩnh Nghiêm (Bắc Giang)',
  'Chùa Trấn Quốc','Chùa Tây Phương','Chùa Thầy','Chùa Tam Chúc','Chùa Thiên Trù','Chùa Linh Phước',
  'Đền Hùng','Đền Ngọc Sơn','Đền Quán Thánh','Tháp Rùa','Hoàng thành Thăng Long','Thành nhà Hồ',
  'Thành cổ Quảng Trị','Tháp Chàm Po Klong Garai','Tháp Đôi (Quy Nhơn)','Tháp Bánh Ít',
  'Lăng Tự Đức','Lăng Khải Định','Lăng Minh Mạng','Lăng Gia Long','Lăng Chủ tịch Hồ Chí Minh',
  'Nhà thờ Đức Bà Sài Gòn','Nhà thờ Lớn Hà Nội','Nhà thờ Phát Diệm','Nhà thờ gỗ Kon Tum',
  'Bảo tàng Dân tộc học Việt Nam','Bảo tàng Chứng tích chiến tranh','Bảo tàng Điêu khắc Chăm Đà Nẵng',
  'Vườn quốc gia Bạch Mã','Vườn quốc gia Cát Tiên','Vườn quốc gia Ba Vì','Vườn quốc gia Bến En',
  'Vườn quốc gia Yok Đôn','Vườn quốc gia U Minh Thượng','Vườn quốc gia U Minh Hạ','Vườn quốc gia Pù Mát',
  'Khu bảo tồn thiên nhiên Pù Luông','Khu bảo tồn thiên nhiên Vân Long','Rừng tràm Trà Sư',
  'Làng cổ Đường Lâm','Làng gốm Bát Tràng','Làng hoa Sa Đéc','Chợ nổi Cái Răng','Chợ Bến Thành',
  'Cầu Rồng','Cầu Trường Tiền','Cầu Long Biên','Cầu Nhật Bản (Hội An)','Nhà tù Hỏa Lò',
  'Di tích Pác Bó','Ải Chi Lăng','Đèo Ô Quy Hồ','Đèo Khau Phạ','Ruộng bậc thang Mù Cang Chải',
  'Cao nguyên đá Đồng Văn','Cột cờ Lũng Cú','Dinh thự họ Vương','Đảo Cô Tô','Đảo Quan Lạn',
  'Đảo Bạch Long Vĩ','Đảo Phú Quý','Quần đảo Nam Du','Hòn Sơn','Bãi Sao','Bãi Dài (Phú Quốc)',
] as const;
const entries: readonly FeaturedEntry[] = [...featuredDestinations, ...additional.map(name => [name, name, name] as const)];
const ready = new Map<string, FeaturedPlace>();
const checked = new Set<string>();

export function useExploreCatalog(enabled: boolean, target: number) {
  const [places, setPlaces] = useState(() => [...ready.values()]);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setLoading(true);
    void (async () => {
      let providerFailed = false;
      for (const entry of entries) {
        if (cancelled || ready.size >= target) break;
        if (checked.has(entry[1])) continue;
        try {
          const place = await loadFeatured(entry);
          if (cancelled) break;
          checked.add(entry[1]);
          if (place?.photo) {
            ready.set(place.qid, place);
            setPlaces([...ready.values()]);
          }
        } catch { providerFailed = true; break; }
      }
      if (!cancelled) {
        setHasMore(!providerFailed && entries.some(entry => !checked.has(entry[1])));
        setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [enabled, target]);
  return { places, loading, hasMore };
}
