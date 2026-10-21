import { segments, imageUsageStatuses } from './domain.mjs';

export class InputError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const text = (maxLength = 200) => ({ type: 'string', minLength: 1, maxLength });
const optionalText = { type: ['string', 'null'], maxLength: 200 };
const tags = { type: 'array', items: text(80), maxItems: 12 };
const object = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });

// Deliberately limited JSON Schema vocabulary: only the keywords used below.
// A schema containing unsupported keywords fails instead of silently skipping them.
export function validateSchema(schema, value, path = '입력') {
  const supported = new Set(['type', 'enum', 'minLength', 'maxLength', 'minimum', 'maximum', 'minItems', 'maxItems', 'items', 'properties', 'required', 'additionalProperties']);
  for (const key of Object.keys(schema)) if (!supported.has(key)) throw new Error(`Unsupported schema keyword: ${key}`);
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  const matches = type => type === 'null' ? value === null
    : type === 'object' ? value !== null && typeof value === 'object' && !Array.isArray(value)
      : type === 'array' ? Array.isArray(value)
        : type === 'integer' ? Number.isSafeInteger(value)
          : type === 'number' ? typeof value === 'number' && Number.isFinite(value)
            : typeof value === type;
  if (!types.some(matches)) throw new InputError(`${path}: ${types.join('/')} 형식이어야 합니다.`);
  if (schema.enum && !schema.enum.includes(value)) throw new InputError(`${path}: 허용되지 않은 값입니다.`);
  if (value === null) return value;
  if (typeof value === 'string') {
    if (schema.minLength && value.trim().length < schema.minLength) throw new InputError(`${path}: 필수 값입니다.`);
    if (schema.maxLength && value.length > schema.maxLength) throw new InputError(`${path}: 최대 ${schema.maxLength}자입니다.`);
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) throw new InputError(`${path}: 최소 ${schema.minimum}입니다.`);
    if (schema.maximum !== undefined && value > schema.maximum) throw new InputError(`${path}: 최대 ${schema.maximum}입니다.`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems && value.length < schema.minItems) throw new InputError(`${path}: 항목이 필요합니다.`);
    if (schema.maxItems && value.length > schema.maxItems) throw new InputError(`${path}: 최대 ${schema.maxItems}개입니다.`);
    value.forEach((item, i) => validateSchema(schema.items, item, `${path}[${i}]`));
  } else if (typeof value === 'object') {
    for (const key of schema.required ?? []) if (!Object.hasOwn(value, key)) throw new InputError(`${path}.${key}: 필수 값입니다.`);
    for (const [key, item] of Object.entries(value)) {
      if (!Object.hasOwn(schema.properties ?? {}, key)) {
        if (schema.additionalProperties === false) throw new InputError(`${path}.${key}: 허용되지 않은 필드입니다.`);
      } else validateSchema(schema.properties[key], item, `${path}.${key}`);
    }
  }
  return value;
}

export function publicUrl(value, field) {
  let url;
  try { url = new URL(value); } catch { throw new InputError(`${field}: 올바른 URL이 필요합니다.`); }
  const host = url.hostname.toLowerCase();
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
    !host.includes('.') || host.endsWith('.local') || host.endsWith('.localhost') ||
    /^(localhost|0\.|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || host.includes(':')) {
    throw new InputError(`${field}: 인증정보 없는 공개 HTTP(S) URL만 허용합니다.`);
  }
  return url.href;
}

export function timestamp(value, field) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new InputError(`${field}: timezone을 포함한 ISO 날짜가 필요합니다.`);
  }
  calendarDate(value.slice(0, 10), field);
  if (Date.parse(value) > Date.now() + 300000) throw new InputError(`${field}: 미래 시각은 허용하지 않습니다.`);
  return new Date(value).toISOString();
}

export const trendSchema = object({
  keyword: text(120), segment: { type: 'string', enum: segments }, source: text(),
  source_url: text(2000), observed_at: text(100),
  status: { type: 'string', enum: ['CANDIDATE', 'SAVED', 'IGNORED'] }, notes: { type: 'string', maxLength: 2000 },
  kind: { type: 'string', enum: ['PRODUCT', 'CONTEXT'] },
  season: { type: ['string', 'null'], enum: ['SPRING', 'SUMMER', 'AUTUMN', 'WINTER', null] },
  situation: { type: ['string', 'null'], maxLength: 120 }, watch: { type: 'boolean' },
}, ['keyword', 'segment', 'source', 'source_url', 'observed_at', 'status', 'notes']);
export function validateTrend(input) {
  validateSchema(trendSchema, input);
  return { kind: 'PRODUCT', season: null, situation: null, watch: false, ...input, keyword: input.keyword.trim(), source: input.source.trim(),
    source_url: publicUrl(input.source_url, 'source_url'), observed_at: timestamp(input.observed_at, 'observed_at') };
}

export const signalTypes = ['SEARCH_SIGNAL', 'SHOPPING_SIGNAL', 'HISTORICAL_SIGNAL', 'SEASONAL_SIGNAL', 'PRODUCT_SIGNAL', 'WEATHER_SIGNAL', 'SOCIAL_SIGNAL', 'OWN_PERFORMANCE_SIGNAL'];
export const opportunitySignals = ['CURRENT_SEARCH_SIGNAL', 'CURRENT_SHOPPING_SIGNAL', 'YOY_SIGNAL', 'MULTI_YEAR_SEASONAL_SIGNAL', 'EARLY_OPPORTUNITY_SIGNAL', 'PRODUCT_AVAILABILITY', 'PRODUCT_QUALITY', 'WEATHER_FIT', 'TARGET_FIT', 'CONTENT_POTENTIAL', 'OWN_INSTAGRAM_PERFORMANCE', 'REPEAT_OPPORTUNITY'];
export const snapshotSchema = object({
  signal: { type: 'string', enum: signalTypes }, metric: text(100),
  unit: { type: 'string', enum: ['INDEX_0_100', 'COUNT', 'PERCENT', 'CELSIUS'] },
  provider: text(), api_version: { type: ['string', 'null'], maxLength: 100 },
  retrieved_at: text(100), source_period: object({ start: text(10), end: text(10) }),
  source_identifier: text(2000), raw_snapshot_reference: text(2000),
  normalization_scope: text(200), region: { type: ['string', 'null'], maxLength: 200 },
  points: { type: 'array', minItems: 1, maxItems: 2000, items: object({ date: text(10), value: { type: 'number', minimum: -60, maximum: Number.MAX_SAFE_INTEGER } }) },
  collection: object({ mode: { type: 'string', enum: ['OFFICIAL_API'] }, segment: { type: 'string', enum: segments }, role: { type: 'string', enum: ['BASELINE', 'CURRENT', 'YOY', 'MULTI_YEAR'] }, years_ago: { type: 'integer', minimum: 0, maximum: 3 }, as_of: text(10) }),
}, ['signal', 'metric', 'unit', 'provider', 'api_version', 'retrieved_at', 'source_period', 'source_identifier', 'raw_snapshot_reference', 'normalization_scope', 'region', 'points']);
export function calendarDate(value, field) {
  const parsed = new Date(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw new InputError(`${field}: 올바른 YYYY-MM-DD 날짜가 필요합니다.`);
  return value;
}
export function validateSnapshot(input) {
  validateSchema(snapshotSchema, input, 'Signal');
  const start = calendarDate(input.source_period.start, 'source_period.start');
  const end = calendarDate(input.source_period.end, 'source_period.end');
  if (start > end) throw new InputError('Signal 기간의 시작과 끝을 확인하세요.');
  const retrieved = timestamp(input.retrieved_at, 'retrieved_at');
  if (input.collection) {
    calendarDate(input.collection.as_of, 'collection.as_of');
    if (input.collection.as_of > retrieved.slice(0, 10)) throw new InputError('수집 기준일이 미래입니다.');
  }
  const dates = new Set();
  for (const point of input.points) {
    calendarDate(point.date, 'point.date');
    if (point.date < start || point.date > end || point.date > retrieved.slice(0, 10)) throw new InputError('Signal 관측 날짜가 출처 기간 또는 수집 시각을 벗어났습니다.');
    if (dates.has(point.date)) throw new InputError('Signal 안에 중복 날짜가 있습니다.');
    dates.add(point.date);
    if (['INDEX_0_100', 'PERCENT'].includes(input.unit) && (point.value < 0 || point.value > 100)) throw new InputError('지수/비율은 0~100이어야 합니다.');
    if (input.unit === 'COUNT' && (!Number.isSafeInteger(point.value) || point.value < 0)) throw new InputError('COUNT는 0 이상의 정수여야 합니다.');
    if (input.unit === 'CELSIUS' && point.value > 60) throw new InputError('기온은 -60~60 범위여야 합니다.');
  }
  if (input.signal === 'WEATHER_SIGNAL' && !input.region?.trim()) throw new InputError('날씨 Signal에는 지역이 필요합니다.');
  if (input.unit === 'CELSIUS' && input.signal !== 'WEATHER_SIGNAL') throw new InputError('기온 단위는 날씨 Signal에만 사용합니다.');
  return { ...input, retrieved_at: retrieved, points: [...input.points].sort((a, b) => a.date.localeCompare(b.date)) };
}

export const intelligenceSettingsSchema = object({
  historical_window_days: { type: 'integer', minimum: 14, maximum: 21 },
  min_coverage: { type: 'number', minimum: 0.5, maximum: 1 },
  timezone: text(80),
  weights: object(Object.fromEntries(opportunitySignals.map(key => [key, { type: 'integer', minimum: 0, maximum: 100 }]))),
});
export function validateIntelligenceSettings(input) {
  validateSchema(intelligenceSettingsSchema, input);
  try { new Intl.DateTimeFormat('en', { timeZone: input.timezone }).format(); } catch { throw new InputError('유효한 IANA timezone이 필요합니다.'); }
  if (!Object.values(input.weights).some(v => v > 0)) throw new InputError('점수 가중치는 최소 하나가 0보다 커야 합니다.');
  return input;
}

const price = { type: ['integer', 'null'], minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
export const productSchema = object({
  name: text(300), shop_name: text(), shop_website: text(2000),
  category: text(100), gender: { type: 'string', enum: ['MEN', 'WOMEN', 'UNISEX'] },
  regular_price: price, sale_price: price, currency: { type: 'string', enum: ['KRW', 'USD', 'EUR', 'JPY', 'GBP', 'CNY'] },
  product_url: text(2000), original_url: text(2000), affiliate_url: { type: ['string', 'null'], maxLength: 2000 },
  campaign_url: { type: ['string', 'null'], maxLength: 2000 }, main_image: text(2000),
  additional_images: { type: 'array', items: text(2000), maxItems: 20 },
  brand: optionalText, color: optionalText, season: tags, style: tags, occasion: tags,
  target_age: tags, temperature_range: { type: ['object', 'null'], properties: { min: { type: 'number', minimum: -60, maximum: 60 }, max: { type: 'number', minimum: -60, maximum: 60 } }, required: ['min', 'max'], additionalProperties: false },
  source: object({ provider: text(), record_id: text(), url: text(2000), access_method: { type: 'string', enum: ['OFFICIAL_API', 'AFFILIATE_API', 'PRODUCT_FEED', 'MANUAL_ENTRY'] } }),
  source_updated_at: { type: ['string', 'null'], maxLength: 100 }, last_checked: text(100),
  image_usage_status: { type: 'string', enum: imageUsageStatuses },
  image_usage_evidence: { type: ['string', 'null'], maxLength: 2000 }, active: { type: 'boolean' },
  size_availability: { type: 'array', items: text(80), maxItems: 100 },
  stock_status: optionalText, reviews: { type: ['integer', 'null'], minimum: 0 },
  rating: { type: ['number', 'null'], minimum: 0, maximum: 5 },
}, ['name', 'shop_name', 'shop_website', 'category', 'gender', 'regular_price', 'sale_price', 'currency', 'product_url', 'main_image', 'source', 'last_checked', 'image_usage_status', 'active']);

export function validateProduct(input) {
  validateSchema(productSchema, input);
  const product = { original_url: input.product_url, affiliate_url: null, campaign_url: null,
    additional_images: [], brand: null, color: null, season: [], style: [], occasion: [], target_age: [],
    temperature_range: null, source_updated_at: null, image_usage_evidence: null,
    size_availability: [], stock_status: null, reviews: null, rating: null, ...input };
  if (product.regular_price === null && product.sale_price === null) throw new InputError('상품 가격이 최소 하나 필요합니다.');
  for (const field of ['product_url', 'original_url', 'shop_website', 'main_image']) product[field] = publicUrl(product[field], field);
  for (const field of ['affiliate_url', 'campaign_url']) if (product[field] !== null) product[field] = publicUrl(product[field], field);
  if (product.original_url !== product.product_url) throw new InputError('original_url과 product_url은 같아야 합니다.');
  product.additional_images = product.additional_images.map(url => publicUrl(url, 'additional_images'));
  product.source = { ...product.source, url: publicUrl(product.source.url, 'source.url') };
  product.last_checked = timestamp(product.last_checked, 'last_checked');
  if (product.source_updated_at !== null) product.source_updated_at = timestamp(product.source_updated_at, 'source_updated_at');
  if (product.temperature_range && product.temperature_range.min > product.temperature_range.max) throw new InputError('temperature_range: 최솟값이 최댓값보다 큽니다.');
  if (['APPROVED', 'AFFILIATE_ALLOWED', 'BRAND_PROVIDED'].includes(product.image_usage_status) && !product.image_usage_evidence?.trim()) throw new InputError('승인된 이미지 사용권에는 근거가 필요합니다.');
  product.name = product.name.trim(); product.shop_name = product.shop_name.trim();
  return product;
}

export const analysisSchema = object({
  gender: { type: ['string', 'null'], enum: ['MEN', 'WOMEN', 'UNISEX', null] },
  category: optionalText, color: optionalText, season: tags, style: tags, occasion: tags,
  target_age: { type: 'array', items: { type: 'string', enum: ['30S', '40S'] }, maxItems: 2 },
  temperature_range: productSchema.properties.temperature_range,
});
export function validateAnalysis(value) {
  validateSchema(analysisSchema, value, '분석');
  if (value.temperature_range && value.temperature_range.min > value.temperature_range.max) throw new InputError('분석: 온도 범위가 잘못되었습니다.');
  return value;
}
