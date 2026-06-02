import { tokenize, desugar } from './tokenizer.js';
import { evaluate } from './evaluator.js';

const isGen = (x) => typeof x?.next === 'function';

export function* compute(code) {
  const tokens = desugar(tokenize(code));

  for (const expr of tokens) {
    const isPatchForm = Array.isArray(expr) && expr[0] === 'patch';
    const wrapped = isPatchForm ? expr : ['patch', [], expr];
    const value = evaluate([wrapped]);

    if (isGen(value)) {
      yield* value;
    } else {
      yield [value, 0, 1];
    }
  }
}

export function* stream(code) {
  const padding = 4800;

  for (let i = 0; i < padding; i++) {
    yield [0, 0, 0];
  }

  yield* compute(code);

  for (let i = 0; i < padding; i++) {
    yield [0, 0, 0];
  }
}
