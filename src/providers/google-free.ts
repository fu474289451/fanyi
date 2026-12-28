const GOOGLE_ENDPOINT = 'https://translate.googleapis.com/translate_a/single';
const MAX_BATCH_ITEMS = 10;
const MAX_BATCH_CHARS = 3500;
const MAX_CONCURRENCY = 3;

function normalizeGoogleTargetLang(targetLang: string): string {
  const lower = targetLang.toLowerCase();
  if (lower === 'zh-cn' || lower === 'zh-hans' || lower === 'zh') return 'zh-CN';
  if (lower === 'zh-tw' || lower === 'zh-hk' || lower === 'zh-hant') return 'zh-TW';
  return targetLang;
}

function parseGoogleResponse(data: unknown): string {
  if (!Array.isArray(data) || !Array.isArray(data[0])) {
    throw new Error('Google 翻译返回格式异常');
  }
  const chunks: string[] = [];
  for (const part of data[0]) {
    if (Array.isArray(part) && typeof part[0] === 'string') {
      chunks.push(part[0]);
    }
  }
  return chunks.join('');
}

async function fetchWithRetry(url: string, body: string, retries = 2): Promise<string> {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        },
        body,
        signal: controller.signal,
      });

      if (resp.ok) {
        const json: unknown = await resp.json();
        return parseGoogleResponse(json);
      }

      if (resp.status === 429 || resp.status >= 500) {
        lastError = new Error(`Google 翻译请求受限 (${resp.status})`);
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt)));
          continue;
        }
      } else {
        throw new Error(`Google 翻译请求失败 (${resp.status})`);
      }
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt)));
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError ?? new Error('Google 翻译请求失败');
}

async function translateSingleGoogle(text: string, targetLang: string): Promise<string> {
  if (!text.trim()) return text;
  const tl = normalizeGoogleTargetLang(targetLang);
  const url = `${GOOGLE_ENDPOINT}?client=gtx&sl=auto&tl=${encodeURIComponent(tl)}&dt=t`;
  const body = `q=${encodeURIComponent(text)}`;
  return (await fetchWithRetry(url, body)).trim();
}

async function runWithConcurrency<T>(
  tasks: Array<() => Promise<T>>,
  limit: number,
): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let nextIdx = 0;

  async function worker() {
    while (nextIdx < tasks.length) {
      const current = nextIdx++;
      results[current] = await tasks[current]();
    }
  }

  const workers = Array.from({ length: Math.min(limit, tasks.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

async function translateBatchChunk(texts: string[], targetLang: string): Promise<string[]> {
  if (texts.length === 0) return [];
  if (texts.length === 1) {
    return [await translateSingleGoogle(texts[0], targetLang)];
  }

  // Unique token unlikely to be rewritten by Google Translate
  const separator = '\n\n[[QY9X7]]\n\n';
  const separatorRegex = /\s*\[\[\s*QY9X7\s*\]\]\s*/i;
  const joined = texts.join(separator);

  const tl = normalizeGoogleTargetLang(targetLang);
  const url = `${GOOGLE_ENDPOINT}?client=gtx&sl=auto&tl=${encodeURIComponent(tl)}&dt=t`;

  try {
    const translatedJoined = await fetchWithRetry(url, `q=${encodeURIComponent(joined)}`);
    const parts = translatedJoined.split(separatorRegex);
    if (parts.length === texts.length) {
      return parts.map((p) => p.trim());
    }
  } catch {
    // Fall through to individual calls below
  }

  // Safe fallback if separator was altered or batch failed
  return runWithConcurrency(
    texts.map((text) => () => translateSingleGoogle(text, targetLang)),
    MAX_CONCURRENCY,
  );
}

export async function translateWithGoogleFree(texts: string[], targetLang: string): Promise<string[]> {
  if (texts.length === 0) return [];

  // Partition into bounded chunks
  const chunks: string[][] = [];
  let current: string[] = [];
  let currentLen = 0;

  for (const text of texts) {
    const len = text.length + 18;
    if (current.length >= MAX_BATCH_ITEMS || (current.length > 0 && currentLen + len > MAX_BATCH_CHARS)) {
      chunks.push(current);
      current = [];
      currentLen = 0;
    }
    current.push(text);
    currentLen += len;
  }
  if (current.length > 0) chunks.push(current);

  const chunkResults = await runWithConcurrency(
    chunks.map((chunk) => () => translateBatchChunk(chunk, targetLang)),
    MAX_CONCURRENCY,
  );

  return chunkResults.flat();
}
