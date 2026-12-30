import type { Attachment, ParsedMail } from 'mailparser';

const CID_RE = /cid:([^"'\s)>]+)/gi;

/** Normalizes a Content-ID header (`<logo@x>`) or a `cid:` reference (possibly percent-encoded). */
function normalizeCid(cid: string): string {
  let value = cid;
  try {
    value = decodeURIComponent(cid);
  } catch {
    // not percent-encoded; keep the raw value
  }
  return value.replace(/^<|>$/g, '').toLowerCase();
}

/**
 * Which attachments (by index) are embedded in the HTML body. Mail clients also give ordinary
 * files a Content-ID, so an attachment only counts as inline when the HTML really refers to it;
 * otherwise it would be hidden from the reader altogether.
 */
export function inlineAttachments(parsed: Pick<ParsedMail, 'html'> & { attachments: Attachment[] }): Set<number> {
  const referenced = new Set(
    typeof parsed.html === 'string' ? Array.from(parsed.html.matchAll(CID_RE), (m) => normalizeCid(m[1]!)) : [],
  );
  const inline = new Set<number>();
  parsed.attachments.forEach((att, index) => {
    if (att.related && att.contentId && referenced.has(normalizeCid(att.contentId))) inline.add(index);
  });
  return inline;
}

/** Replaces `cid:` references with URLs, leaving unknown ones untouched. */
export function rewriteCidLinks(html: string, attachments: Attachment[], url: (index: number) => string): string {
  const byCid = new Map<string, number>();
  attachments.forEach((att, index) => {
    if (att.contentId) byCid.set(normalizeCid(att.contentId), index);
  });
  return html.replace(CID_RE, (match, cid: string) => {
    const index = byCid.get(normalizeCid(cid));
    return index === undefined ? match : url(index);
  });
}
