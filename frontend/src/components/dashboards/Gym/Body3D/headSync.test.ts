import { describe, expect, it } from 'vitest';
import type { HeadImages } from './headDome';
import type { HeadImage } from './headImage';
import { createHeadSync, NO_PICTURES, type HeadTarget } from './headSync';

// The scene, the pictures and the placement list arrive in any order; the head must never flash bone and must settle on the right thing.

const image = (name: string): HeadImage => ({ name }) as unknown as HeadImage;
const PICTURES: HeadImages = { front: image('front'), back: null, side: null };

/** A scene that records what it was told: its head is `hidden`, bare, or has `pictures`. */
function fakeScene(): HeadTarget & { log: string[]; hidden: boolean; shown: HeadImages | null } {
  const scene = {
    log: [] as string[],
    hidden: false,
    shown: null as HeadImages | null,
    setHeadPending(pending: boolean) {
      scene.log.push(`pending:${pending}`);
      scene.hidden = pending;
      if (pending) scene.shown = null;
    },
    setHeadPictures(images: HeadImages) {
      const any = Boolean(images.front || images.back || images.side);
      scene.log.push(any ? 'pictures' : 'none');
      scene.hidden = any;
      scene.shown = any ? images : null;
    },
  };
  return scene;
}

describe('headSync: the head in every order of arrival', () => {
  it('scene first, then the pictures: hidden while loading, the pictures on when they come', () => {
    const sync = createHeadSync();
    const scene = fakeScene();
    sync.attach(scene);
    sync.begin('loading');
    expect(scene.hidden).toBe(true);
    expect(scene.shown).toBeNull();
    sync.finish(PICTURES);
    expect(scene.shown).toBe(PICTURES);
  });

  it('the pictures first, then the scene: attaching applies what is already here', () => {
    const sync = createHeadSync();
    sync.begin('loading');
    sync.finish(PICTURES);
    const scene = fakeScene();
    sync.attach(scene);
    expect(scene.shown).toBe(PICTURES);
  });

  it('loading still going when the scene is attached: the head is hidden at once, then filled', () => {
    const sync = createHeadSync();
    sync.begin('loading');
    const scene = fakeScene();
    sync.attach(scene);
    expect(scene.log).toEqual(['pending:true']);
    sync.finish(PICTURES);
    expect(scene.log).toEqual(['pending:true', 'pictures']);
  });

  it('keeps the head hidden while the placement list has not answered, then shows the model as it is when no picture exists', () => {
    const sync = createHeadSync();
    const scene = fakeScene();
    sync.attach(scene);
    sync.begin('pending');
    expect(scene.hidden).toBe(true);
    sync.begin('none');
    expect(scene.hidden).toBe(false);
    expect(scene.log[scene.log.length - 1]).toBe('none');
  });

  it('shows the model as it is when every picture failed to load', () => {
    const sync = createHeadSync();
    const scene = fakeScene();
    sync.attach(scene);
    sync.begin('loading');
    sync.finish(NO_PICTURES);
    expect(scene.hidden).toBe(false);
    sync.begin('loading');
    sync.finish(null);
    expect(scene.hidden).toBe(false);
    expect(scene.log[scene.log.length - 1]).toBe('none');
  });

  it('starts a new round when the pictures change: hidden again until the new ones are here', () => {
    const sync = createHeadSync();
    const scene = fakeScene();
    sync.attach(scene);
    sync.begin('loading');
    sync.finish(PICTURES);
    sync.begin('loading');
    expect(scene.hidden).toBe(true);
    expect(scene.shown).toBeNull();
    const next: HeadImages = { front: null, back: image('back'), side: null };
    sync.finish(next);
    expect(scene.shown).toBe(next);
  });

  it('survives the scene being replaced (a retry or a view switch): the new scene gets the same state, the old one is left alone', () => {
    const sync = createHeadSync();
    const first = fakeScene();
    sync.attach(first);
    sync.begin('loading');
    sync.finish(PICTURES);
    sync.detach();
    const lengthBefore = first.log.length;
    sync.begin('loading');
    expect(first.log.length).toBe(lengthBefore);
    sync.finish(PICTURES);
    const second = fakeScene();
    sync.attach(second);
    expect(second.shown).toBe(PICTURES);
  });

  it('does nothing without a scene and starts with the model as it is', () => {
    const sync = createHeadSync();
    expect(() => {
      sync.begin('loading');
      sync.finish(PICTURES);
      sync.detach();
    }).not.toThrow();
    const scene = fakeScene();
    createHeadSync().attach(scene);
    expect(scene.hidden).toBe(false);
  });
});
