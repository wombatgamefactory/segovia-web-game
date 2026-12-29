// The three printed boards. Columns count from 0 at the left, rows from 0 at
// the top. Tokens are [column, row, value]; spots are [column, row] in the
// order they are numbered, starting at 1.

export const BOARDS = {
  2: {
    width: 11,
    height: 12,
    tokens: [
      [2, 9, 5], [2, 7, 3], [9, 6, 6], [5, 9, 4], [9, 2, 5], [1, 3, 6],
      [5, 2, 5], [8, 10, 8], [3, 3, 4], [8, 8, 4], [7, 5, 4], [4, 5, 3],
    ],
    spots: [[2, 3], [7, 3], [8, 7], [6, 9]],
  },
  3: {
    width: 13,
    height: 15,
    tokens: [
      [3, 1, 3], [7, 13, 4], [10, 6, 3], [8, 7, 2], [10, 9, 3], [4, 6, 2],
      [5, 8, 5], [1, 5, 4], [5, 4, 2], [6, 2, 2], [3, 3, 2], [1, 11, 3],
      [9, 11, 2], [1, 13, 5], [5, 10, 3], [1, 9, 6], [1, 1, 8], [11, 1, 4],
    ],
    spots: [[3, 4], [8, 4], [9, 8], [7, 10], [3, 9]],
  },
  4: {
    width: 16,
    height: 16,
    tokens: [
      [8, 2, 5], [4, 13, 6], [14, 10, 6], [11, 9, 2], [11, 1, 2], [8, 7, 2],
      [4, 6, 4], [10, 3, 3], [11, 14, 4], [1, 1, 2], [7, 10, 4], [6, 7, 2],
      [5, 4, 4], [8, 14, 3], [14, 5, 5], [2, 9, 5], [6, 13, 3], [13, 2, 3],
      [5, 1, 2], [1, 14, 3], [1, 5, 8], [13, 8, 3], [3, 11, 2], [11, 12, 2],
    ],
    spots: [[4, 4], [9, 4], [11, 6], [11, 11], [6, 11], [4, 9]],
  },
};

/** The picture on each token, dealt in this order. It has no effect on play. */
export const TOKEN_KINDS = ['well', 'mill', 'market', 'fortification'];
