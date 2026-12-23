/**
 * Runs the short atomic scripts Pacifica sends with EVAL ("save only if nobody else changed it", "release my lock").
 * It covers the part of Lua those scripts use. Anything else is refused when the script is read, before any data
 * changes, so an unsupported script can never half-run.
 */

type Token = {type: 'name' | 'string' | 'number' | 'op' | 'end'; value: string};
type Expression =
  | {kind: 'constant'; value: Value}
  | {kind: 'name'; name: string}
  | {kind: 'index'; object: Expression; key: Expression}
  | {kind: 'call'; target: Expression; args: Expression[]}
  | {kind: 'table'; items: Array<{key?: Expression; value: Expression}>}
  | {kind: 'unary'; op: string; value: Expression}
  | {kind: 'binary'; op: string; left: Expression; right: Expression};
type Statement =
  | {kind: 'local'; names: string[]; values: Expression[]}
  | {kind: 'assign'; target: Expression; value: Expression}
  | {kind: 'call'; call: Expression}
  | {kind: 'if'; branches: Array<{test: Expression; body: Statement[]}>; otherwise: Statement[]}
  | {kind: 'for'; name: string; from: Expression; to: Expression; step?: Expression; body: Statement[]}
  | {kind: 'return'; value?: Expression};

class Table {
  readonly entries = new Map<Value, Value>();
  /** Decoded from a JSON list, so an empty one is written back as [] rather than {}. */
  constructor(readonly list = false) {}
  get(key: Value) { return this.entries.get(key); }
  set(key: Value, value: Value) {
    if (value === undefined) this.entries.delete(key);
    else this.entries.set(key, value);
  }
  get length() { let n = 0; while (this.entries.has(n + 1)) n++; return n; }
  static from(items: Value[]) {
    const table = new Table(true);
    items.forEach((item, index) => table.set(index + 1, item));
    return table;
  }
}
/** Several values from one call, such as unpack(). */
class Several { constructor(readonly values: Value[]) {} }
const jsonNull = Symbol('null');
type Native = (args: Value[]) => Value | Several;
type Value = undefined | boolean | number | string | symbol | Table | Native;

const keywords = new Set(['and', 'do', 'else', 'elseif', 'end', 'false', 'for', 'if', 'local', 'nil', 'not', 'or', 'return', 'then', 'true']);
const refused = new Set(['break', 'function', 'goto', 'in', 'repeat', 'until', 'while']);
const pattern = /\s+|--[^\n]*|([A-Za-z_]\w*)|(\d+(?:\.\d+)?)|('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")|(==|~=|<=|>=|\.\.|[-+*/%#<>=(){}[\];,.])/gy;
const escapes: Record<string, string> = {n: '\n', r: '\r', t: '\t', '\\': '\\', "'": "'", '"': '"'};

function tokenize(source: string) {
  const tokens: Token[] = [];
  pattern.lastIndex = 0;
  while (pattern.lastIndex < source.length) {
    const at = pattern.lastIndex, match = pattern.exec(source);
    if (!match) throw Error(`ERR unsupported script text near "${source.slice(at, at + 20)}"`);
    const [, name, number, text, op] = match;
    if (name) {
      if (refused.has(name)) throw Error(`ERR unsupported script keyword "${name}"`);
      tokens.push({type: keywords.has(name) ? 'op' : 'name', value: name});
    } else if (number) tokens.push({type: 'number', value: number});
    else if (text) tokens.push({type: 'string', value: text.slice(1, -1).replace(/\\(.)/g, (_, char: string) => {
      if (!Object.hasOwn(escapes, char)) throw Error('ERR unsupported script escape');
      return escapes[char];
    })});
    else if (op) tokens.push({type: 'op', value: op});
  }
  tokens.push({type: 'end', value: ''});
  return tokens;
}

const priority: Record<string, number> = {or: 1, and: 2, '<': 3, '>': 3, '<=': 3, '>=': 3, '~=': 3, '==': 3, '..': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6};
const unaryPriority = 7;

function parse(source: string): Statement[] {
  const tokens = tokenize(source);
  let position = 0;
  const peek = () => tokens[position];
  const is = (value: string) => peek().type === 'op' && peek().value === value;
  const take = (value: string) => is(value) && Boolean(++position);
  const expect = (value: string) => { if (!take(value)) throw Error(`ERR script expected "${value}" near "${peek().value}"`); };
  const name = () => {
    if (peek().type !== 'name') throw Error(`ERR script expected a name near "${peek().value}"`);
    return tokens[position++].value;
  };

  function block(): Statement[] {
    const body: Statement[] = [];
    while (peek().type !== 'end' && !is('end') && !is('else') && !is('elseif')) {
      if (take(';')) continue;
      const next = statement();
      body.push(next);
      if (next.kind === 'return') { take(';'); break; }
    }
    return body;
  }
  function statement(): Statement {
    if (take('local')) {
      const names = [name()];
      while (take(',')) names.push(name());
      return {kind: 'local', names, values: take('=') ? list() : []};
    }
    if (take('return')) {
      const ends = peek().type === 'end' || is(';') || is('end') || is('else') || is('elseif');
      return {kind: 'return', value: ends ? undefined : expression()};
    }
    if (take('if')) {
      const branches: Array<{test: Expression; body: Statement[]}> = [];
      do {
        const test = expression();
        expect('then');
        branches.push({test, body: block()});
      } while (take('elseif'));
      const otherwise = take('else') ? block() : [];
      expect('end');
      return {kind: 'if', branches, otherwise};
    }
    if (take('for')) {
      const variable = name();
      expect('=');
      const from = expression();
      expect(',');
      const to = expression(), step = take(',') ? expression() : undefined;
      expect('do');
      const body = block();
      expect('end');
      return {kind: 'for', name: variable, from, to, step, body};
    }
    const target = suffixed();
    if (take('=')) {
      if (target.kind !== 'name' && target.kind !== 'index') throw Error('ERR script cannot assign to that');
      return {kind: 'assign', target, value: expression()};
    }
    if (target.kind !== 'call') throw Error(`ERR script expected a statement near "${peek().value}"`);
    return {kind: 'call', call: target};
  }
  function list() {
    const values = [expression()];
    while (take(',')) values.push(expression());
    return values;
  }
  function expression(limit = 0): Expression {
    let left: Expression;
    const unary = ['not', '-', '#'].find(op => take(op));
    if (unary) left = {kind: 'unary', op: unary, value: expression(unaryPriority)};
    else left = simple();
    while (peek().type === 'op' && priority[peek().value] > limit) {
      const op = tokens[position++].value;
      left = {kind: 'binary', op, left, right: expression(op === '..' ? priority[op] - 1 : priority[op])};
    }
    return left;
  }
  function simple(): Expression {
    const token = peek();
    if (token.type === 'string') { position++; return {kind: 'constant', value: token.value}; }
    if (token.type === 'number') { position++; return {kind: 'constant', value: Number(token.value)}; }
    if (take('nil')) return {kind: 'constant', value: undefined};
    if (take('true')) return {kind: 'constant', value: true};
    if (take('false')) return {kind: 'constant', value: false};
    if (take('{')) {
      const items: Array<{key?: Expression; value: Expression}> = [];
      while (!is('}')) {
        if (take('[')) {
          const key = expression();
          expect(']'); expect('=');
          items.push({key, value: expression()});
        } else if (peek().type === 'name' && tokens[position + 1].type === 'op' && tokens[position + 1].value === '=') {
          const key: Expression = {kind: 'constant', value: name()};
          expect('=');
          items.push({key, value: expression()});
        } else items.push({value: expression()});
        if (!take(',') && !take(';')) break;
      }
      expect('}');
      return {kind: 'table', items};
    }
    return suffixed();
  }
  function suffixed(): Expression {
    let result: Expression;
    if (take('(')) { result = expression(); expect(')'); }
    else result = {kind: 'name', name: name()};
    for (;;) {
      if (take('.')) result = {kind: 'index', object: result, key: {kind: 'constant', value: name()}};
      else if (take('[')) { const key = expression(); expect(']'); result = {kind: 'index', object: result, key}; }
      else if (take('(')) { const args = is(')') ? [] : list(); expect(')'); result = {kind: 'call', target: result, args}; }
      else return result;
    }
  }

  const body = block();
  if (peek().type !== 'end') throw Error(`ERR script has unexpected "${peek().value}"`);
  return body;
}

const truthy = (value: Value) => value !== undefined && value !== false;
const single = (value: Value | Several): Value => value instanceof Several ? value.values[0] : value;
const toNumber = (value: Value) => {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string' || !/^\s*[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?\s*$/i.test(value)) return undefined;
  return Number(value);
};
const arithmetic = (value: Value) => {
  const number = toNumber(value);
  if (number === undefined) throw Error('ERR script did arithmetic on something that is not a number');
  return number;
};
const text = (value: Value) => {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  throw Error('ERR script expected text or a number');
};
const byteLength = (value: string) => new TextEncoder().encode(value).length;

function fromJson(value: unknown): Value {
  if (value === null) return jsonNull;
  if (Array.isArray(value)) return Table.from(value.map(fromJson));
  if (typeof value === 'object') {
    const table = new Table();
    for (const [key, item] of Object.entries(value as object)) table.set(key, fromJson(item));
    return table;
  }
  return value as string | number | boolean;
}
function toJson(value: Value): unknown {
  if (value === jsonNull || value === undefined) return null;
  if (value instanceof Table) {
    const length = value.length;
    if (value.entries.size === length && (length || value.list)) return Array.from({length}, (_, index) => toJson(value.get(index + 1)));
    return Object.fromEntries(Array.from(value.entries, ([key, item]) => [text(key), toJson(item)]));
  }
  if (typeof value === 'function' || typeof value === 'symbol') throw Error('ERR script cannot encode that value');
  return value;
}

/** Database reply → script value: a missing value is false inside a script. */
function fromReply(reply: unknown): Value {
  if (reply === null || reply === undefined) return false;
  if (Array.isArray(reply)) return Table.from(reply.map(fromReply));
  return reply as string | number;
}
/** Script result → database reply: false and nothing are null, true is 1, numbers lose their fraction. */
function toReply(value: Value): unknown {
  if (value === undefined || value === false) return null;
  if (value === true) return 1;
  if (typeof value === 'number') return Math.trunc(value);
  if (typeof value === 'string') return value;
  if (value instanceof Table) return Array.from({length: value.length}, (_, index) => toReply(value.get(index + 1)));
  throw Error('ERR script returned an unsupported value');
}

export type ScriptHost = {call: (command: string[]) => unknown; sha1: (value: string) => string};
const parsed = new Map<string, Statement[]>();

export function runScript(source: string, keys: string[], argv: string[], host: ScriptHost): unknown {
  let program = parsed.get(source);
  if (!program) {
    program = parse(source);
    if (parsed.size >= 200) parsed.clear();
    parsed.set(source, program);
  }

  const library = (entries: Record<string, Value>) => {
    const table = new Table();
    for (const [key, value] of Object.entries(entries)) table.set(key, value);
    return table;
  };
  const unpack: Native = ([table, from, to]) => {
    if (!(table instanceof Table)) throw Error('ERR script expected a list');
    const first = from === undefined ? 1 : arithmetic(from), last = to === undefined ? table.length : arithmetic(to);
    return new Several(Array.from({length: Math.max(0, last - first + 1)}, (_, index) => table.get(first + index)));
  };
  const globals = new Map<string, Value>(Object.entries({
    KEYS: Table.from(keys), ARGV: Table.from(argv), unpack,
    tonumber: ([value]: Value[]) => toNumber(value),
    tostring: ([value]: Value[]) => value === undefined ? 'nil' : typeof value === 'boolean' ? String(value) : text(value),
    math: library({
      max: values => Math.max(...values.map(arithmetic)), min: values => Math.min(...values.map(arithmetic)),
      floor: ([value]) => Math.floor(arithmetic(value)),
    }),
    cjson: library({
      decode: ([value]) => { try { return fromJson(JSON.parse(text(value))); } catch { throw Error('ERR script could not read JSON'); } },
      encode: ([value]) => JSON.stringify(toJson(value)), null: jsonNull,
    }),
    redis: library({
      call: args => fromReply(host.call(args.map(text))),
      sha1hex: ([value]) => host.sha1(text(value)),
    }),
  } satisfies Record<string, Value>));

  type Scope = {values: Map<string, Value>; parent?: Scope};
  const lookup = (scope: Scope | undefined, name: string) => {
    for (; scope; scope = scope.parent) if (scope.values.has(name)) return scope.values;
    return undefined;
  };
  const all = (items: Expression[], scope: Scope): Value[] => items.flatMap((item, index) => {
    const value = evaluate(item, scope);
    return value instanceof Several && index === items.length - 1 ? value.values : [single(value)];
  });
  const one = (item: Expression, scope: Scope) => single(evaluate(item, scope));

  function evaluate(item: Expression, scope: Scope): Value | Several {
    switch (item.kind) {
      case 'constant': return item.value;
      case 'name': {
        const values = lookup(scope, item.name);
        if (!values) throw Error(`ERR script uses an unknown name "${item.name}"`);
        return values.get(item.name);
      }
      case 'index': {
        const object = one(item.object, scope);
        if (!(object instanceof Table)) throw Error('ERR script looked inside something that is not a table');
        return object.get(one(item.key, scope));
      }
      case 'call': {
        const target = one(item.target, scope);
        if (typeof target !== 'function') throw Error('ERR script called an unsupported function');
        return target(all(item.args, scope));
      }
      case 'table': {
        const table = new Table();
        let next = 1;
        item.items.forEach(({key, value}, index) => {
          if (key) { table.set(one(key, scope), one(value, scope)); return; }
          const result = evaluate(value, scope);
          const values = result instanceof Several && index === item.items.length - 1 ? result.values : [single(result)];
          for (const entry of values) table.set(next++, entry);
        });
        return table;
      }
      case 'unary': {
        const value = one(item.value, scope);
        if (item.op === 'not') return !truthy(value);
        if (item.op === '-') return -arithmetic(value);
        if (typeof value === 'string') return byteLength(value);
        if (value instanceof Table) return value.length;
        throw Error('ERR script measured something without a length');
      }
      case 'binary': {
        const left = one(item.left, scope);
        if (item.op === 'and') return truthy(left) ? one(item.right, scope) : left;
        if (item.op === 'or') return truthy(left) ? left : one(item.right, scope);
        const right = one(item.right, scope);
        switch (item.op) {
          case '==': return left === right;
          case '~=': return left !== right;
          case '..': return text(left) + text(right);
          case '+': return arithmetic(left) + arithmetic(right);
          case '-': return arithmetic(left) - arithmetic(right);
          case '*': return arithmetic(left) * arithmetic(right);
          case '/': return arithmetic(left) / arithmetic(right);
          case '%': { const a = arithmetic(left), b = arithmetic(right); return a - Math.floor(a / b) * b; }
        }
        if (!(typeof left === 'number' && typeof right === 'number') && !(typeof left === 'string' && typeof right === 'string'))
          throw Error('ERR script compared two different kinds of value');
        if (item.op === '<') return left < right;
        if (item.op === '>') return left > right;
        return item.op === '<=' ? left <= right : left >= right;
      }
    }
  }

  function run(body: Statement[], parent: Scope): {value: Value} | undefined {
    const scope: Scope = {values: new Map(), parent};
    for (const step of body) {
      if (step.kind === 'return') return {value: step.value && one(step.value, scope)};
      if (step.kind === 'local') {
        const values = all(step.values, scope);
        step.names.forEach((name, index) => scope.values.set(name, values[index]));
      } else if (step.kind === 'call') evaluate(step.call, scope);
      else if (step.kind === 'assign') {
        const value = one(step.value, scope);
        if (step.target.kind === 'index') {
          const object = one(step.target.object, scope);
          if (!(object instanceof Table)) throw Error('ERR script changed something that is not a table');
          object.set(one(step.target.key, scope), value);
        } else if (step.target.kind === 'name') {
          const values = lookup(scope, step.target.name);
          if (!values || values === globals) throw Error('ERR script tried to change a global');
          values.set(step.target.name, value);
        }
      } else if (step.kind === 'if') {
        const chosen = step.branches.find(branch => truthy(one(branch.test, scope)));
        const result = run(chosen ? chosen.body : step.otherwise, scope);
        if (result) return result;
      } else if (step.kind === 'for') {
        const from = arithmetic(one(step.from, scope)), to = arithmetic(one(step.to, scope));
        const by = step.step ? arithmetic(one(step.step, scope)) : 1;
        if (!by) throw Error('ERR script loop would never end');
        for (let index = from; by > 0 ? index <= to : index >= to; index += by) {
          const result = run(step.body, {values: new Map([[step.name, index as Value]]), parent: scope});
          if (result) return result;
        }
      }
    }
    return undefined;
  }
  return toReply(run(program, {values: globals})?.value);
}
