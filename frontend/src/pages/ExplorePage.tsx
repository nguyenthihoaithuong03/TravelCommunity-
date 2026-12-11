import { useExploreCatalog } from "../components/useExploreCatalog";
import type { FeaturedPlace } from "../components/featuredDestinations";
import VerifiedPlacePhoto from "../components/VerifiedPlacePhoto";
import DestinationNearby from "../components/DestinationNearby";
import HomeWeather from "../components/HomeWeather";
import PerPerson from "../components/PerPerson";
import { subscribeRealtimeRefresh } from "../hooks/subscribeRealtimeRefresh";
import { suggestedDestinations } from "../api/suggestedDestinations";
import CreatePostModal from "../components/CreatePostModal";
import { fetchPlaceResource as fetch } from "../api/placeSearch";
import TranslatedText from "../components/TranslatedText";
import { useLanguage as useSiteLanguage } from "../contexts/LanguageContext";
import type { ReactNode } from "react";
import CommunityLayout from "../components/layout/CommunityLayout";
import CommunitySidebar from "../components/layout/CommunitySidebar";
import CommunityIcon from "../components/layout/CommunityIcon";
import {
  useCallback,
  useRef,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  Link,
  useNavigate,
  useLocation,
} from "react-router-dom";

import axiosClient from "../api/axiosClient";

import DestinationMap from "../components/DestinationMap";

import "../styles/explore.css";

interface ExploreAuthor {
  _id: string;
  fullName: string;
  avatarUrl?: string;
}

interface ExplorePost {
  _id: string;
  author: ExploreAuthor;
  content: string;
  location: string;
  imageUrls: string[];
  likes: string[];
  commentsCount?: number;
  createdAt: string;
}

interface ExploreTripMember {
  _id: string;
  fullName: string;
}

interface ExploreTrip {
  visibility?: string;
  status?: string;
  _id: string;

  owner: {
    _id: string;
    fullName: string;
    avatarUrl?: string;
  };

  title: string;
  destination: string;
  description: string;
  startDate: string;
  endDate: string;
  budget: number;
  coverImageUrl: string;
  members: ExploreTripMember[];
  maxMembers: number;
  createdAt: string;
}

interface PostsResponse {
  success: boolean;
  posts: ExplorePost[];
  nextCursor?: string | null;
  hasMore?: boolean;
}

interface TripsResponse {
  success: boolean;
  trips: ExploreTrip[];
  hasMore?: boolean;
}

interface FavoriteDestination {
  placeId?: string;
  name: string;
  address: string;
  imageUrl: string;
  latitude: number | null;
  longitude: number | null;
  savedAt: string;
}

interface FavoriteDestinationsResponse {
  success: boolean;
  favoriteDestinations: FavoriteDestination[];
  total: number;
}

interface ToggleFavoriteDestinationResponse {
  success: boolean;
  message: string;
  isSaved: boolean;
  favoriteDestinations: FavoriteDestination[];
}

interface OpenStreetMapResult {
  place_id: number | string;
  name?: string;
  display_name: string;
  lat: string;
  lon: string;
  class?: string;
  type?: string;
  addresstype?: string;
  imageUrl?: string;
  wikipedia?: string;
  wikidata?: string;
  extratags?: {
    image?: string;
    wikimedia_commons?: string;
    wikipedia?: string;
    wikidata?: string;
  };
  osm_id?: number;
  osm_type?: "node" | "way" | "relation";
  boundingbox?: [string, string, string, string];
}

interface OverpassElement {
  id: number;
  type: "node" | "way" | "relation";
  lat?: number;
  lon?: number;
  center?: {
    lat: number;
    lon: number;
  };
  tags?: Record<string, string>;
}

interface OverpassResponse {
  elements?: OverpassElement[];
}

interface DestinationSearchCategory {
  keywords: string[];
  filters: string[];
}

interface ParsedDestinationSearch {
  category: DestinationSearchCategory | null;
  location: string;
  keyword: string;
}

const DESTINATION_SEARCH_CATEGORIES: DestinationSearchCategory[] = [
  {
    keywords: [
      "chua",
      "den",
      "dinh",
      "mieu",
      "tu vien",
      "thien vien",
    ],
    filters: [
      '["amenity"="place_of_worship"]["religion"="buddhist"]',
      '["building"="temple"]',
      '["historic"="temple"]',
    ],
  },
  {
    keywords: ["bai bien", "bai tam", "bien"],
    filters: [
      '["natural"="beach"]',
      '["leisure"="beach_resort"]',
    ],
  },
  {
    keywords: [
      "quan ca phe",
      "quan cafe",
      "ca phe",
      "cafe",
    ],
    filters: ['["amenity"="cafe"]'],
  },
  {
    keywords: [
      "khu vui choi",
      "cong vien giai tri",
      "cong vien nuoc",
    ],
    filters: [
      '["tourism"="theme_park"]',
      '["leisure"="amusement_arcade"]',
      '["leisure"="water_park"]',
      '["leisure"="playground"]',
    ],
  },
  {
    keywords: ["bao tang"],
    filters: ['["tourism"="museum"]'],
  },
  {
    keywords: ["nui", "dinh nui"],
    filters: ['["natural"="peak"]'],
  },
  {
    keywords: ["thac", "thac nuoc"],
    filters: [
      '["natural"="waterfall"]',
      '["waterway"="waterfall"]',
    ],
  },
  {
    keywords: [
      "khach san",
      "resort",
      "homestay",
      "nha nghi",
    ],
    filters: [
      '["tourism"="hotel"]',
      '["tourism"="guest_house"]',
      '["tourism"="hostel"]',
      '["tourism"="resort"]',
    ],
  },
  {
    keywords: ["nha hang", "quan an", "an uong"],
    filters: [
      '["amenity"="restaurant"]',
      '["amenity"="food_court"]',
      '["amenity"="fast_food"]',
    ],
  },
];

const destinationSearchCache = new Map<
  string,
  OpenStreetMapResult[]
>();

const CATEGORY_SEARCH_LABELS: Record<string, string> = {
  chua: "chùa",
  den: "đền",
  dinh: "đình",
  mieu: "miếu",
  "tu vien": "tu viện",
  "thien vien": "thiền viện",
  bien: "bãi biển",
  "bai bien": "bãi biển",
  "bai tam": "bãi tắm",
  "quan ca phe": "quán cà phê",
  "quan cafe": "quán cà phê",
  "ca phe": "quán cà phê",
  cafe: "quán cà phê",
  "khu vui choi": "khu vui chơi",
  "cong vien giai tri": "công viên giải trí",
  "cong vien nuoc": "công viên nước",
  "bao tang": "bảo tàng",
  nui: "núi",
  "dinh nui": "đỉnh núi",
  thac: "thác nước",
  "thac nuoc": "thác nước",
  "khach san": "khách sạn",
  resort: "resort",
  homestay: "homestay",
  "nha nghi": "nhà nghỉ",
  "nha hang": "nhà hàng",
  "quan an": "quán ăn",
  "an uong": "nhà hàng",
};

async function fetchJsonWithTimeout<T>(
  url: string,
  options: RequestInit,
  parentSignal: AbortSignal,
  timeoutMilliseconds = 12000
): Promise<T> {
  const controller = new AbortController();

  const abortRequest = () => controller.abort();
  parentSignal.addEventListener("abort", abortRequest);

  const timeoutId = window.setTimeout(
    abortRequest,
    timeoutMilliseconds
  );

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Yêu cầu thất bại: ${response.status}`);
    }

    return (await response.json()) as T;
  } finally {
    window.clearTimeout(timeoutId);
    parentSignal.removeEventListener("abort", abortRequest);
  }
}

interface ExploreDestination {
  photoCredit?: FeaturedPlace["photo"];
  osmPhotoId?: string;
  key: string;

  name: string;

  address: string;

  imageUrl: string;

  posts: ExplorePost[];

  trips: ExploreTrip[];

  totalLikes: number;

  latestDate: string;

  isMapResult: boolean;

  latitude?: number;

  longitude?: number;
}

type ExploreFilter =
  | "all"
  | "with_posts"
  | "with_trips";

function normalizeText(value: string) {
  return value
    .trim()
    .toLocaleLowerCase("vi")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString(
    "vi-VN"
  );
}

function formatMoney(value: number) {
  return new Intl.NumberFormat(
    "vi-VN"
  ).format(value);
}

function getFirstLetter(fullName: string) {
  return (
    fullName
      .trim()
      .charAt(0)
      .toUpperCase() || "U"
  );
}

function getMapResultName(
  result: OpenStreetMapResult
) {
  const resultName = result.name?.trim();

  if (resultName) {
    return resultName;
  }

  return (
    result.display_name
      .split(",")[0]
      ?.trim() || result.display_name
  );
}

function isValidSearchKeyword(
  value: string
) {
  const keyword = normalizeText(value);

  // Một ký tự chỉ dùng để lọc danh sách gợi ý có sẵn.
  // Từ hai ký tự trở lên mới gửi yêu cầu lên bản đồ.
  if (keyword.length < 2) {
    return false;
  }

  // Phải có chữ cái, không tìm chuỗi chỉ gồm số/ký hiệu.
  if (!/[a-z]/.test(keyword)) {
    return false;
  }

  // Không tìm các chuỗi lặp vô nghĩa: aa, hhh, 111...
  if (
    /^([a-z0-9])\1+$/.test(keyword)
  ) {
    return false;
  }

  return true;
}

function isTravelDestination(
  result: OpenStreetMapResult,
  searchKeyword: string
) {
  const name = getMapResultName(result);

  const normalizedName = normalizeText(name);

  const normalizedAddress = normalizeText(
    result.display_name
  );

  const normalizedKeyword = normalizeText(
    searchKeyword
  );

  if (
    normalizedName.length < 2 ||
    !Number.isFinite(Number(result.lat)) ||
    !Number.isFinite(Number(result.lon))
  ) {
    return false;
  }

  // Tên hoặc địa chỉ phải liên quan trực tiếp từ khóa để
  // tránh trả về địa điểm ngẫu nhiên khi người dùng gõ linh tinh.
  const keywordParts = normalizedKeyword
    .split(/\s+/)
    .filter(Boolean);

  const matchesEveryWord = keywordParts.every(
    (part) =>
      normalizedName.includes(part) ||
      normalizedAddress.includes(part)
  );

  if (
    !normalizedName.includes(normalizedKeyword) &&
    !normalizedKeyword.includes(normalizedName) &&
    !normalizedAddress.includes(normalizedKeyword) &&
    !matchesEveryWord
  ) {
    return false;
  }

  // Chỉ loại các kết quả quá chi tiết, không hữu ích cho khám phá
  // du lịch. Các tỉnh/thành, đảo, biển, núi, thác, bảo tàng,
  // di tích, công viên, khu nghỉ dưỡng... đều được giữ lại.
  const blockedTypes = new Set([
    "house",
    "house_number",
    "postcode",
    "road",
    "residential",
    "service",
    "path",
    "footway",
  ]);

  return !blockedTypes.has(
    result.type || result.addresstype || ""
  );
}

function buildDestinationSearchQueries(
  keyword: string
) {
  const trimmedKeyword = keyword.trim();
  const normalizedKeyword = normalizeText(
    trimmedKeyword
  );

  return Array.from(
    new Set([
      trimmedKeyword,
      `${trimmedKeyword}, Việt Nam`,
      normalizedKeyword,
    ])
  );
}

function parseDestinationSearch(
  searchText: string
): ParsedDestinationSearch {
  const originalText = searchText
    .trim()
    .replace(/\s+/g, " ");

  const normalizedText = normalizeText(
    originalText
  );

  let selectedCategory:
    | DestinationSearchCategory
    | null = null;

  let selectedKeyword = "";

  DESTINATION_SEARCH_CATEGORIES.forEach(
    (category) => {
      category.keywords.forEach(
        (categoryKeyword) => {
          const normalizedCategoryKeyword =
            normalizeText(categoryKeyword);

          if (
            (normalizedText ===
              normalizedCategoryKeyword ||
              normalizedText.startsWith(
                `${normalizedCategoryKeyword} `
              )) &&
            normalizedCategoryKeyword.length >
              selectedKeyword.length
          ) {
            selectedCategory = category;
            selectedKeyword =
              normalizedCategoryKeyword;
          }
        }
      );
    }
  );

  if (!selectedCategory) {
    return {
      category: null,
      location: "",
      keyword: "",
    };
  }

  const categoryWordCount = selectedKeyword
    .split(" ")
    .filter(Boolean).length;

  const location = originalText
    .split(" ")
    .slice(categoryWordCount)
    .join(" ")
    .replace(
      /^(ở|tại|thuộc|gần|khu vực|o|tai|thuoc|gan|khu vuc)\s+/i,
      ""
    )
    .trim();

  return {
    category: selectedCategory,
    location,
    keyword: selectedKeyword,
  };
}

function matchesDestinationCategoryName(
  normalizedName: string,
  keyword: string
) {
  if (
    ["chua", "den", "dinh", "mieu", "tu vien", "thien vien"].includes(
      keyword
    )
  ) {
    return new RegExp(`(^|\\s)${keyword}(\\s|$)`).test(
      normalizedName
    );
  }

  if (["bien", "bai bien", "bai tam"].includes(keyword)) {
    return (
      /^bien(\s|$)/.test(normalizedName) ||
      /(^|\s)bai bien(\s|$)/.test(normalizedName) ||
      /(^|\s)bai tam(\s|$)/.test(normalizedName)
    );
  }

  return normalizedName.includes(keyword);
}

async function searchDestinationsByCategory(
  parsedSearch: ParsedDestinationSearch,
  signal: AbortSignal
): Promise<OpenStreetMapResult[]> {
  const category = parsedSearch.category;

  if (!category) {
    return [];
  }

  const normalizedLocation = normalizeText(
    parsedSearch.location
  );
  const searchLabel =
    CATEGORY_SEARCH_LABELS[parsedSearch.keyword] ||
    parsedSearch.keyword;

  const matchesRequestedCategory = (
    result: OpenStreetMapResult
  ) => {
    const name = normalizeText(getMapResultName(result));
    const kind = normalizeText(
      `${result.class || ""} ${result.type || ""}`
    );
    const keyword = parsedSearch.keyword;

    if (keyword === "chua") {
      return matchesDestinationCategoryName(name, keyword);
    }

    if (["bien", "bai bien", "bai tam"].includes(keyword)) {
      return (
        matchesDestinationCategoryName(name, keyword) ||
        kind.includes("beach")
      );
    }

    if (["quan ca phe", "quan cafe", "ca phe", "cafe"].includes(keyword)) {
      return (
        name.includes("ca phe") ||
        name.includes("cafe") ||
        kind.includes("cafe")
      );
    }

    if (["bao tang"].includes(keyword)) {
      return name.includes("bao tang") || kind.includes("museum");
    }

    if (["thac", "thac nuoc"].includes(keyword)) {
      return name.includes("thac") || kind.includes("waterfall");
    }

    if (["nui", "dinh nui"].includes(keyword)) {
      return (
        name.includes("nui") ||
        name.includes("dinh") ||
        kind.includes("peak")
      );
    }

    if (
      [
        "khu vui choi",
        "cong vien giai tri",
        "cong vien nuoc",
      ].includes(keyword)
    ) {
      return (
        name.includes("khu vui choi") ||
        name.includes("cong vien") ||
        kind.includes("theme_park") ||
        kind.includes("amusement") ||
        kind.includes("water_park") ||
        kind.includes("playground")
      );
    }

    if (
      [
        "khach san",
        "resort",
        "homestay",
        "nha nghi",
      ].includes(keyword)
    ) {
      return (
        name.includes("khach san") ||
        name.includes("resort") ||
        name.includes("homestay") ||
        name.includes("nha nghi") ||
        kind.includes("hotel") ||
        kind.includes("guest_house") ||
        kind.includes("hostel") ||
        kind.includes("resort")
      );
    }

    if (
      ["nha hang", "quan an", "an uong"].includes(keyword)
    ) {
      return (
        name.includes("nha hang") ||
        name.includes("quan an") ||
        kind.includes("restaurant") ||
        kind.includes("food_court") ||
        kind.includes("fast_food")
      );
    }

    return true;
  };

  const uniqueResults = new Map<string, OpenStreetMapResult>();

  const addResult = (
    result: OpenStreetMapResult,
    isAlreadyInsideRequestedArea = false
  ) => {
    if (!matchesRequestedCategory(result)) {
      return;
    }

    if (
      normalizedLocation &&
      !isAlreadyInsideRequestedArea &&
      !normalizeText(result.display_name || "").includes(
        normalizedLocation
      )
    ) {
      return;
    }

    const name = normalizeText(getMapResultName(result));
    uniqueResults.set(
      `${name}-${result.lat}-${result.lon}`,
      result
    );
  };

  // Tìm nhanh trước để giao diện không phải chờ Overpass quá lâu.
  const quickQueries = parsedSearch.location
    ? [
        `${searchLabel}, ${parsedSearch.location}, Việt Nam`,
        `${searchLabel} ở ${parsedSearch.location}, Việt Nam`,
      ]
    : [`${searchLabel}, Việt Nam`];

  const quickSearches = await Promise.allSettled(
    quickQueries.map((queryText) => {
      const parameters = new URLSearchParams({
        format: "jsonv2",
        q: queryText,
        countrycodes: "vn",
        addressdetails: "1",
        namedetails: "1",
        extratags: "1",
        limit: "40",
        "accept-language": "vi",
      });

      return fetchJsonWithTimeout<OpenStreetMapResult[]>(
        "https://nominatim.openstreetmap.org/search?" +
          parameters.toString(),
        { headers: { Accept: "application/json" } },
        signal,
        5000
      );
    })
  );

  quickSearches.forEach((search) => {
    if (search.status === "fulfilled") {
      search.value.forEach((result) => {
        addResult(result);
      });
    }
  });

  // Giới hạn mặc định trong lãnh thổ Việt Nam. Dùng bounding box
  // giúp truy vấn loại địa điểm nhanh và ổn định hơn area toàn quốc.
  let searchTarget = "";
  let locationExpression =
    "(8.1790665,102.14441,23.393395,109.469265)";
  let resolvedLocationName = parsedSearch.location;

  if (parsedSearch.location) {
    const parameters = new URLSearchParams({
      format: "jsonv2",
      q: `${parsedSearch.location}, Việt Nam`,
      countrycodes: "vn",
      addressdetails: "1",
      limit: "5",
      "accept-language": "vi",
    });

    let locations: Array<{
        display_name?: string;
        osm_id?: number;
        osm_type?: "node" | "way" | "relation";
        boundingbox?: [string, string, string, string];
      }> = [];

    try {
      locations = await fetchJsonWithTimeout(
        "https://nominatim.openstreetmap.org/search?" +
          parameters.toString(),
        { headers: { Accept: "application/json" } },
        signal,
        5000
      );
    } catch (error) {
      if (signal.aborted) {
        throw error;
      }
    }

    const selectedLocation =
      locations.find((location) =>
        normalizeText(location.display_name || "").includes(
          normalizedLocation
        )
      );

    const boundingBox = selectedLocation?.boundingbox;

    if (!selectedLocation || !boundingBox) {
      return Array.from(uniqueResults.values());
    }

    resolvedLocationName =
      selectedLocation.display_name
        ?.split(",")
        .slice(0, 2)
        .join(", ") || parsedSearch.location;

    const [south, north, west, east] = boundingBox;
    locationExpression =
      `(${south},${west},${north},${east})`;
  }

  const nameFilter = parsedSearch.keyword === "chua"
    ? '["name"~"Chùa|chùa|CHÙA|Chua|chua"]'
    : '["name"]';

  const categoryQueries = category.filters
    .map(
      (filter) =>
        `nwr${filter}${nameFilter}${locationExpression};`
    )
    .join("\n");

  const query = `
    [out:json][timeout:25];
    ${searchTarget}
    (
      ${categoryQueries}
    );
    out center 250;
  `;

  const servers = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
  ];

  let elements: OverpassElement[] = [];

  // Chỉ chuyển sang máy chủ tiếp theo khi máy chủ trước lỗi.
  // Không gọi đồng thời cả ba máy chủ công cộng để tránh bị chặn.
  for (const server of servers) {
    try {
      const response =
        await fetchJsonWithTimeout<OverpassResponse>(
          server,
          {
            method: "POST",
            headers: {
              "Content-Type":
                "application/x-www-form-urlencoded; charset=UTF-8",
              Accept: "application/json",
            },
            body: new URLSearchParams({
              data: query,
            }).toString(),
          },
          signal,
          12000
        );

      if (Array.isArray(response.elements)) {
        elements = response.elements;
        break;
      }
    } catch (error) {
      if (signal.aborted) {
        throw error;
      }

      console.warn(
        `Máy chủ bản đồ ${server} chưa phản hồi, đang thử máy chủ khác.`,
        error
      );
    }
  }

  elements.forEach((element) => {
    const name = element.tags?.name?.trim();
    const coordinates =
      getOverpassCoordinates(element);

    if (!name || !coordinates) {
      return;
    }

    const imageTag = element.tags?.image || "";
    const commonsTag = element.tags?.wikimedia_commons || "";
    const imageUrl = /^https?:\/\//i.test(imageTag)
      ? imageTag
      : /^file:/i.test(commonsTag)
        ? "https://commons.wikimedia.org/wiki/Special:FilePath/" +
          encodeURIComponent(
            commonsTag.replace(/^file:/i, "").trim()
          ) +
          "?width=1000"
        : "";

    const addressParts = [
      element.tags?.["addr:street"],
      element.tags?.["addr:suburb"],
      element.tags?.["addr:district"],
      element.tags?.["addr:city"] ||
        element.tags?.["addr:province"] ||
        resolvedLocationName,
      "Việt Nam",
    ].filter(Boolean);

    const result: OpenStreetMapResult = {
      place_id: -(
        element.id * 10 +
        (element.type === "node"
          ? 1
          : element.type === "way"
            ? 2
            : 3)
      ),
      osm_id: element.id,
      osm_type: element.type,
      name,
      display_name: [name, ...addressParts].join(", "),
      lat: String(coordinates.latitude),
      lon: String(coordinates.longitude),
      class:
        element.tags?.amenity ||
        element.tags?.tourism ||
        element.tags?.natural ||
        element.tags?.leisure ||
        "tourism",
      type:
        element.tags?.tourism ||
        element.tags?.amenity ||
        element.tags?.natural ||
        element.tags?.leisure ||
        "attraction",
      imageUrl,
      wikipedia: element.tags?.wikipedia,
      wikidata: element.tags?.wikidata,
    };

    // Kết quả này đã được Overpass giới hạn bằng bounding box
    // của tỉnh/thành, không lọc lại bằng chuỗi địa chỉ.
    addResult(result, true);
  });

  if (uniqueResults.size === 0) {
    const queryText = parsedSearch.location
      ? `${parsedSearch.keyword} ${parsedSearch.location}`
      : `${parsedSearch.keyword} Việt Nam`;

    const parameters = new URLSearchParams({
      format: "jsonv2",
      q: queryText,
      countrycodes: "vn",
      addressdetails: "1",
      namedetails: "1",
      extratags: "1",
      limit: "40",
      "accept-language": "vi",
    });

    try {
      const fallbackResults = await fetchJsonWithTimeout<
        OpenStreetMapResult[]
      >(
        "https://nominatim.openstreetmap.org/search?" +
          parameters.toString(),
        { headers: { Accept: "application/json" } },
        signal,
        5000
      );

      fallbackResults.forEach((result) => {
        addResult(result);
      });
    } catch (error) {
      if (signal.aborted) {
        throw error;
      }
    }
  }

  return Array.from(uniqueResults.values()).sort((first, second) =>
    getMapResultName(first).localeCompare(
      getMapResultName(second),
      "vi"
    )
  );
}

function getOverpassCoordinates(
  element: OverpassElement
) {
  const latitude =
    element.lat ?? element.center?.lat;
  const longitude =
    element.lon ?? element.center?.lon;

  if (
    typeof latitude !== "number" ||
    typeof longitude !== "number" ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude)
  ) {
    return null;
  }

  return { latitude, longitude };
}

// Presentation only: reuse the signed-in account snapshot without new requests.
function ExploreCommunityShell({ children }: { children: ReactNode }) {
  const { ui } = useSiteLanguage();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  let account: { id?: string; _id?: string; fullName?: string; avatarUrl?: string } = {};
  try {
    const stored: unknown = JSON.parse(localStorage.getItem("user") || "null");
    if (stored && typeof stored === "object") account = stored;
  } catch {
    // Missing display data does not change authentication.
  }
  const currentUserId = typeof account._id === "string" ? account._id
    : typeof account.id === "string" ? account.id : undefined;
  const fullName = typeof account.fullName === "string" ? account.fullName : "";
  const avatarUrl = typeof account.avatarUrl === "string" ? account.avatarUrl : "";
  return (
    <CommunityLayout currentUserId={currentUserId}
      header={{
        fullName,
        avatar: avatarUrl ? <img src={avatarUrl} alt={fullName} /> : (fullName.charAt(0).toUpperCase() || "U"),
        pendingInvitationCount: 0,
        unreadNotificationCount: 0,
        isSideMenuOpen: isMenuOpen,
        onOpenMenu: () => setIsMenuOpen(true),
      }}
      beforeContent={isMenuOpen && (
        <div className="community-menu-overlay" onClick={() => setIsMenuOpen(false)}
          onKeyDown={(event) => { if (event.key === "Escape") setIsMenuOpen(false); }}>
          <section className="community-menu-panel" role="dialog" aria-modal="true"
            aria-label={ui("Menu")} onClick={(event) => event.stopPropagation()}>
            <div className="community-menu-heading">
              <strong>Travel Community</strong>
              <button type="button" autoFocus aria-label={ui("Đóng menu")} onClick={() => setIsMenuOpen(false)}>{ui("×")}</button>
            </div>
            <div onClick={(event) => {
              if ((event.target as HTMLElement).closest("a")) setIsMenuOpen(false);
            }}>
              <CommunitySidebar currentUserId={currentUserId} />
            </div>
          </section>
        </div>
      )}>
      {children}
    </CommunityLayout>
  );
}

function ExplorePage() {
  useEffect(() => {
  const frame = window.requestAnimationFrame(() => {
    window.scrollTo({
      top: 0,
      left: 0,
      behavior: "instant",
    });
  });

  return () => {
    window.cancelAnimationFrame(frame);
  };
}, []);
  const [favoriteToast, setFavoriteToast] = useState<{ error: boolean; text: string } | null>(null);
  useEffect(() => {
    if (!favoriteToast) return;
    const timer = window.setTimeout(() => setFavoriteToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [favoriteToast]);
  const [guideTab,setGuideTab]=useState("all");
  const detailBody=useRef<HTMLDivElement>(null);
  const { ui, language } = useSiteLanguage();
  const navigate = useNavigate();

  const [posts, setPosts] = useState<
    ExplorePost[]
  >([]);

  const [trips, setTrips] = useState<
    ExploreTrip[]
  >([]);

  const [
    mapSearchResults,
    setMapSearchResults,
  ] = useState<OpenStreetMapResult[]>([]);

  const initialSearch = new URLSearchParams(window.location.search).get("q") ?? "";
  const [submittedSearch, setSubmittedSearch] = useState({ text: initialSearch, attempt: initialSearch ? 1 : 0 });
  const [searchText, setSearchText] =
    useState(initialSearch);

  const [isSearchFocused, setIsSearchFocused] =
    useState(false);

  const [activeFilter, setActiveFilter] =
    useState<ExploreFilter>("all");

  const [
    favoriteDestinations,
    setFavoriteDestinations,
  ] = useState<FavoriteDestination[]>([]);

  const [
    savingDestinationName,
    setSavingDestinationName,
  ] = useState("");

  const location = useLocation();
  const [visibleCount,setVisibleCount] = useState(12);
  useEffect(()=>setVisibleCount(12),[searchText,activeFilter]);
  const showingCatalog = activeFilter === "all" && !searchText.trim();
  const catalog = useExploreCatalog(showingCatalog, visibleCount);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const catalogDestinations = useMemo<ExploreDestination[]>(() => catalog.places.map(place => ({
    key: `wiki-${place.qid}`, name: place.name, address: place.title,
    imageUrl: place.photo!.imageUrl, photoCredit: place.photo,
    latitude: place.lat, longitude: place.lon, isMapResult: true,
    posts: [], trips: [], totalLikes: 0, latestDate: '',
  })), [catalog.places]);
  const visiblePosts = useMemo(() => posts.filter(post => normalizeText(`${post.content} ${post.location} ${post.author?.fullName || ''}`).includes(normalizeText(searchText))), [posts, searchText]);
  const [
    selectedDestination,
    setSelectedDestination,
  ] = useState<ExploreDestination | null>(
    () => {
      try {
        if(location.state?.destination && (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined)?.type!=='reload')return location.state.destination as ExploreDestination;
        sessionStorage.removeItem("explore:selected-place");
      } catch { /* Ignore stale browser data. */ }
      return null;
    }
  );

  const [detailPhotoSources, setDetailPhotoSources] = useState<{key:string;items:Array<NonNullable<FeaturedPlace['photo']> & {name:string}>}>({key:'',items:[]});
  const collectDetailPhoto = useCallback((photo:NonNullable<FeaturedPlace['photo']>, name:string) => {
    const key = selectedDestination?.key;
    if (!key) return;
    setDetailPhotoSources(current => {
      const items = current.key === key ? current.items : [];
      if (items.some(item => item.imageUrl === photo.imageUrl)) return current;
      return {key, items:[...items,{...photo,name}]};
    });
  }, [selectedDestination?.key]);
  const detailCredits = [
    ...(selectedDestination?.photoCredit ? [{...selectedDestination.photoCredit,name:selectedDestination.name}] : []),
    ...(detailPhotoSources.key === selectedDestination?.key ? detailPhotoSources.items : []),
  ].filter((item,index,items)=>items.findIndex(other=>other.imageUrl===item.imageUrl)===index);

  useEffect(()=>{setGuideTab("all");if(detailBody.current)detailBody.current.scrollTop=0;},[selectedDestination?.key]);

  const [isLoading, setIsLoading] =
    useState(true);

  const [
    isSearchingLocations,
    setIsSearchingLocations,
  ] = useState(false);

  const [message, setMessage] =
    useState("");

  const [
    searchMessage,
    setSearchMessage,
  ] = useState("");

  // Lấy bài viết và chuyến đi hiện có.
  useEffect(() => {
    let isActive = true;

    const loadExploreData = async () => {
      try {
        setIsLoading(true);
        setMessage("");

        const results =
          await Promise.allSettled([
            (async () => {
              const collected: ExplorePost[] = [];
              let cursor: string | undefined;
              do {
                const response = await axiosClient.get<PostsResponse>("/posts", { params: { cursor } });
                if (!isActive) break;
                collected.push(...response.data.posts);
                const next = response.data.nextCursor;
                if (!response.data.hasMore || !next || next === cursor) break;
                cursor = next;
              } while (isActive);
              return { data: { posts: [...new Map(collected.map(post => [post._id, post])).values()] } };
            })(),

            (async () => {
              const collected: ExploreTrip[] = [];
              for (let page = 1; ; page++) {
                const response = await axiosClient.get<TripsResponse>("/trips/public", { params: { page } });
                if (!isActive) break;
                collected.push(...response.data.trips);
                if (!response.data.hasMore) break;
              }
              return { data: { trips: [...new Map(collected.map(trip => [trip._id, trip])).values()] } };
            })(),
          ]);

        if (!isActive) {
          return;
        }

        const postsResult = results[0];
        const tripsResult = results[1];

        if (
          postsResult.status === "fulfilled"
        ) {
          setPosts(
            postsResult.value.data.posts || []
          );
        }

        if (
          tripsResult.status === "fulfilled"
        ) {
          setTrips(
            tripsResult.value.data.trips || []
          );
        }

        const unauthorizedError = results.find(
          (result) =>
            result.status === "rejected" &&
            result.reason?.response?.status ===
              401
        );

        if (unauthorizedError) {
          localStorage.removeItem("token");
          localStorage.removeItem("user");

          navigate("/login");

          return;
        }

        if (
          postsResult.status === "rejected" &&
          tripsResult.status === "rejected"
        ) {
          setMessage(
            "Không thể tải dữ liệu khám phá. Vui lòng thử lại."
          );
        }
      } catch (error) {
        console.error(
          "Lỗi tải dữ liệu khám phá:",
          error
        );

        if (isActive) {
          setMessage(
            "Không thể tải dữ liệu khám phá."
          );
        }
      } finally {
        if (isActive) {
          setIsLoading(false);
        }
      }
    };

    void loadExploreData();

    return () => {
      isActive = false;
    };
  }, [navigate]);

  // Đồng bộ danh sách địa điểm đã lưu của tài khoản.
  useEffect(() => {
    let isActive = true;

    let requestVersion = 0;
    const getFavoriteDestinations = async () => {
      const request = ++requestVersion;
      try {
        const response =
          await axiosClient.get<FavoriteDestinationsResponse>(
            "/favorite-destinations"
          );

        if (isActive && request === requestVersion) {
          setFavoriteDestinations(
            response.data.favoriteDestinations || []
          );
        }
      } catch (error) {
        console.error(
          "Không thể lấy địa điểm yêu thích:",
          error
        );
      }
    };

    const stop = subscribeRealtimeRefresh(["favorite-places-changed"], getFavoriteDestinations);
    void getFavoriteDestinations();
    window.addEventListener("focus", getFavoriteDestinations);
    window.addEventListener("favorite-places-changed", getFavoriteDestinations);

    return () => {
      stop();
      window.removeEventListener("focus", getFavoriteDestinations);
      window.removeEventListener("favorite-places-changed", getFavoriteDestinations);
      isActive = false;
    };
  }, []);

  // Tìm địa danh theo tên, sau đó bổ sung các điểm du lịch,
  // vui chơi và giải trí được OpenStreetMap ghi nhận xung quanh.
  useEffect(() => {
    const keyword = submittedSearch.text.trim();

    if (!isValidSearchKeyword(keyword)) {
      setMapSearchResults([]);
      setSearchMessage("");
      setIsSearchingLocations(false);
      return;
    }

    const cacheKey = normalizeText(keyword);
    const cachedResults =
      destinationSearchCache.get(cacheKey);

    if (cachedResults) {
      setMapSearchResults(cachedResults);
      setSearchMessage("");
      setIsSearchingLocations(false);
      return;
    }

    const controller = new AbortController();

    const timeoutId = window.setTimeout(
      async () => {
        try {
          setIsSearchingLocations(true);
          setSearchMessage("");

          const parsedSearch =
            parseDestinationSearch(keyword);

          // Tìm theo loại địa điểm, ví dụ:
          // "chùa", "chùa Hà Nội", "biển Đà Nẵng".
          if (parsedSearch.category) {
            let totalTimeoutId = 0;

            const categoryResults = await Promise.race([
              searchDestinationsByCategory(
                parsedSearch,
                controller.signal
              ),
              new Promise<OpenStreetMapResult[]>((resolve) => {
                totalTimeoutId = window.setTimeout(
                  () => resolve([]),
                  40000
                );
              }),
            ]);

            window.clearTimeout(totalTimeoutId);

            if (controller.signal.aborted) {
              return;
            }

            // Hiển thị kết quả tìm kiếm trước, sau đó bổ sung
            // ảnh chính xác từ dữ liệu Wikidata/Wikipedia.
            setMapSearchResults(categoryResults);
            setIsSearchingLocations(false);

            if (controller.signal.aborted) {
              return;
            }

            destinationSearchCache.set(
              cacheKey,
              categoryResults
            );

            setMapSearchResults(
              categoryResults
            );

            setSearchMessage(
              categoryResults.length > 0
                ? ""
                : parsedSearch.location
                  ? `Không tìm thấy địa điểm phù hợp tại ${parsedSearch.location}.`
                  : "Không tìm thấy địa điểm phù hợp tại Việt Nam."
            );

            return;
          }

          const uniqueResults = new Map<
            string,
            OpenStreetMapResult
          >();

          const addSearchResult = (
            result: OpenStreetMapResult
          ) => {
            const resultKey = normalizeText(
              `${getMapResultName(result)}-${result.lat}-${result.lon}`
            );

            if (!uniqueResults.has(resultKey)) {
              uniqueResults.set(resultKey, result);
            }
          };



          // Render ranked destination matches before any supplemental provider work.
          if(keyword.trim().length>=3){
            try {
              const {data}=await axiosClient.get<OpenStreetMapResult[]>('/places/autocomplete',{params:{q:keyword},signal:controller.signal,timeout:9000});
              if(controller.signal.aborted)return;
              data.forEach(addSearchResult);
            }catch{if(controller.signal.aborted)return;}
          }
          for (const query of (uniqueResults.size?[]:buildDestinationSearchQueries(
            keyword
          ))) {
            const parameters = new URLSearchParams({
              format: "jsonv2",
              q: query,
              countrycodes: "vn",
              addressdetails: "1",
              namedetails: "1",
              extratags: "1",
              dedupe: "1",
              limit: "20",
              "accept-language": "vi",
            });

            const response = await fetch(
              "https://nominatim.openstreetmap.org/search?" +
                parameters.toString(),
              {
                signal: controller.signal,
                headers: {
                  Accept: "application/json",
                },
              }
            );

            if (!response.ok) {
              throw new Error(
                "Không thể tìm kiếm địa điểm"
              );
            }

            const results =
              (await response.json()) as OpenStreetMapResult[];

            const matchingResults = Array.isArray(
              results
            )
              ? results.filter((result) =>
                  isTravelDestination(result, keyword)
                )
              : [];

            matchingResults.forEach(addSearchResult);



            // Một kết quả rõ ràng đã đủ để xác định khu vực;
            // không cần tiếp tục gọi dịch vụ tìm tên địa điểm.
            if (matchingResults.length > 0) {
              break;
            }
          }

          // Nếu người dùng chỉ nhập tên tỉnh/thành, tìm điểm du
          // lịch trong toàn địa giới. Với một địa danh cụ thể thì
          // chỉ tìm các điểm nổi bật ở khu vực xung quanh.
          const searchResults = Array.from(
            uniqueResults.values()
          ).slice(0, 60);

          if(controller.signal.aborted)return;
          setMapSearchResults(searchResults);
          setIsSearchingLocations(false);

          if (controller.signal.aborted) {
            return;
          }

          destinationSearchCache.set(
            cacheKey,
            searchResults
          );

          setMapSearchResults(
            searchResults
          );

          if (uniqueResults.size === 0) {
            setSearchMessage(
              "Không tìm thấy địa điểm phù hợp tại Việt Nam. Hãy nhập tên đầy đủ hơn."
            );
          }
        } catch (error) {
          if (
            error instanceof Error &&
            error.name === "AbortError"
          ) {
            return;
          }

          console.error(
            "Lỗi tìm địa điểm trên bản đồ:",
            error
          );

          setMapSearchResults([]);

          setSearchMessage(
            "Không thể tìm thêm địa điểm trên bản đồ. Những địa điểm đã có bài viết vẫn được hiển thị."
          );
        } finally {
          if (!controller.signal.aborted) {
            setIsSearchingLocations(false);
          }
        }
      },
      850
    );

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [submittedSearch]);

  const [createAtPlace, setCreateAtPlace] = useState(false);
  const [relatedLoading, setRelatedLoading] = useState(false);
  const [relatedError, setRelatedError] = useState(false);
  const [relatedCursor, setRelatedCursor] = useState<string | null>(null);
  const [relatedHasMore, setRelatedHasMore] = useState(false);
  const relatedRequest = useRef<AbortController | null>(null);
  const placeName = selectedDestination?.name;
  const placeKey = selectedDestination?.key;
  useEffect(() => {
    if (!placeKey) return;
    const frame = requestAnimationFrame(() => {
      const body = document.querySelector<HTMLElement>(".destination-modal-body");
      if (body) body.scrollTop = 0;
    });
    return () => cancelAnimationFrame(frame);
  }, [placeKey]);
  const loadRelatedPosts = useCallback(async (cursor: string | null) => {
    if (!placeName || relatedRequest.current) return;
    const controller = new AbortController(); relatedRequest.current = controller;
    setRelatedLoading(true); setRelatedError(false);
    try {
      const { data } = await axiosClient.get<PostsResponse>("/posts", {
        params: { location: placeName, ...(cursor ? { cursor } : {}) }, signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setSelectedDestination(current => {
        if (!current || current.key !== placeKey) return current;
        const merged = new Map((cursor ? current.posts : []).map(post => [post._id, post]));
        data.posts.filter(post => post.author?._id).forEach(post => merged.set(post._id, post));
        return { ...current, posts: [...merged.values()] };
      });
      setRelatedCursor(data.nextCursor ?? null); setRelatedHasMore(data.hasMore ?? false);
    } catch { if (!controller.signal.aborted) setRelatedError(true); }
    finally { if (relatedRequest.current === controller) { relatedRequest.current = null; setRelatedLoading(false); } }
  }, [placeKey, placeName]);
  useEffect(() => {
    setRelatedCursor(null); setRelatedHasMore(false);
    setSelectedDestination(current => current ? { ...current, posts: [] } : current);
    void loadRelatedPosts(null);
    return () => { relatedRequest.current?.abort(); relatedRequest.current = null; };
  }, [loadRelatedPosts]);
  useEffect(() => {
    try {
      if (selectedDestination) {
        sessionStorage.setItem("explore:selected-place", JSON.stringify({ ...selectedDestination, posts: [], trips: [] }));
      } else sessionStorage.removeItem("explore:selected-place");
    } catch { /* Storage is optional; current selection remains available. */ }
  }, [selectedDestination]);

  // Khóa cuộn trang khi mở modal.
  useEffect(() => {
    if (!selectedDestination) {
      return;
    }

    const previousOverflow =
      document.body.style.overflow;

    const handleEscape = (
      event: KeyboardEvent
    ) => {
      if (event.key === "Escape") {
        setSelectedDestination(null);
      }
    };

    document.body.style.overflow = "hidden";

    document.addEventListener(
      "keydown",
      handleEscape
    );

    return () => {
      document.body.style.overflow =
        previousOverflow;

      document.removeEventListener(
        "keydown",
        handleEscape
      );
    };
  }, [selectedDestination]);

  const weatherPlace = useMemo(()=>selectedDestination && Number.isFinite(selectedDestination.latitude) && Number.isFinite(selectedDestination.longitude) ? {name:selectedDestination.name,lat:selectedDestination.latitude!,lon:selectedDestination.longitude!}:null,[selectedDestination?.key,selectedDestination?.latitude,selectedDestination?.longitude,selectedDestination?.name]);
  // Gom các địa điểm đã có bài viết hoặc chuyến đi.
  const communityDestinations =
    useMemo(() => {
      const destinationMap = new Map<
        string,
        ExploreDestination
      >();

      const getDestination = (
        destinationName: string
      ) => {
        const cleanName =
          destinationName.trim();

        if (!cleanName || ["di choi", "du lich", "chua xac dinh"].includes(normalizeText(cleanName))) {
          return null;
        }

        const key = normalizeText(
          cleanName
        );

        let destination =
          destinationMap.get(key);

        if (!destination) {
          destination = {
            key,
            name: cleanName,
            address: "",
            imageUrl: "",
            posts: [],
            trips: [],
            totalLikes: 0,
            latestDate: "",
            isMapResult: false,
          };

          destinationMap.set(
            key,
            destination
          );
        }

        return destination;
      };

      posts.forEach((post) => {
        if (!post.location?.trim()) {
          return;
        }

        const destination =
          getDestination(post.location);

        if (!destination) {
          return;
        }

        destination.posts.push(post);
        if (!destination.imageUrl && post.imageUrls?.[0]) destination.imageUrl = post.imageUrls[0];

        destination.totalLikes +=
          post.likes?.length || 0;

        if (
          !destination.latestDate ||
          new Date(
            post.createdAt
          ).getTime() >
            new Date(
              destination.latestDate
            ).getTime()
        ) {
          destination.latestDate =
            post.createdAt;
        }
      });

      trips.forEach((trip) => {
        if (trip.visibility !== 'public' || ['cancelled', 'completed'].includes(trip.status || '') || new Date(trip.endDate).getTime() <= Date.now()) return;
        if (!trip.destination?.trim()) {
          return;
        }

        const destination =
          getDestination(
            trip.destination
          );

        if (!destination) {
          return;
        }

        destination.trips.push(trip);
        if (!destination.imageUrl && trip.coverImageUrl) destination.imageUrl = trip.coverImageUrl;

        if (
          !destination.latestDate ||
          new Date(
            trip.createdAt
          ).getTime() >
            new Date(
              destination.latestDate
            ).getTime()
        ) {
          destination.latestDate =
            trip.createdAt;
        }
      });

      return Array.from(
        destinationMap.values()
      ).sort((first, second) => {
        const firstActivity =
          first.posts.length +
          first.trips.length;

        const secondActivity =
          second.posts.length +
          second.trips.length;

        if (
          secondActivity !== firstActivity
        ) {
          return (
            secondActivity - firstActivity
          );
        }

        return (
          new Date(
            second.latestDate
          ).getTime() -
          new Date(
            first.latestDate
          ).getTime()
        );
      });
    }, [posts, trips]);

  // Ghép địa điểm cộng đồng, địa điểm gợi ý
  // và kết quả tìm kiếm trên bản đồ.
  const filteredDestinations = useMemo(() => {
    const keyword = normalizeText(
      searchText
    );

    const parsedSearch =
      parseDestinationSearch(searchText);

    const matchesSelectedFilter = (
      destination: ExploreDestination
    ) => {
      if (
        activeFilter === "with_posts"
      ) {
        return (
          destination.posts.length > 0
        );
      }

      if (
        activeFilter === "with_trips"
      ) {
        return (
          destination.trips.length > 0
        );
      }

      return true;
    };

    if (!keyword) {
      if (activeFilter === "all") return catalogDestinations;
      return communityDestinations.filter(
        matchesSelectedFilter
      );
    }

    const results: ExploreDestination[] = [];



    const addDestination = (
      destination: ExploreDestination
    ) => {
      const normalizedName = normalizeText(
        destination.name
      );

      if (
        !normalizedName ||
        results.some(item=>item.key===destination.key || (normalizeText(item.name)===normalizedName && item.latitude!=null && item.longitude!=null && destination.latitude!=null && destination.longitude!=null && Math.hypot((item.latitude-destination.latitude)*111320,(item.longitude-destination.longitude)*111320*Math.cos(destination.latitude*Math.PI/180))<=75 && normalizeText(item.address)===normalizeText(destination.address))) ||
        !matchesSelectedFilter(
          destination
        )
      ) {
        return;
      }

      results.push(destination);


    };

    const matchesCategorySearch = (
      destination: ExploreDestination
    ) => {
      if (!parsedSearch.category) {
        return false;
      }

      const destinationName = normalizeText(
        destination.name
      );

      const destinationAddress = normalizeText(
        destination.address
      );

      const matchesCategory =
        matchesDestinationCategoryName(
          destinationName,
          parsedSearch.keyword
        );

      const matchesLocation =
        !parsedSearch.location ||
        destinationAddress.includes(
          normalizeText(parsedSearch.location)
        );

      return matchesCategory && matchesLocation;
    };

    // Hiện trước địa điểm cộng đồng phù hợp loại hoặc tên tìm kiếm.
    communityDestinations
      .filter((destination) =>
        parsedSearch.category
          ? matchesCategorySearch(destination)
          : normalizeText(destination.name).startsWith(keyword)
      )
      .forEach(addDestination);

    // Sau đó hiện các địa điểm cộng đồng
    // có chứa từ khóa ở những vị trí khác.
    communityDestinations
      .filter((destination) => {
        const normalizedName = normalizeText(
          destination.name
        );

        return (
          !parsedSearch.category &&
          !normalizedName.startsWith(
            keyword
          ) &&
          normalizedName.includes(
            keyword
          )
        );
      })
      .forEach(addDestination);

    if (activeFilter !== "all") {
      return results;
    }

    // Gợi ý địa điểm ngay từ chữ cái đầu tiên.
    // Ví dụ: h → Hà Nội, Hải Phòng, Huế, Hội An.
    mapSearchResults.forEach(
      (mapResult) => {
        const destinationName =
          getMapResultName(mapResult);

        const normalizedName = normalizeText(
          destinationName
        );


        // Khi tìm theo loại và khu vực, ví dụ
        // "chùa ở Hà Nội", API đã trả về đúng
        // các địa điểm. Không lọc lại bằng toàn bộ
        // câu vì tên từng chùa không chứa nguyên câu.
        const existingDestination =
          communityDestinations.find(
            (destination) =>
              normalizeText(
                destination.name
              ) === normalizedName && destination.latitude!=null && destination.longitude!=null && Math.hypot(destination.latitude-Number(mapResult.lat),destination.longitude-Number(mapResult.lon))<0.0005
          );

        if (existingDestination) {
          addDestination({
            ...existingDestination,
            osmPhotoId: mapResult.osm_type && mapResult.osm_id ? `osm-${mapResult.osm_type}-${mapResult.osm_id}` : undefined,
            address: mapResult.display_name,
            imageUrl: "",
            latitude: Number(mapResult.lat),
            longitude: Number(mapResult.lon),
          });

          return;
        }

        addDestination({
          key: `map-${mapResult.place_id}`,
          osmPhotoId: mapResult.osm_type && mapResult.osm_id ? `osm-${mapResult.osm_type}-${mapResult.osm_id}` : undefined,
          name: destinationName,
          address: mapResult.display_name,
          imageUrl: "",
          posts: [],
          trips: [],
          totalLikes: 0,
          latestDate: "",
          isMapResult: true,
          latitude: Number(mapResult.lat),
          longitude: Number(mapResult.lon),
        });
      }
    );

    return results;
  }, [
    activeFilter,
    catalogDestinations,
    communityDestinations,
    mapSearchResults,
    searchText,
  ]);

  const moreAvailable = activeFilter === 'with_posts' ? visibleCount < visiblePosts.length
    : showingCatalog ? catalog.hasMore || visibleCount < filteredDestinations.length : visibleCount < filteredDestinations.length;
  useEffect(() => {
    const element = loadMoreRef.current;
    if (!element || !moreAvailable || catalog.loading || isLoading) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); setVisibleCount(count => count + 12); }
    }, { rootMargin: '200px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [moreAvailable, catalog.loading, isLoading, visibleCount, activeFilter]);

  const searchSuggestions = useMemo(() => {
    const keyword = normalizeText(searchText);
    const parsedSearch =
      parseDestinationSearch(searchText);

    // Khi nhập loại địa điểm như "biển", "chùa",
    // không gợi ý nhầm tên tỉnh/thành như "Điện Biên".
    if (!keyword || parsedSearch.category) {
      return [];
    }

    const names = [
      ...communityDestinations.map(
        (destination) => destination.name
      ),
      ...suggestedDestinations,
      ...mapSearchResults.map(getMapResultName),
    ];

    const uniqueNames = Array.from(
      new Map(
        names.map((name) => [
          normalizeText(name),
          name,
        ])
      ).values()
    );

    return uniqueNames
      .filter((name) =>
        normalizeText(name).includes(keyword)
      )
      .sort((firstName, secondName) => {
        const firstStartsWith = normalizeText(
          firstName
        ).startsWith(keyword);

        const secondStartsWith = normalizeText(
          secondName
        ).startsWith(keyword);

        if (firstStartsWith !== secondStartsWith) {
          return firstStartsWith ? -1 : 1;
        }

        return firstName.localeCompare(
          secondName,
          "vi"
        );
      })
      .slice(0, 8);
  }, [
    communityDestinations,
    mapSearchResults,
    searchText,
  ]);

  const isFavoriteDestination = (destination: ExploreDestination) => {
    return favoriteDestinations.some(saved => saved.placeId
      ? saved.placeId === destination.key
      : normalizeText(saved.name).replace(/\s+/g, " ") === normalizeText(destination.name).replace(/\s+/g, " "));
  };

  const favoriteSaveLock = useRef(false);
  const handleToggleFavoriteDestination = async (
    destination: ExploreDestination
  ) => {
    if (favoriteSaveLock.current) return;
    favoriteSaveLock.current = true;
    try {
      setSavingDestinationName(
        destination.name
      );

      const response =
        await axiosClient.post<ToggleFavoriteDestinationResponse>(
          "/favorite-destinations/toggle",
          {
            name: destination.name,
            placeId: destination.key,
            saved: !isFavoriteDestination(destination),
            address: destination.address || "",
            imageUrl: "",
            latitude: destination.latitude ?? null,
            longitude: destination.longitude ?? null,
          }
        );

      setFavoriteDestinations(
        response.data.favoriteDestinations || []
      );
      window.dispatchEvent(new Event("favorite-places-changed"));
      setFavoriteToast({ error: false, text: response.data.isSaved
        ? (language === "vi" ? "\u0110\u00e3 l\u01b0u \u0111\u1ecba \u0111i\u1ec3m" : "Place saved")
        : (language === "vi" ? "\u0110\u00e3 b\u1ecf l\u01b0u" : "Place removed") });
    } catch {
      setFavoriteToast({ error: true, text: language === "vi"
        ? "Kh\u00f4ng th\u1ec3 c\u1eadp nh\u1eadt. Vui l\u00f2ng th\u1eed l\u1ea1i."
        : "Unable to update saved places. Please try again." });
    } finally {
      favoriteSaveLock.current = false;
      setSavingDestinationName("");
    }
  };

  return (
    <div className="explore-page">
      {favoriteToast && <div className={"explore-favorite-toast" + (favoriteToast.error ? " error" : "")}
        role={favoriteToast.error ? "alert" : "status"}>
        <span>{favoriteToast.text}</span>
        <button type="button" aria-label={language === "vi" ? "\u0110\u00f3ng" : "Close"} onClick={() => setFavoriteToast(null)}>×</button>
      </div>}
      <ExploreCommunityShell>
      <section className="explore-container">

        <section className="explore-toolbar explore-travel-banner">
  <div className="explore-toolbar-heading">
   <h1 className="explore-banner-title">
  {ui("Khám phá điểm đến")}
</h1>
    <p>
      {ui("Tìm kiếm và khám phá những địa điểm du lịch hấp dẫn trên khắp Việt Nam.")}
    </p>
  </div>
          <div
            className="explore-search-wrapper"
            style={{
              position: "relative",
              width: "min(100%, 540px)",
            }}
          >
            <label
              className="explore-search"
              htmlFor="explore-search"
            >
              <span aria-hidden="true">
                <CommunityIcon name="search" />
              </span>

              <input
                id="explore-search"
                type="search"
                onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); setSubmittedSearch(current => ({ text: searchText, attempt: current.attempt + 1 })); } }}
                value={searchText}
                autoComplete="off"
                onFocus={() =>
                  setIsSearchFocused(true)
                }
                onBlur={() =>
                  window.setTimeout(
                    () =>
                      setIsSearchFocused(false),
                    120
                  )
                }
                onChange={(event) => {
                  setSearchText(
                    event.target.value
                  );
                  setActiveFilter("all");
                  setIsSearchFocused(true);
                }}
             placeholder={ui("Bạn muốn khám phá nơi nào?")}
              />
            </label>

            <button type="button" className="explore-search-button" onClick={() => setSubmittedSearch(current => ({ text: searchText, attempt: current.attempt + 1 }))}>
              {language === "vi" ? "T\u00ecm ki\u1ebfm" : "Search"}
            </button>
            <small className="explore-search-attribution"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a></small>

            {isSearchFocused &&
              searchText.trim() &&
              searchSuggestions.length > 0 && (
                <div
                  className="explore-search-suggestions"
                  role="listbox"
                  style={{
                    position: "absolute",
                    zIndex: 100,
                    top: "calc(100% + 8px)",
                    right: 0,
                    left: 0,
                    overflow: "hidden",
                    padding: "8px",
                    background: "#ffffff",
                    border: "1px solid #d7e1dd",
                    borderRadius: "14px",
                    boxShadow:
                      "0 14px 35px rgba(24, 56, 47, 0.16)",
                  }}
                >
                  {searchSuggestions.map(
                    (destinationName) => (
                      <button
                        key={destinationName}
                        type="button"
                        role="option"
                        aria-selected="false"
                        onMouseDown={(event) =>
                          event.preventDefault()
                        }
                        onClick={() => {
                          setSearchText(
                            destinationName
                          );
                          setActiveFilter("all");
                          setIsSearchFocused(false);
                        }}
                        style={{
                          width: "100%",
                          display: "flex",
                          alignItems: "center",
                          gap: "10px",
                          padding: "12px 14px",
                          color: "#18231f",
                          background: "transparent",
                          border: 0,
                          borderRadius: "10px",
                          font: "inherit",
                          fontSize: "16px",
                          fontWeight: 650,
                          textAlign: "left",
                          cursor: "pointer",
                        }}
                      >
                        <span aria-hidden="true">
                          <CommunityIcon name="pin" />
                        </span>
                        {<TranslatedText text={destinationName} />}
                      </button>
                    )
                  )}
                </div>
              )}
          </div>
        </section>

        <div className="explore-filters">
          <button
            className={
              activeFilter === "all"
                ? "explore-filter-button active"
                : "explore-filter-button"
            }
            type="button"
            onClick={() =>
              setActiveFilter("all")
            }
          ><CommunityIcon name="compass" />
{ui("Tất cả địa điểm")}        </button>

          <button
            className={
              activeFilter ===
              "with_posts"
                ? "explore-filter-button active"
                : "explore-filter-button"
            }
            type="button"
            onClick={() =>
              setActiveFilter(
                "with_posts"
              )
            }
          ><CommunityIcon name="image" />
{ui("Có bài viết")}        </button>

          <button
            className={
              activeFilter ===
              "with_trips"
                ? "explore-filter-button active"
                : "explore-filter-button"
            }
            type="button"
            onClick={() =>
              setActiveFilter(
                "with_trips"
              )
            }
          ><CommunityIcon name="map" />
{ui("Đang có chuyến đi")}        </button>
        </div>

        {message && (
          <div className="explore-message">
            {<TranslatedText ui text={message} />}
          </div>
        )}

        {searchMessage && (
          <div className="explore-message">
            {<TranslatedText ui text={searchMessage} />}
          </div>
        )}

        {activeFilter === "with_posts" && !isLoading ? (
          <section className="explore-grid">
            {visiblePosts.slice(0, visibleCount).map(post => <article className="destination-card" key={post._id}>
              {post.imageUrls?.[0] && <Link to={`/home?post=${post._id}`}><img className="explore-post-photo" src={post.imageUrls[0]} alt={post.location || ''} loading="lazy" /></Link>}
              <div className="destination-content"><h2>{post.author?.fullName}</h2><p>{post.content}</p>
                <Link className="destination-detail-button" to={`/home?post=${post._id}`}>{language === 'vi' ? 'Xem b\u00e0i vi\u1ebft' : 'View post'}</Link>
              </div>
            </article>)}
            {!visiblePosts.length && <p>{language === 'vi' ? 'Ch\u01b0a c\u00f3 b\u00e0i vi\u1ebft.' : 'No posts found.'}</p>}
          </section>
        ) : (!showingCatalog && isLoading) || (showingCatalog && catalog.loading && !filteredDestinations.length) ? (
          <div className="explore-skeletons" role="status" aria-label="Loading">{Array.from({length:9},(_,i)=><div className="explore-skeleton" key={i}><div/><span/><span/></div>)}</div>
        ) : isSearchingLocations &&
          filteredDestinations.length ===
            0 ? (
          <div className="explore-skeletons" role="status" aria-label="Loading">{Array.from({length:9},(_,i)=><div className="explore-skeleton" key={i}><div/><span/><span/></div>)}</div>
        ) : filteredDestinations.length ===
          0 ? (
          <section className="explore-empty">
            <span><CommunityIcon name="compass"/></span>

            <h2>{ui("Chưa tìm thấy địa điểm")}            </h2>

            <p>{ui("Hãy thử tìm bằng tên tỉnh, thành phố hoặc địa điểm du lịch khác.")}            </p>

            <Link to="/home">{ui("Về trang chủ")}            </Link>
          </section>
        ) : (
          <section className="explore-grid">
            {filteredDestinations.slice(0,visibleCount).map(
              (destination) => (
                <article
                  className="destination-card"
                  key={destination.key}
                >
                  <div className="destination-image strict-destination-cover">
                    {destination.photoCredit ? <><img className="community-destination-photo" src={destination.imageUrl} alt={destination.name} loading="lazy" />
                      </> : !destination.isMapResult && destination.imageUrl ? (
                      <><img className="community-destination-photo" src={destination.imageUrl} alt={ui("Ảnh cộng đồng")} loading="lazy" onError={event => { event.currentTarget.hidden = true; event.currentTarget.nextElementSibling?.setAttribute("hidden", ""); }} /><span className="community-photo-label">{language === "vi" ? "Ảnh cộng đồng" : "Community photo"}</span></>
                    ) : <VerifiedPlacePhoto id={destination.osmPhotoId} name={destination.name}
                      latitude={destination.latitude} longitude={destination.longitude} cover showCredit={false} />}
                    <button className="strict-destination-open" type="button"
                      aria-label={destination.name} onClick={() => setSelectedDestination(destination)} />
                    {destination.trips.length > 0 && <span className="destination-trip-badge">{ui("Đang có chuyến đi")}</span>}
                  </div>

                  <div className="destination-content">
                    <h2>
                      {<TranslatedText text={destination.name} />}
                    </h2>

                    {destination.address && (
                      <p className="destination-address">
                        {<TranslatedText text={destination.address} />}
                      </p>
                    )}

                  <div className="destination-statistics">
                  {destination.posts.length>0&&<span>
                 <CommunityIcon name="image" /> {destination.posts.length} {ui("bài viết")}                </span>}
                {destination.trips.length>0&&<span>
                       <CommunityIcon name="map" /> {destination.trips.length} {ui("chuyến đi")}               </span>}
                    {destination.totalLikes>0&&<span>
               <CommunityIcon name="heart"/> {destination.totalLikes}
              </span>}
                <button
                className={
                   isFavoriteDestination(destination)
                 ? "destination-save-icon saved"
               : "destination-save-icon"
            }
               type="button"
                disabled={Boolean(savingDestinationName)}
                   title={
              isFavoriteDestination(destination)
                ? ui("Bỏ lưu địa điểm")
                 : ui("Lưu địa điểm")
          }
              aria-label={
            isFavoriteDestination(destination)
                 ? ui("Bỏ lưu địa điểm")
                 : ui("Lưu địa điểm")
            }
             onClick={(event) => {
                event.stopPropagation();
             void handleToggleFavoriteDestination(
                  destination
              );
              }}
           >
             <svg
            viewBox="0 0 24 24"
                aria-hidden="true"
                >
           <path d="M6 4.75A2.75 2.75 0 0 1 8.75 2h6.5A2.75 2.75 0 0 1 18 4.75v15.19a.75.75 0 0 1-1.19.61L12 17.16l-4.81 3.39A.75.75 0 0 1 6 19.94V4.75Z" />
             </svg>
              </button>
               </div>
                    <button
                      className="destination-detail-button"
                      type="button"
                      onClick={() =>
                        setSelectedDestination(
                          destination
                        )
                      }
                    >{ui("Khám phá địa điểm")}                    </button>

                  </div>
                </article>
              )
            )}
          </section>
        )}
        <div ref={loadMoreRef} className="explore-load-sentinel" aria-live="polite">
          {showingCatalog && catalog.loading && (language === 'vi' ? '\u0110ang t\u1ea3i \u0111\u1ecba \u0111i\u1ec3m?' : 'Loading destinations...')}
        </div>
      </section>
      </ExploreCommunityShell>

      {selectedDestination && !createAtPlace && (
        <div
          className="destination-modal-overlay explore-guide-overlay"
          onMouseDown={() =>
            setSelectedDestination(
              null
            )
          }
        >
          <section
            className="destination-modal explore-guide-dialog"
            role="dialog" aria-modal="true" aria-label={ui("Khám phá điểm đến")}
            onMouseDown={(event) =>
              event.stopPropagation()
            }
          >
           <header className="destination-modal-header">
  <h2 className="destination-header-title">
    {ui("Khám phá điểm đến")}
  </h2>

  <button
    className="destination-modal-close"
    type="button"
    aria-label={ui("Đóng")}
    onClick={() => setSelectedDestination(null)}
  >
    ×
  </button>
</header>

            <div ref={detailBody} className="destination-modal-body">
             <div className="destination-detail-hero verified-hero-container">
  {selectedDestination.imageUrl?<img className="destination-community-hero" src={selectedDestination.imageUrl} alt={selectedDestination.name}/>:<VerifiedPlacePhoto key={selectedDestination.osmPhotoId || selectedDestination.key}
    id={selectedDestination.osmPhotoId} name={selectedDestination.name} latitude={selectedDestination.latitude} longitude={selectedDestination.longitude} hero showCredit={false} onPhoto={collectDetailPhoto} />}

  <div className="destination-hero-caption">
    <h2>
      <TranslatedText text={selectedDestination.name} />
    </h2>

    {selectedDestination.address && (
      <p>
        <CommunityIcon name="pin" />
        <TranslatedText
          text={selectedDestination.address}
        />
      </p>
    )}
  </div>
</div>

<div className="destination-guide-layout">
  <nav className="destination-guide-tabs" aria-label={language==='vi'?'Khám phá điểm đến':'Destination sections'}>
    {([{key:'all',icon:'compass',vi:'Tổng quan',en:'Overview'},{key:'sightseeing',icon:'map',vi:'Tham quan',en:'Attractions'},{key:'food',icon:'ticket',vi:'Ăn uống',en:'Dining'},{key:'lodging',icon:'home',vi:'Lưu trú',en:'Stays'},{key:'posts',icon:'image',vi:'Bài viết cộng đồng',en:'Community posts'}] as const).map(tab=><button type="button" key={tab.key} aria-pressed={guideTab===tab.key} onClick={()=>setGuideTab(tab.key)}><CommunityIcon name={tab.icon}/>{language==='vi'?tab.vi:tab.en}</button>)}
  </nav>
  <aside className="destination-guide-sidebar">
              <div className="destination-detail-information">
              {weatherPlace&&<HomeWeather selectedPlace={weatherPlace}/>}

              <div
                className="destination-modal-statistics"
                style={{
                  display: "flex",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "12px",
                }}
              >
                {selectedDestination.posts.length>0&&<span>
                  📝 {selectedDestination.posts.length} {ui("bài viết")}                </span>}

                {selectedDestination.trips.length>0&&<span>
                  🧳 {selectedDestination.trips.length} {ui("chuyến đi")}                </span>}

                {selectedDestination.totalLikes>0&&<span>
                  <CommunityIcon name="heart"/> {selectedDestination.totalLikes} {ui("lượt thích")}                </span>}

                <button
                  className={
                    isFavoriteDestination(selectedDestination)
                      ? "destination-modal-save-button saved"
                      : "destination-modal-save-button"
                  }
                  type="button"
                  title={
                    isFavoriteDestination(selectedDestination)
                      ? ui("Bỏ lưu địa điểm")
                      : ui("Lưu địa điểm")
                  }
                  aria-label={
                    isFavoriteDestination(selectedDestination)
                      ? ui("Bỏ lưu địa điểm")
                      : ui("Lưu địa điểm")
                  }
                  disabled={Boolean(savingDestinationName)}
                  onClick={() => {
                    void handleToggleFavoriteDestination(
                      selectedDestination
                    );
                  }}
                >
                  <svg
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                    style={{
                      width: "20px",
                      height: "20px",
                      minWidth: "20px",
                      display: "block",
                      fill: isFavoriteDestination(selectedDestination)
                        ? "currentColor"
                        : "none",
                      stroke: "currentColor",
                      strokeWidth: 1.8,
                      strokeLinejoin: "round",
                    }}
                  >
                    <path d="M6 4.75A2.75 2.75 0 0 1 8.75 2h6.5A2.75 2.75 0 0 1 18 4.75v15.19a.75.75 0 0 1-1.19.61L12 17.16l-4.81 3.39A.75.75 0 0 1 6 19.94V4.75Z" />
                  </svg>

                  <span>
                    {savingDestinationName ===
                    selectedDestination.name
                      ? ui("Đang xử lý...")
                      : isFavoriteDestination(selectedDestination)
                        ? ui("Đã lưu địa điểm")
                        : ui("Lưu địa điểm")}
                  </span>
                </button>
              <button type="button" className="destination-create-post-button" onClick={() => setCreateAtPlace(true)}>
                {language === "vi" ? "T\u1ea1o b\u00e0i vi\u1ebft" : "Create post"}
              </button>
              </div>

              <DestinationMap
                destination={
                  selectedDestination.name
                }
                latitude={
                  selectedDestination.latitude
                }
                longitude={
                  selectedDestination.longitude
                }
                address={
                  selectedDestination.address
                }
              />

              </div>
              {selectedDestination.osmPhotoId && <Link className="destination-detail-button" to={`/trips?ai=1&place=${encodeURIComponent(selectedDestination.osmPhotoId)}`}>{language === 'vi' ? 'Th\u00eam v\u00e0o l\u1ecbch tr\u00ecnh' : 'Add to itinerary'}</Link>}
              <Link className="destination-detail-button guide-ai-action" to="/trips?ai=1">{language === "vi" ? "Lên lịch trình AI" : "Plan with AI"}</Link>
              </aside>
              <div className="destination-guide-main" data-tab={guideTab}>

              {weatherPlace ? <DestinationNearby onPhoto={collectDetailPhoto} key={selectedDestination.key} id={selectedDestination.osmPhotoId} active={guideTab} lat={weatherPlace.lat} lon={weatherPlace.lon}/> : <section className="destination-guide-notice"><h3>{language === "vi" ? "Khám phá xung quanh" : "Explore nearby"}</h3><p>{language === "vi" ? "Địa điểm cộng đồng chưa có tọa độ xác minh. Hãy tìm tên và khu vực trong ô tìm kiếm để chọn địa điểm trên bản đồ." : "Search for this place and select a mapped result to explore nearby."}</p><button type="button" className="nearby-retry" onClick={() => { const name = selectedDestination.name; setSelectedDestination(null); setSearchText(name); setActiveFilter("all"); setSubmittedSearch(current => ({text:name, attempt:current.attempt+1})); window.scrollTo({top:0,behavior:"instant"}); }}>{language === "vi" ? "Tìm trên bản đồ" : "Find on map"}</button></section>}

              {selectedDestination.trips
                .length > 0 && (
                <section className="destination-related-section destination-trips">
                  <div className="destination-section-heading">
                    <h3>{ui("Chuyến đi đang tìm bạn đồng hành")}                    </h3>
                  </div>

                  <div className="destination-trip-list">
                    {selectedDestination.trips.map(
                      (trip) => (
                        <article
                          className="destination-trip-item"
                          key={trip._id}
                        >
                          <div>
                            <h4>
                              {<TranslatedText text={trip.title} />}
                            </h4>

                            <p>
                              📅{" "}
                              {formatDate(
                                trip.startDate
                              )}
                              {" – "}
                              {formatDate(
                                trip.endDate
                              )}
                            </p>

                            <p>
                              💰{" "}
                              {formatMoney(
                                trip.budget
                              )}{" "}{ui("đ")}{trip.budget>0&&<PerPerson/>}                            </p>

                            <p>
                              👥{" "}
                              {Math.min(
                                trip.members
                                  .length + 1,
                                trip.maxMembers
                              )}
                              /
                              {
                                trip.maxMembers
                              }{" "}{ui("người")}                            </p>
                          </div>

                          <Link
                            to={`/trips/${trip._id}`}
                          >{ui("Xem chuyến đi")}                          </Link>
                        </article>
                      )
                    )}
                  </div>
                </section>
              )}


              <div role="status">
                {relatedLoading && (language === "vi" ? "\u0110ang t\u1ea3i b\u00e0i vi\u1ebft..." : "Loading posts...")}
                {relatedError && <><p>{language === "vi" ? "Kh\u00f4ng th\u1ec3 t\u1ea3i b\u00e0i vi\u1ebft." : "Unable to load posts."}</p><button type="button" onClick={() => void loadRelatedPosts(relatedCursor)}>{language === "vi" ? "Th\u1eed l\u1ea1i" : "Retry"}</button></>}
                {guideTab === "posts" && relatedHasMore && !relatedError && <button type="button" disabled={relatedLoading} onClick={() => void loadRelatedPosts(relatedCursor)}>{language === "vi" ? "Xem th\u00eam" : "Load more"}</button>}
              </div>
              {selectedDestination.posts
                .length > 0 && (
                <section className="destination-related-section destination-posts">
                  <div className="destination-section-heading">
                    <h3>{ui("Bài viết từ cộng đồng")}                    </h3>
                  </div>

                  <div className="destination-post-list">
                    {selectedDestination.posts.slice(0,guideTab==="posts"?undefined:3).map(
                      (post) => (
                        <article
                          className={"destination-post-item destination-post-preview" + (post.imageUrls.length ? " has-thumbnail" : "")}
                          key={post._id}
                        >
                          <div className="destination-post-author">
                            <div className="destination-post-avatar">
                              {post.author
                                .avatarUrl ? (
                                <img
                                  src={
                                    post.author
                                      .avatarUrl
                                  }
                                  alt={
                                    post.author
                                      .fullName
                                  }
                                />
                              ) : (
                                getFirstLetter(
                                  post.author
                                    .fullName
                                )
                              )}
                            </div>

                            <div>
                              <strong>
                                {
                                  post.author
                                    .fullName
                                }
                              </strong>

                              <span>
                                {formatDate(
                                  post.createdAt
                                )}
                              </span>
                            </div>
                          </div>

                          <p className="destination-post-content">
                            {<TranslatedText text={post.content} preserve={[post.author.fullName]} />}
                          </p>

                          {post.imageUrls[0] && (
                            <img className="destination-post-thumbnail" src={post.imageUrls[0]}
                              alt="" loading="lazy" />
                          )}

                          <div className="destination-post-footer">
                            <span>
                              <CommunityIcon name="heart"/>{" "}
                              {
                                post.likes
                                  .length
                              }
                            </span>

                            <span>
                              <CommunityIcon name="message"/>{" "}
                              {post.commentsCount ||
                                0}
                            </span>

                            <Link
                              to={`/home?post=${post._id}`}
                            >{ui("Xem bài viết")}                            </Link>
                          </div>
                        </article>
                      )
                    )}
                  </div>
                </section>
              )}

              {guideTab === "posts" && selectedDestination.posts.length === 0 && !relatedLoading && !relatedError && (
                <section className="destination-no-activity">
                  <p>{language === "vi" ? "Ch\u01b0a c\u00f3 b\u00e0i vi\u1ebft v\u1ec1 \u0111\u1ecba \u0111i\u1ec3m n\u00e0y. H\u00e3y l\u00e0 ng\u01b0\u1eddi \u0111\u1ea7u ti\u00ean chia s\u1ebb!" : "No posts about this place yet. Be the first to share!"}</p>
                </section>
              )}
              </div>
            </div>
            {detailCredits.length > 0 && <details className="destination-photo-sources">
              <summary>{language === 'vi' ? 'Ngu\u1ed3n \u1ea3nh' : 'Photo sources'}</summary>
              <ul>{detailCredits.map(photo => <li key={photo.imageUrl}>
                <strong>{photo.name}</strong>{' / '}{photo.author}{' / '}
                <a href={photo.sourceUrl} target="_blank" rel="noreferrer">{language === 'vi' ? 'Ngu\u1ed3n' : 'Source'}</a>{' / '}
                {photo.licenseUrl ? <a href={photo.licenseUrl} target="_blank" rel="noreferrer">{photo.license}</a> : photo.license}
              </li>)}</ul>
            </details>}
            </div>
          </section>
        </div>
      )}
      {createAtPlace && selectedDestination && <CreatePostModal initialLocation={selectedDestination.name}
        onClose={() => setCreateAtPlace(false)} onPostCreated={post => {
          setPosts(current => [post, ...current.filter(item => item._id !== post._id)]);
          setSelectedDestination(current => current ? { ...current, posts: [post, ...current.posts.filter(item => item._id !== post._id)] } : current);
          setCreateAtPlace(false);
        }} />}
    </div>
  );
}

export default ExplorePage;
