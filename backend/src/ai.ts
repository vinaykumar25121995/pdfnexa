export interface AiAnalysisResult {
  mode: 'offline-local-nlp';
  answer: string;
  extracted: {
    emails: string[];
    phones: string[];
    urls: string[];
    amounts: string[];
    dates: string[];
  };
}

export function extractStructuredEntities(text: string) {
  const emails = Array.from(new Set(text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || []));
  const phones = Array.from(new Set(text.match(/(?:\+?\d[\d\s\-()]{7,15}\d)/g) || [])).map((p) => p.trim());
  const urls = Array.from(new Set(text.match(/(?:https?:\/\/|www\.)[^\s,;)]+/gi) || []));
  const amounts = Array.from(new Set(text.match(/(?:\$|₹|€|£|INR|USD)\s?\d[\d,]*(?:\.\d{1,2})?/gi) || []));
  const dates = Array.from(new Set(text.match(/\b(?:\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{2,4})\b/gi) || []));
  return { emails, phones, urls, amounts, dates };
}

function runOfflineHeuristic(text: string, question: string, task: string): string {
  const cleanText = (text || '').trim();
  if (!cleanText) return 'No readable text found in the document yet. Try running OCR first.';

  const sentences = cleanText
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .filter((s) => s.trim().length > 10);
  const entities = extractStructuredEntities(cleanText);

  if (task === 'contacts') {
    return [
      '**Extracted Contacts (Offline Engine)**',
      `- Emails: ${entities.emails.length ? entities.emails.join(', ') : 'None detected'}`,
      `- Phones: ${entities.phones.length ? entities.phones.join(', ') : 'None detected'}`,
      `- Links: ${entities.urls.length ? entities.urls.join(', ') : 'None detected'}`,
    ].join('\n');
  }

  if (task === 'invoices') {
    return [
      '**Invoice / Financial Highlights (Offline Engine)**',
      `- Monetary Amounts: ${entities.amounts.length ? entities.amounts.join(', ') : 'None detected'}`,
      `- Dates: ${entities.dates.length ? entities.dates.join(', ') : 'None detected'}`,
      `- Vendor / Contact Emails: ${entities.emails.join(', ') || 'N/A'}`,
    ].join('\n');
  }

  if (task === 'summary' || !question) {
    const top = sentences.slice(0, 5);
    return [
      '**Document Summary (Offline Heuristic Engine)**',
      top.length ? top.map((s) => `• ${s}`).join('\n') : cleanText.slice(0, 500),
      entities.emails.length || entities.amounts.length
        ? `\nKey Entities — Emails: ${entities.emails.join(', ') || 'none'} | Amounts: ${entities.amounts.join(', ') || 'none'}`
        : '',
    ].join('\n');
  }

  // Keyword relevance scoring for Q&A
  const words = question
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length > 2);
  const scored = sentences
    .map((s) => {
      const lower = s.toLowerCase();
      const score = words.reduce((acc, w) => acc + (lower.includes(w) ? 1 : 0), 0);
      return { s, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  if (scored.length === 0) {
    return `Relevant excerpt from document:\n${sentences.slice(0, 3).join(' ') || cleanText.slice(0, 400)}`;
  }
  return scored.map((x) => `• ${x.s}`).join('\n');
}

export async function analyzeDocumentText(text: string, question = '', task = 'qa'): Promise<AiAnalysisResult> {
  const extracted = extractStructuredEntities(text || '');
  return {
    mode: 'offline-local-nlp',
    answer: runOfflineHeuristic(text, question, task),
    extracted,
  };
}
