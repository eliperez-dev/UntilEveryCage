import { readFileSync, readdirSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import ts from 'typescript';
import { parse } from 'svelte/compiler';

const privateComponents = new Set([
  'OperatorComposer.svelte', 'OperatorReviewPanel.svelte', 'OperatorSubmissionContext.svelte',
  'PublicationReview.svelte', 'OperationsHealth.svelte', 'ReportReview.svelte',
  'SubmittedVersion.svelte', 'DecisionHistory.svelte', 'ReviewHistory.svelte',
  'ThreadControls.svelte', 'MapDebugPanel.svelte',
  // These render the authenticated local research preview, not public records.
  'RecordDetail.svelte', 'RecordPage.svelte', 'DatabaseResearch.svelte',
]);

function walk(node, visit, seen = new WeakSet()) {
  if (!node || typeof node !== 'object' || seen.has(node)) return;
  seen.add(node); visit(node);
  if (typeof node.kind === 'number') {
    ts.forEachChild(node, child => { walk(child, visit, seen); });
  } else {
    for (const [key, child] of Object.entries(node)) {
      if (key === 'parent' || key === 'metadata') continue;
      if (Array.isArray(child)) child.forEach(value => walk(value, visit, seen));
      else if (child && typeof child === 'object') walk(child, visit, seen);
    }
  }
}
const name = node => typeof node?.name === 'string' ? node.name : node?.text;
const call = node => node?.type === 'CallExpression' || (typeof node?.kind === 'number' && ts.isCallExpression(node));
const callee = node => node.callee ?? node.expression;
function unwrap(node) {
  while (node && ['TSAsExpression', 'TSSatisfiesExpression', 'ParenthesizedExpression'].includes(node.type)) node = node.expression;
  while (node && typeof node.kind === 'number' && (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node))) node = node.expression;
  return node;
}
function literal(node) {
  node = unwrap(node);
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node?.type === 'TemplateLiteral' && !node.expressions.length) return node.quasis[0]?.value.cooked;
  if (typeof node?.kind === 'number' && ts.isStringLiteralLike(node)) return node.text;
}

/** Static UI translation calls, conditional/derived labels and translated snippet arguments. */
export function publicMessages(source, filename = 'Component.svelte') {
  const ast = filename.endsWith('.svelte') ? parse(source, { modern: true }) : ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true);
  const variables = new Map(), snippets = new Map(), messages = new Set();
  walk(ast, node => {
    if (node.type === 'VariableDeclarator' && node.id?.type === 'Identifier') variables.set(name(node.id), node.init);
    if (typeof node.kind === 'number' && ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) variables.set(name(node.name), node.initializer);
    if (node.type === 'SnippetBlock') snippets.set(name(node.expression), node);
  });
  function collect(node, resolving = new Set()) {
    node = unwrap(node);
    const text = literal(node);
    if (text !== undefined) { if (text.trim()) messages.add(text); return; }
    if (!node) return;
    if (node.type === 'ConditionalExpression' || (typeof node.kind === 'number' && ts.isConditionalExpression(node))) {
      collect(node.consequent ?? node.whenTrue, resolving); collect(node.alternate ?? node.whenFalse, resolving);
    } else if (node.type === 'LogicalExpression' || (typeof node.kind === 'number' && ts.isBinaryExpression(node) && [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.AmpersandAmpersandToken].includes(node.operatorToken.kind))) {
      collect(node.left, resolving); collect(node.right, resolving);
    } else if (call(node) && name(callee(node)) === '$derived') {
      collect(node.arguments[0], resolving);
    } else if (name(node) && variables.has(name(node)) && !resolving.has(name(node))) {
      collect(variables.get(name(node)), new Set([...resolving, name(node)]));
    }
  }
  walk(ast, node => {
    if (call(node) && name(callee(node)) === 'tr') collect(node.arguments[0]);
    if (node.type !== 'RenderTag' || !call(node.expression)) return;
    const snippet = snippets.get(name(callee(node.expression)));
    if (!snippet) return;
    const translatedParameters = new Set();
    walk(snippet.body, inner => {
      if (call(inner) && name(callee(inner)) === 'tr' && name(inner.arguments[0])) translatedParameters.add(name(inner.arguments[0]));
    });
    snippet.parameters.forEach((parameter, index) => {
      if (translatedParameters.has(name(parameter))) collect(node.expression.arguments[index]);
    });
  });
  return messages;
}

export function readSpanishCatalog(file) {
  const ast = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  let object;
  walk(ast, node => { if (ts.isVariableDeclaration(node) && name(node.name) === 'es') object = unwrap(node.initializer); });
  if (!object || !ts.isObjectLiteralExpression(object)) throw new Error('Spanish catalog must be a static object.');
  const result = {};
  for (const property of object.properties) {
    const key = literal(property.name) ?? name(property.name), value = literal(property.initializer);
    if (!key || value === undefined || Object.hasOwn(result, key)) throw new Error('Invalid or duplicate Spanish message key.');
    Object.defineProperty(result, key, { value, enumerable: true });
  }
  return result;
}

const placeholders = text => text.match(/\{[^{}]+\}/g)?.sort() ?? [];
export function catalogIssues(catalogs, requiredMessages) {
  const required = new Set(requiredMessages), issues = [];
  for (const [locale, catalog] of Object.entries(catalogs)) {
    for (const key of required) {
      const value = catalog[key];
      if (typeof value !== 'string' || !value.trim()) issues.push(`${locale}: missing ${JSON.stringify(key)}`);
      else if (JSON.stringify(placeholders(key)) !== JSON.stringify(placeholders(value))) issues.push(`${locale}: interpolation mismatch for ${JSON.stringify(key)}`);
    }
    for (const key of Object.keys(catalog)) if (!required.has(key)) issues.push(`${locale}: unregistered ${JSON.stringify(key)}`);
  }
  return issues;
}

export function repositoryCoverage(frontendRoot) {
  const localeRoot = join(frontendRoot, 'src/app/locales');
  const es = readSpanishCatalog(join(localeRoot, 'es.ts'));
  const catalogs = { es };
  for (const code of ['fr', 'de', 'nl', 'da', 'zh-Hans', 'it', 'pl', 'pt']) catalogs[code] = JSON.parse(readFileSync(join(localeRoot, code + '.json'), 'utf8'));
  const overrides = JSON.parse(readFileSync(join(localeRoot, 'pt-PT.json'), 'utf8'));
  catalogs['pt-PT'] = { ...catalogs.pt, ...overrides };
  const issues = Object.keys(overrides).filter(key => !Object.hasOwn(catalogs.pt, key)).map(key => `pt-PT: unknown regional key ${JSON.stringify(key)}`);
  const canonical = Object.keys(es), sourceIssues = [];
  function scan(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const file = join(directory, entry.name), local = relative(join(frontendRoot, 'src'), file).replaceAll('\\', '/');
      if (entry.isDirectory()) {
        if (local === 'app/locales' || local === 'app/scale-story' || local === 'app/contributions/secure') continue;
        scan(file);
      } else if (/\.(svelte|ts)$/.test(entry.name) && !entry.name.endsWith('.d.ts') && !privateComponents.has(basename(file))) {
        for (const message of publicMessages(readFileSync(file, 'utf8'), entry.name)) {
          if (!Object.hasOwn(es, message)) sourceIssues.push(`${local}: public message is not registered: ${JSON.stringify(message)}`);
        }
      }
    }
  }
  scan(join(frontendRoot, 'src'));
  return { catalogs, messages: canonical.length, issues: [...issues, ...catalogIssues(catalogs, canonical), ...sourceIssues] };
}
