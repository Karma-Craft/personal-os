// Shares the machine between test runs.
import { availableParallelism, totalmem } from "node:os";

const coresPerRun = 4;
const memoryPerRun = 4 * 1024 ** 3;

/**
 * How many test runs fit on this machine. One Vitest run of a Pulumi project
 * keeps five or six cores busy, so this leaves some for other work: 6 on 24
 * cores, 2 on 8, and never less than 1.
 */
const machineSlots = Math.max(
  1,
  Math.floor(Math.min(availableParallelism() / coresPerRun, totalmem() / memoryPerRun)),
);

type Slots = <T>(wanted: number, use: (granted: number) => Promise<T>) => Promise<T>;

/** Returns a function that waits for slots, uses them and gives them back. */
export function slots(): Slots {
  let free = machineSlots;
  const waiting: { count: number; start: () => void }[] = [];
  const startNext = () => {
    while (waiting.length > 0 && waiting[0].count <= free) {
      const { count, start } = waiting.shift()!;
      free -= count;
      start();
    }
  };
  return async (wanted, use) => {
    const count = Math.max(1, Math.min(wanted, machineSlots));
    await new Promise<void>((start) => {
      waiting.push({ count, start });
      startNext();
    });
    try {
      return await use(count);
    } finally {
      free += count;
      startNext();
    }
  };
}
