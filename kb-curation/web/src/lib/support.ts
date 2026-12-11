// Shapes of the public support site's API (backend/app/support.py).

export type SpCard = {
  id: number; number: string | null; title: string; snippet: string; category: string | null; category_id: number | null;
  views: number; helpful: number; not_helpful: number; updated: string;
};
export type SpNode = { id: number; name: string; count: number; children: SpNode[] };
export type SpHome = {
  key: string; name: string; description: string; total: number; categories: SpNode[];
  most_viewed: SpCard[]; most_useful: SpCard[]; recent: SpCard[]; topics: string[]; reasons: string[];
};
export type SpCategory = {
  name: string; category: { id: number; name: string; crumbs: { id: number; name: string }[] };
  children: { id: number; name: string; count: number }[]; articles: SpCard[]; total: number; page: number; pages: number; tree: SpNode[];
};
export type SpSearch = { name: string; q: string; terms: string[]; total: number; page: number; pages: number; results: SpCard[]; categories: SpNode[] };
export type SpReply = { id?: number; author: string; body: string; created_at: string; from_visitor: boolean; public?: boolean };
export type SpComment = { id: number; name: string; body: string; created_at: string; addressed: boolean; replies: SpReply[] };
export type SpArticle = {
  name: string; id: number; number: string | null; title: string; content: string; keywords: string[];
  crumbs: { id: number; name: string }[]; updated: string; revised_by: string | null; views: number; helpful: number; not_helpful: number;
  retiring: boolean; comments: SpComment[]; related: SpCard[]; most_useful: SpCard[]; reasons: string[];
};
export type SpRequest = {
  name: string; ref: string; status: "open" | "addressed"; topic: string; subject: string; body: string; from: string;
  created_at: string; addressed_at: string | null; replies: SpReply[]; article: { id: number; title: string } | null;
};

/** The support site's home, for a knowledge base. */
export const spBase = (bot: string) => `/support/${bot}`;
