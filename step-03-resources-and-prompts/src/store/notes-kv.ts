import { z } from "zod";

export const NOTE_CATEGORIES = ["call", "follow_up", "pricing", "general"] as const;
export type NoteCategory = (typeof NOTE_CATEGORIES)[number];

export const noteCategorySchema = z.enum(NOTE_CATEGORIES);

export const noteIdSchema = z
  .string()
  .trim()
  .min(1, "Note ID must not be empty.")
  .max(64, "Note ID must be 64 characters or fewer.")
  .regex(
    /^note_[a-zA-Z0-9_-]+$/,
    "Note ID must start with 'note_' (for example, 'note_a1b2c3d4e5f6'). Call list_notes to find valid note IDs.",
  );

export const noteRecordSchema = z.object({
  id: z.string(),
  account: z.string(),
  title: z.string(),
  category: noteCategorySchema,
  body: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type NoteRecord = z.infer<typeof noteRecordSchema>;

export const noteSummarySchema = z.object({
  id: z.string(),
  account: z.string(),
  title: z.string(),
  category: noteCategorySchema,
  snippet: z.string(),
  updatedAt: z.string(),
});

export type NoteSummary = z.infer<typeof noteSummarySchema>;

export interface CreateNoteInput {
  account: string;
  title: string;
  body: string;
  category: NoteCategory;
}

export interface ListNotesOptions {
  category?: NoteCategory;
  account?: string;
  limit: number;
  cursor?: string;
}

export interface ListNotesResult {
  notes: NoteSummary[];
  returnedCount: number;
  hasMore: boolean;
  nextCursor: string | null;
}

const KEY_PREFIX = "note:";
const MAX_SNIPPET_LENGTH = 120;

function keyFor(id: string): string {
  return `${KEY_PREFIX}${id}`;
}

function makeSnippet(body: string): string {
  const singleLine = body.replace(/\s+/g, " ").trim();
  if (singleLine.length <= MAX_SNIPPET_LENGTH) {
    return singleLine;
  }
  return `${singleLine.slice(0, MAX_SNIPPET_LENGTH - 3)}...`;
}

function toSummary(record: NoteRecord): NoteSummary {
  return {
    id: record.id,
    account: record.account,
    title: record.title,
    category: record.category,
    snippet: makeSnippet(record.body),
    updatedAt: record.updatedAt,
  };
}

function matchesFilters(
  summary: NoteSummary,
  category?: NoteCategory,
  accountQuery?: string,
): boolean {
  if (category && summary.category !== category) {
    return false;
  }
  if (
    accountQuery &&
    !summary.account.toLowerCase().includes(accountQuery.toLowerCase())
  ) {
    return false;
  }
  return true;
}

export async function createNote(
  kv: KVNamespace,
  input: CreateNoteInput,
): Promise<NoteRecord> {
  const id = `note_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const now = new Date().toISOString();

  const record: NoteRecord = {
    id,
    account: input.account,
    title: input.title,
    category: input.category,
    body: input.body,
    createdAt: now,
    updatedAt: now,
  };

  // Store compact summary fields in KV metadata so list operations avoid N+1 reads.
  const metadata = toSummary(record);
  await kv.put(keyFor(id), JSON.stringify(record), { metadata });
  return record;
}

export async function getNote(
  kv: KVNamespace,
  id: string,
): Promise<NoteRecord | null> {
  const record = await kv.get<NoteRecord>(keyFor(id), "json");
  return record ?? null;
}

export async function deleteNote(
  kv: KVNamespace,
  id: string,
): Promise<NoteRecord | null> {
  const existing = await getNote(kv, id);
  if (!existing) {
    return null;
  }
  await kv.delete(keyFor(id));
  return existing;
}

export async function listNotes(
  kv: KVNamespace,
  options: ListNotesOptions,
): Promise<ListNotesResult> {
  const hasFilters = Boolean(options.category || options.account);
  const collected: NoteSummary[] = [];
  let cursor: string | undefined = options.cursor;
  let hasMore = false;
  let pagesRead = 0;
  const maxPages = hasFilters ? 10 : 1;

  while (collected.length < options.limit && pagesRead < maxPages) {
    const pageLimit = hasFilters
      ? 100
      : Math.max(1, options.limit - collected.length);

    const page = await kv.list<NoteSummary>({
      prefix: KEY_PREFIX,
      limit: pageLimit,
      cursor,
    });
    pagesRead += 1;

    for (const entry of page.keys) {
      let summary = entry.metadata;
      if (!summary) {
        const record = await kv.get<NoteRecord>(entry.name, "json");
        if (!record) {
          continue;
        }
        summary = toSummary(record);
      }

      if (matchesFilters(summary, options.category, options.account)) {
        collected.push(summary);
        if (collected.length >= options.limit) {
          break;
        }
      }
    }

    if (page.list_complete) {
      hasMore = false;
      cursor = undefined;
      break;
    }

    hasMore = true;
    cursor = page.cursor;
  }

  return {
    notes: collected,
    returnedCount: collected.length,
    hasMore,
    nextCursor: hasMore && cursor ? cursor : null,
  };
}

// Bounded listing used by resources/list and URI template autocomplete.
export async function listNoteSummariesForResources(
  kv: KVNamespace,
  maxItems = 100,
): Promise<NoteSummary[]> {
  const result = await listNotes(kv, { limit: maxItems });
  return result.notes;
}
