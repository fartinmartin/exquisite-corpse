import type { Ctx } from "@loom-sdk/app";
import type { Model } from "../model.js";

export interface Options {
  readonly appDid: string;
  readonly now?: () => number;
  readonly random?: () => number;
}

export type Context = Ctx<typeof Model.tables>;
