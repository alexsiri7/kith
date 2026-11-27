import type { Target } from './target.js';
import type { VerbId } from './entity.js';
import type { EntityId } from './world.js';

/** An affordance Claude would like the Kith to do, on `target` or on anything. */
export interface Wish {
  readonly verb: VerbId;
  readonly target?: EntityId;
}

export type Command =
  | { readonly type: 'tickle' }
  | { readonly type: 'scold' }
  | {
      readonly type: 'say';
      readonly text: string;
      readonly pointing?: Target;
    }
  | { readonly type: 'point'; readonly target: Target }
  | {
      readonly type: 'kick';
      readonly target: EntityId;
      readonly dir: -1 | 1;
      readonly power: number;
    }
  | { readonly type: 'spin' }
  /** Picks up a draggable entity that can be carried, or slides any other. */
  | { readonly type: 'drag'; readonly entity: EntityId; readonly x: number }
  /** Puts down what the player holds, or drops a structure clear of zones. */
  | { readonly type: 'place'; readonly entity: EntityId; readonly x: number }
  | { readonly type: 'buy'; readonly sku: string; readonly x: number }
  /** Places a shop item free of charge when none of its type is left, as the death memorial's new egg. */
  | { readonly type: 'adopt'; readonly sku: string; readonly x: number }
  | { readonly type: 'use'; readonly entity: EntityId; readonly verb: string }
  | { readonly type: 'select'; readonly kith: EntityId }
  | { readonly type: 'rename'; readonly kith: EntityId; readonly name: string }
  | {
      readonly type: 'cortexIntent';
      readonly kith: EntityId;
      readonly verb: string;
      readonly target: Target;
    }
  | {
      readonly type: 'setWants';
      readonly kith: EntityId;
      readonly wants: readonly Wish[];
    }
  | {
      readonly type: 'applyNight';
      readonly kith: EntityId;
      readonly memory: string;
    }
  | {
      readonly type: 'learnWords';
      readonly kith: EntityId;
      readonly words: readonly string[];
    };
