// Writes one JSON response to stdout. Each script keeps its own exit-code policy;
// `pretty` keeps the two-space layout that flow-check and flow-review already print.
export function emitJson(value, { pretty = false } = {}) {
  process.stdout.write(`${JSON.stringify(value, null, pretty ? 2 : undefined)}\n`);
}
