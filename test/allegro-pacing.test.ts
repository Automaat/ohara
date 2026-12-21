import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { pacedSearches } from '../scripts/allegro/wishlist';

vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn(async () => {}) }));

const queries = ['first', 'second', 'third'].map((query) => ({ query, movie: true }));

afterEach(() => {
	vi.restoreAllMocks();
	vi.clearAllMocks();
});

it('waits only between searches and draws fresh jitter for each gap', async () => {
	vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.99999);
	vi.spyOn(console, 'error').mockImplementation(() => {});
	const batch = pacedSearches(queries);
	expect((await batch.next()).value).toEqual([0, queries[0]]);
	expect(delay).not.toHaveBeenCalled();
	expect((await batch.next()).value).toEqual([1, queries[1]]);
	expect(delay).toHaveBeenNthCalledWith(1, 60_000);
	expect((await batch.next()).value).toEqual([2, queries[2]]);
	expect(delay).toHaveBeenNthCalledWith(2, 90_000);
	expect((await batch.next()).done).toBe(true);
	expect(delay).toHaveBeenCalledTimes(2);
});

it('does not queue a wait or another query when a search fails', async () => {
	const attempted: string[] = [];
	async function run() {
		for await (const [, input] of pacedSearches(queries)) {
			attempted.push(input.query);
			throw new Error('HTTP 403');
		}
	}
	await expect(run()).rejects.toThrow('HTTP 403');
	expect(attempted).toEqual(['first']);
	expect(delay).not.toHaveBeenCalled();
});
