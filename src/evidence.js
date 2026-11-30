export const groundingInstruction = '\nFor factual claims supported by the supplied notes, append a final line starting EVIDENCE: followed by a JSON array of {"claim":"exact phrase in your answer","quote":"exact supporting passage from the user notes"}. If the notes are insufficient, say so. Use an empty array when there are no supported claims.';

export function readEvidence(raw, sources) {
  const match = /^EVIDENCE:\s*/m.exec(raw);
  if (!match) return { text: raw, evidence: [] };
  const text = raw.slice(0, match.index).trimEnd();
  const evidence = [];
  try {
    const citations = JSON.parse(raw.slice(match.index + match[0].length));
    for (const citation of citations) {
      if (!citation || typeof citation.claim !== "string" || !citation.claim.trim() ||
          !text.includes(citation.claim) || typeof citation.quote !== "string" || citation.quote.trim().length < 8) continue;
      const sourceText = sources.find(source => source.includes(citation.quote));
      if (sourceText) evidence.push({ claim: citation.claim, sourceQuote: citation.quote, sourceText });
    }
  } catch { /* Incomplete citations must never appear as verified passages. */ }
  return { text, evidence };
}
