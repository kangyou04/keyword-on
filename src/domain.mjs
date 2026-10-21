export const segments = ['MEN_30S', 'MEN_40S', 'WOMEN_30S', 'WOMEN_40S'];
export const contentStatuses = ['DISCOVERED', 'ANALYZED', 'DRAFT', 'GENERATING', 'RENDERED', 'READY_FOR_REVIEW', 'APPROVED', 'REJECTED', 'SCHEDULED', 'PUBLISHING', 'PUBLISHED', 'FAILED', 'BLOCKED'];
export const jobStatuses = ['PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'RETRYING', 'CANCELLED'];
export const contentTypes = ['DAILY_LOOK', 'MIX_LOOK', 'ONE_SHOP_LOOK', 'COUPLE_LOOK', 'PRICE_LOOK', 'DATE_LOOK', 'OFFICE_LOOK', 'WEEKEND_LOOK', 'TRAVEL_LOOK', 'STYLE_VOTE', 'VOTE_RESULT'];
export const imageUsageStatuses = ['UNKNOWN', 'PERMISSION_REQUESTED', 'APPROVED', 'AFFILIATE_ALLOWED', 'BRAND_PROVIDED', 'REJECTED'];
const allowedImages = new Set(['APPROVED', 'AFFILIATE_ALLOWED', 'BRAND_PROVIDED']);

// All amounts are integer minor units supplied by a source, never LLM values.
export function effectivePrice(product) {
  for (const value of [product.regular_price, product.sale_price]) {
    if (value !== null && value !== undefined && (!Number.isSafeInteger(value) || value < 0)) {
      throw new Error('INVALID_PRICE');
    }
  }
  const price = product.sale_price ?? product.regular_price;
  if (price === null || price === undefined) throw new Error('MISSING_PRICE');
  return price;
}

export function calculateTotal(products) {
  if (!Array.isArray(products) || products.length === 0) throw new Error('EMPTY_LOOK');
  const currency = products[0].currency;
  if (!/^[A-Z]{3}$/.test(currency ?? '')) throw new Error('INVALID_CURRENCY');
  let amount = 0;
  for (const product of products) {
    if (product.currency !== currency) throw new Error('MIXED_CURRENCY');
    amount += effectivePrice(product);
    if (!Number.isSafeInteger(amount)) throw new Error('PRICE_OVERFLOW');
  }
  return { amount, currency };
}

function isWebUrl(value) {
  try { return ['https:', 'http:'].includes(new URL(value).protocol); }
  catch { return false; }
}

// Pure preflight only. External URL/image checks must be supplied by trusted jobs.
// This result does not grant permission to call a publishing API.
export function validatePublish(content, products, shops) {
  const errors = [];
  if (!contentTypes.includes(content.content_type)) errors.push('INVALID_CONTENT_TYPE');
  if (!['MEN', 'WOMEN', 'COUPLE'].includes(content.content_gender)) errors.push('INVALID_CONTENT_GENDER');
  if (!['MEN', 'WOMEN', 'EVERYONE'].includes(content.feedback_target)) errors.push('INVALID_FEEDBACK_TARGET');
  const ctaTypes = ['WOMEN_VOTE', 'MEN_VOTE', 'EVERYONE_VOTE', 'SAME_GENDER', 'SAVE', 'SHARE', 'SHOP', 'COMMENT'];
  if (!ctaTypes.includes(content.cta?.type) || !content.cta?.text?.trim()) errors.push('INVALID_CTA');
  const voteTargets = { WOMEN_VOTE: 'WOMEN', MEN_VOTE: 'MEN', EVERYONE_VOTE: 'EVERYONE' };
  if (voteTargets[content.cta?.type] && voteTargets[content.cta.type] !== content.feedback_target) errors.push('CTA_TARGET_MISMATCH');
  if (!content.caption?.trim()) errors.push('MISSING_CAPTION');
  if (content.review?.status !== 'APPROVED' || !content.review?.reviewer_id || content.review?.revision !== content.revision) errors.push('HUMAN_REVIEW_REQUIRED');
  if (content.validation?.duplicate_checked !== true || content.validation?.duplicate !== false) errors.push('DUPLICATE_CHECK_REQUIRED');
  if (content.render?.status !== 'COMPLETED' || content.render?.width !== 1080 || content.render?.height !== 1350 || content.render?.revision !== content.revision) errors.push('RENDER_REQUIRED');
  if (!Number.isSafeInteger(content.revision) || content.revision < 1) errors.push('INVALID_REVISION');
  if (content.validation?.media_requirements_checked !== true || content.validation?.revision !== content.revision) errors.push('MEDIA_VALIDATION_REQUIRED');
  const ids = content.product_ids;
  const selected = [];
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length) errors.push('INVALID_PRODUCT_REFERENCES');
  else for (const id of ids) {
    const product = products.find(p => p.id === id);
    if (!product) { errors.push(`PRODUCT_MISSING:${id}`); continue; }
    selected.push(product);
    if (product.active !== true) errors.push(`PRODUCT_INACTIVE:${id}`);
    if (!shops.some(shop => shop.id === product.shop_id)) errors.push(`SHOP_MISSING:${id}`);
    if (!product.source?.provider || !product.source?.record_id || !product.last_checked) errors.push(`SOURCE_MISSING:${id}`);
    if (!isWebUrl(product.product_url) || product.verification?.url_valid !== true) errors.push(`URL_UNVERIFIED:${id}`);
    if (!isWebUrl(product.main_image) || product.verification?.image_exists !== true || product.verification?.image_product_id !== id) errors.push(`IMAGE_UNVERIFIED:${id}`);
    if (!allowedImages.has(product.image_usage_status)) errors.push(`IMAGE_USAGE_BLOCKED:${id}`);
  }
  try {
    const total = calculateTotal(selected);
    if (content.total_price?.amount !== total.amount || content.total_price?.currency !== total.currency) errors.push('TOTAL_MISMATCH');
  } catch (error) { errors.push(error.message); }
  return { status: errors.length ? 'PUBLISH_BLOCKED' : 'PREFLIGHT_PASSED', errors };
}
