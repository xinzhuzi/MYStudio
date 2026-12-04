/** Shared across main-process chunks and compatibility IPC re-exports. */
const MUTATION_TAILS = Symbol.for("mystudio.storage-mutation-tails");
type MutationGlobal = typeof globalThis & { [MUTATION_TAILS]?: Map<string, Promise<void>> };
const state = globalThis as MutationGlobal;
const mutationTails = state[MUTATION_TAILS] ??= new Map<string, Promise<void>>();

export async function withFileStorageMutationLock<T>(filePath: string, action: () => Promise<T> | T): Promise<T> {
  return withOneFileStorageMutationLock(filePath, action);
}

export async function withFileStorageMutationLocks<T>(filePaths: readonly string[], action: () => Promise<T> | T): Promise<T> {
  const uniquePaths = [...new Set(filePaths)].sort();
  const run = (index: number): Promise<T> => index >= uniquePaths.length
    ? Promise.resolve().then(action)
    : withOneFileStorageMutationLock(uniquePaths[index]!, () => run(index + 1));
  return run(0);
}

async function withOneFileStorageMutationLock<T>(filePath: string, action: () => Promise<T> | T): Promise<T> {
  const previous = mutationTails.get(filePath) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => { release = resolve; });
  mutationTails.set(filePath, current);
  await previous;
  try {
    return await action();
  } finally {
    release();
    if (mutationTails.get(filePath) === current) mutationTails.delete(filePath);
  }
}
