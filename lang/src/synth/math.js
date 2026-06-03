const isGen = (x) => typeof x?.next === 'function';

/**
 * Variadic sample-by-sample arithmetic, left-folded over the operands.
 * `(/ a b c)` folds as `((a / b) / c)`. A negative value is written as the
 * literal `-4`, not as a unary `(- 4)` - a lone operand folds against
 * `undefined` and yields `NaN`.
 * When all operands are numbers, returns a number.
 * When any operand is a generator, returns a generator yielding tupled results.
 * @param {Array} args - Operands, each a number or generator
 * @param {Function} op - Binary operation (a, b) => result
 * @returns {number|Generator}
 */
export function arithmetic(args, op) {
  if (args.length < 2) return combine(args[0], args[1], op);
  return args.reduce((acc, operand) => combine(acc, operand, op));
}

function combine(a, b, op) {
  if (!isGen(a) && !isGen(b)) return op(a, b);
  return arithmeticGen(a, b, op);
}

function* arithmeticGen(a, b, op) {
  const aGen = isGen(a);
  const bGen = isGen(b);
  let n = 0;

  while (true) {
    const aNext = aGen ? a.next() : null;
    const bNext = bGen ? b.next() : null;

    if ((aGen && aNext.done) || (bGen && bNext.done)) return;

    const aVal = aGen ? aNext.value[0] : a;
    const bVal = bGen ? bNext.value[0] : b;
    const aTotal = aGen ? aNext.value[2] : Infinity;
    const bTotal = bGen ? bNext.value[2] : Infinity;

    yield [op(aVal, bVal), n, Math.max(aTotal, bTotal)];
    n = n + 1;
  }
}
