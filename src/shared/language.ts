const URL_OR_EMAIL_RE = /^(https?:\/\/\S+|www\.\S+|[\w.+-]+@[\w-]+\.[\w.-]+)$/i;
const PURE_NUMERIC_OR_SYMBOL_RE = /^[\d\s.,:;!?@#$%^&*()\-_+=[\]{}<>|\\/"'~`·—–…•※€£¥$%°±×÷]+$/;
const CJK_CHAR_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;
const JAPANESE_KANA_RE = /[\u3040-\u30ff]/g;
const HANGUL_RE = /[\uac00-\ud7af]/g;
const ASCII_LETTER_RE = /[A-Za-z]/g;

/**
 * Determines whether a text snippet should be skipped from translation
 * (empty, pure numbers/symbols, URLs, or already matching target language script).
 */
export function shouldSkipTranslation(rawText: string, targetLang: string): boolean {
  const text = rawText.replace(/\s+/g, ' ').trim();
  if (text.length < 2) return true;
  if (URL_OR_EMAIL_RE.test(text)) return true;
  if (PURE_NUMERIC_OR_SYMBOL_RE.test(text)) return true;

  const lettersOnly = text.replace(/[\s\d.,:;!?@#$%^&*()\-_+=[\]{}<>|\\/"'~`·—–…•※€£¥$%°±×÷]/g, '');
  if (lettersOnly.length < 2) return true;

  const totalLen = lettersOnly.length;
  const cjkCount = (text.match(CJK_CHAR_RE) || []).length;
  const kanaCount = (text.match(JAPANESE_KANA_RE) || []).length;
  const hangulCount = (text.match(HANGUL_RE) || []).length;
  const asciiCount = (text.match(ASCII_LETTER_RE) || []).length;

  const lang = targetLang.toLowerCase();
  if (lang.startsWith('zh')) {
    const nonCjkSentenceLetters = asciiCount;
    // Already Chinese unless it contains a substantial foreign sentence (e.g. mixed comment)
    if (cjkCount / totalLen > 0.45 && kanaCount === 0 && hangulCount === 0 && nonCjkSentenceLetters < 30) {
      return true;
    }
  } else if (lang.startsWith('ja')) {
    if ((cjkCount + kanaCount) / totalLen > 0.5 && kanaCount > 0 && asciiCount < 30) {
      return true;
    }
  } else if (lang.startsWith('ko')) {
    if (hangulCount / totalLen > 0.45 && asciiCount < 30) {
      return true;
    }
  } else if (lang.startsWith('en')) {
    if (asciiCount / totalLen > 0.85 && cjkCount === 0 && kanaCount === 0 && hangulCount === 0) {
      return true;
    }
  }

  return false;
}
