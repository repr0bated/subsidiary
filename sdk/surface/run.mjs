// Runs one command of a generated SDK surface:
//   <binary> --surface                    prints the surface `opblob seal-shm` seals
//   <binary> <command> <request-json>...  calls the SDK function of that name
// The bridge runs the binary inside the caller's own container (owned-container
// exec), which has no stdin, so the request comes only from argv. Exec bounds
// each argument, so the bridge splits a large request across several; they are
// joined in order. The request carries the arguments the SDK's own types
// declare, as the surface's input schema lists them; any other key is dropped
// before the call. The result is the SDK's result fields that the output schema
// lists, with promises awaited, as one JSON line on stdout. `hooks.before` may
// take binary-level fields out of the request first; `hooks.interrupt` may turn
// an error into a result for the bridge (a model request it should answer).
export async function runSurface(sdk, surface, hooks = {}) {
  const [command, ...parts] = process.argv.slice(2);
  if (command === "--surface") return write(surface);
  const spec = command && Object.hasOwn(surface.commands, command) ? surface.commands[command] : undefined;
  if (!spec || typeof sdk[command] !== "function") fail(`unknown command: ${command ?? "(none)"}`);
  let request = readRequest(parts.join(""));
  if (hooks.before) request = hooks.before(request);
  const keys = propertyNames(spec.input);
  const args = Object.fromEntries(Object.entries(request).filter(([key]) => keys.has(key)));
  let result;
  try {
    result = spec.call === "object"
      ? await sdk[command](args)
      : await sdk[command](...spec.params.map((name) => args[name]));
    write(await jsonResult(result, spec.output));
  } catch (error) {
    const interrupted = hooks.interrupt?.(error);
    if (interrupted !== undefined) return write(interrupted);
    fail(error instanceof Error ? error.message : `${command} failed`);
  }
}

function write(value) {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function readRequest(raw) {
  if (!raw) fail("missing request JSON");
  let request;
  try {
    request = JSON.parse(raw);
  } catch {
    fail("request is not JSON");
  }
  if (!request || typeof request !== "object" || Array.isArray(request)) fail("request must be an object");
  return request;
}

// Property names a schema allows, across its union branches and local references.
function propertyNames(schema) {
  const names = new Set();
  const seen = new Set();
  const visit = (node) => {
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    if (typeof node.$ref === "string" && node.$ref.startsWith("#/$defs/")) {
      visit(schema.$defs?.[node.$ref.slice("#/$defs/".length)]);
    }
    for (const name of Object.keys(node.properties ?? {})) names.add(name);
    for (const branch of [...(node.anyOf ?? []), ...(node.oneOf ?? []), ...(node.allOf ?? [])]) visit(branch);
  };
  visit(schema);
  return names;
}

async function jsonResult(result, schema) {
  const keys = propertyNames(schema);
  if (result === null || typeof result !== "object" || keys.size === 0) {
    return JSON.parse(JSON.stringify(result ?? null));
  }
  const out = {};
  for (const key of keys) {
    let value;
    try {
      value = await result[key];
    } catch {
      // The accessor belongs to a feature this call did not use (for example
      // `output` without an output specification).
      continue;
    }
    if (value !== undefined) out[key] = value;
  }
  return JSON.parse(JSON.stringify(out));
}
