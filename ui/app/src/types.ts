import type { ConfigDocument, Json } from "./api";
export type Shared = {
  doc: ConfigDocument;
  busy: boolean;
  work: (fn: () => Promise<void>) => Promise<void>;
  save: (patch: Json) => Promise<ConfigDocument>;
  go: (route: string) => void;
  accept: (doc: ConfigDocument) => void;
  /** Show a short success message that dismisses itself. */
  notify: (message: string) => void;
};
