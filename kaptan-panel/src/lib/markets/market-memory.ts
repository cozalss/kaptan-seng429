"use client";

import { useSession } from "@/lib/auth/session-context";

/**
 * What Piyasalar keeps in this browser tab between screens (the last answers, the sparklines): bounded, and only for
 * the person who fetched it. A memory registers its `clear` with `onForgetMarkets`; when another person's session
 * shows up in the same tab (sign-out, then sign-in as someone else, without a reload) everything is forgotten before
 * the first screen reads it.
 */

/** A Map that holds at most `max` entries, the least recently used going first. */
export class LruMap<V> {
  private readonly map = new Map<string, V>();
  constructor(readonly max: number) {}

  get size(): number {
    return this.map.size;
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  /** Read and mark as just used. */
  get(key: string): V | undefined {
    if (!this.map.has(key)) return undefined;
    const value = this.map.get(key) as V;
    this.map.delete(key);
    this.map.set(key, value);
    return value;
  }

  /** Read without marking as used. */
  peek(key: string): V | undefined {
    return this.map.get(key);
  }

  set(key: string, value: V): void {
    this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.max) {
      const oldest = this.map.keys().next();
      if (oldest.done) break;
      this.map.delete(oldest.value);
    }
  }

  delete(key: string): boolean {
    return this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
  }

  keys(): IterableIterator<string> {
    return this.map.keys();
  }

  entries(): IterableIterator<[string, V]> {
    return this.map.entries();
  }
}

const forgetters = new Set<() => void>();
let owner: string | null = null;

/** Register a memory's clear; returns the unregister. */
export function onForgetMarkets(forget: () => void): () => void {
  forgetters.add(forget);
  return () => {
    forgetters.delete(forget);
  };
}

/** Forget everything kept when `uid` is not the person it was kept for. */
export function forgetMarketsUnlessOwner(uid: string): void {
  if (owner !== null && owner !== uid) for (const forget of forgetters) forget();
  owner = uid;
}

/**
 * A Piyasalar screen calls this first (during render, before any kept answer is read): the panel's sign-out has no
 * event to hook, so a change of the signed-in person is what clears the memory.
 */
export function useMarketsOwner(): void {
  forgetMarketsUnlessOwner(useSession().uid);
}
