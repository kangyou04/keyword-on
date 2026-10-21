import { readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';

export async function createFeedback(dataDir, { now = Date.now } = {}) {
  const path = join(dataDir, 'feedback.json');
  let state;
  try { state = JSON.parse(await readFile(path, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; state = { items: [], limits: {} }; }
  let queue = Promise.resolve();
  return {
    list: () => state.items.map(({ client, ...item }) => item),
    async submit(input, address) {
      if (!input || typeof input !== 'object' || !['개선 제안','오류 신고','기타 문의'].includes(input.category) || typeof input.title !== 'string' || !input.title.trim() || input.title.trim().length > 100 || typeof input.message !== 'string' || input.message.trim().length < 5 || input.message.trim().length > 3000) throw Object.assign(new Error('제목 1~100자, 내용 5~3,000자와 문의 유형을 확인해 주세요.'), { status: 400 });
      const task = queue.then(async () => {
        const client = createHash('sha256').update(address || 'unknown').digest('hex');
        const cutoff = now() - 86400000;
        const limits = Object.fromEntries(Object.entries(state.limits).map(([key, times]) => [key, times.filter(time => time > cutoff)]).filter(([, times]) => times.length));
        const times = limits[client] || [];
        if (times.length >= 10 || times.some(time => time > now() - 60000)) throw Object.assign(new Error('접수는 1분에 1건, 하루 10건까지 가능합니다.'), { status: 429 });
        if (state.items.length >= 1000) throw Object.assign(new Error('현재 접수함이 가득 찼습니다. 비즈니스 이메일로 문의해 주세요.'), { status: 503 });
        const item = { id: randomBytes(12).toString('hex'), category: input.category, title: input.title.trim(), message: input.message.trim(), createdAt: new Date(now()).toISOString(), client };
        limits[client] = [...times, now()];
        const next = { items: [item, ...state.items], limits };
        await writeFile(path + '.tmp', JSON.stringify(next), { mode: 0o600 }); await rename(path + '.tmp', path); state = next;
        return { id: item.id, message: '비공개로 접수했습니다. 관리자만 내용을 확인할 수 있습니다.' };
      });
      queue = task.catch(() => {}); return task;
    }
  };
}
