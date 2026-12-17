// The shapes the legacy import reads and writes through `Client.Import`.

import type { Model } from "./model.js";

type AuditRow = Model.AuditRow;

/** The app-only state of an imported record. */
export interface ImportItemState {
  readonly hidden: boolean;
  readonly hiddenBy: string;
  readonly legacyLikes: number;
}

export interface ImportSectionInput extends ImportItemState {
  readonly rkey: string;
  readonly type: string;
  readonly title: string;
  readonly artist: string;
  /** Canonical JSON (`JSON.stringify` of the parsed drawing). */
  readonly drawingJson: string;
  readonly createdAt: string;
}

export interface ImportCorpseInput extends ImportItemState {
  readonly rkey: string;
  readonly title: string;
  readonly createdAt: string;
  readonly topUri: string;
  readonly topCid: string;
  readonly midUri: string;
  readonly midCid: string;
  readonly botUri: string;
  readonly botCid: string;
}

export interface ImportAuditInput {
  readonly id: string;
  readonly did: string;
  readonly at: string;
  readonly action: string;
  readonly collection: string;
  readonly idsJson: string;
  readonly cascadedJson: string;
  readonly detail: string;
  readonly undoneBy: string;
  readonly undoes: string;
}

export interface ImportWritten {
  readonly uri: string;
  readonly cid: string;
  readonly created: boolean;
}

export interface ImportSnapshot {
  readonly sections: readonly { uri: string; cid: string }[];
  readonly corpses: readonly { uri: string; cid: string }[];
  readonly states: readonly (ImportItemState & { uri: string })[];
  readonly audit: readonly AuditRow[];
  readonly likes: number;
}
