/** Method wrapping without third-party code. No Obsidian imports, so it can be tested in Node. */

type AnyFn = (...args: never[]) => unknown;

/**
 * Replaces obj[key] with a wrapper made by `make`. The returned function undoes it: the original is put back
 * when the wrapper is still in place; when another plugin has wrapped the method since, the wrapper stays
 * but only passes calls through, so that plugin's wrapper keeps working.
 */
export function wrapMethod<T extends object, K extends keyof T>(obj: T, key: K, make: (original: T[K] & AnyFn) => T[K] & AnyFn): () => void {
  const original = obj[key] as T[K] & AnyFn;
  let active = true;
  const wrapped = make(original);
  const wrapper = function (this: unknown, ...args: never[]): unknown {
    return (active ? wrapped : original).apply(this, args);
  } as T[K] & AnyFn;
  obj[key] = wrapper;
  return () => {
    active = false;
    if (obj[key] === wrapper) obj[key] = original;
  };
}
