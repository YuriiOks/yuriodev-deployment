import type { HeadImages } from './headDome';

// What the 3D view shows of the head while the owner's pictures are on their way, whatever order things happen in: the pictures'
// placement list (does anything exist?), the pictures themselves (fetched and decoded) and the scene (the model, loaded from its
// own file) arrive independently. This keeps the one decision in one place: while pictures are expected and not here the skull
// and face muscles stay hidden (no flash of bone); when they are here they go on the head; when none exist, or every fetch
// failed even after a retry, the model is shown as it is. It can be attached to a scene late, detached and attached again.

export const NO_PICTURES: HeadImages = { front: null, back: null, side: null };

/** What the scene must be able to do for the head. */
export interface HeadTarget {
  /** Hides the skull and face muscles (and takes any dome off) while the pictures are expected. */
  setHeadPending(pending: boolean): void;
  /** Puts the pictures on the head; with none the model is as it is. */
  setHeadPictures(images: HeadImages): void;
}

/** What the pictures are doing: nothing to wait for, the placement list not answered yet, the pictures loading, or loaded (maybe none). */
type State = { readonly kind: 'none' } | { readonly kind: 'pending' } | { readonly kind: 'loading' } | { readonly kind: 'loaded'; readonly images: HeadImages | null };

export interface HeadSync {
  /** Starts a round: `none` (no picture exists), `pending` (the list is not here yet) or `loading` (pictures are being fetched). */
  begin(kind: 'none' | 'pending' | 'loading'): void;
  /** The pictures are here (null or all-null when they could not be read). */
  finish(images: HeadImages | null): void;
  attach(target: HeadTarget): void;
  detach(): void;
}

export function createHeadSync(): HeadSync {
  let target: HeadTarget | null = null;
  let state: State = { kind: 'none' };

  const apply = (): void => {
    if (!target) return;
    if (state.kind === 'pending' || state.kind === 'loading') target.setHeadPending(true);
    else if (state.kind === 'loaded' && state.images && (state.images.front || state.images.back || state.images.side)) target.setHeadPictures(state.images);
    else target.setHeadPictures(NO_PICTURES);
  };

  return {
    begin(kind) {
      state = { kind };
      apply();
    },
    finish(images) {
      state = { kind: 'loaded', images };
      apply();
    },
    attach(next) {
      target = next;
      apply();
    },
    detach() {
      target = null;
    },
  };
}
