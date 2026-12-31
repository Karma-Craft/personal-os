// Runs a Pulumi program against mocks and records what it registers, so unit
// tests need no cloud credentials, state or passphrase. Self-contained: another
// Pulumi project can import or copy this file as is.
import { readFileSync } from "node:fs";
import * as Path from "node:path";
import * as Pulumi from "@pulumi/pulumi";
import { parse } from "yaml";

export type Inputs = Record<string, any>;
export type StackConfig = Readonly<Record<string, string>>;

export interface RegisteredResource {
  type: string;
  name: string;
  inputs: Inputs;
  /** The explicit provider, as `<urn>::<id>`; empty for the default provider. */
  provider?: string;
  /** Whether Pulumi leaves the real thing alone when the resource goes away. */
  retainOnDelete: boolean;
}

const resourceKey = (type: string, name: string) => `${type}::${name}`;

export interface MockStackOptions {
  /** The directory holding `Pulumi.yaml` and `Pulumi.<stack>.yaml`. */
  projectDir: string;
  /** The stack whose committed config the program runs with, such as `dev`. */
  stack: string;
  /**
   * Config merged over the committed files, by full (`aws:region`) or bare
   * (`namePrefix`, namespaced with the project name) key. Set a value here
   * to replace a `secure:` value, which the helper cannot decrypt.
   */
  config?: Record<string, string>;
  /**
   * Provider-computed values by resource type, such as an ARN. They are
   * merged over the resource's inputs. Other types echo their inputs. Without
   * an `id`, a resource's ID is its `type::name`, so no two share one.
   */
  state?: Record<
    string,
    (resource: RegisteredResource, config: StackConfig) => { id?: string; state?: Inputs }
  >;
  /**
   * Provider function results by token. `provider` is as in
   * `RegisteredResource`. An unmocked call fails, and `runMockedStack` then
   * rejects with `calls with no mock: <tokens>`.
   */
  calls?: Record<string, (inputs: Inputs, config: StackConfig, provider?: string) => Inputs>;
}

export interface MockedStack<T> {
  /** The program's module, with its stack outputs as exports. */
  program: T;
  /** The project and stack config the program ran with, by full key. */
  config: StackConfig;
  /** Every registered `type::name`, sorted; duplicates appear twice. */
  keys(): string[];
  /** The inputs of one resource; throws if it was never registered. */
  resource(type: string, name: string): Inputs;
  /** Every registered resource, in registration order. */
  resources(): RegisteredResource[];
  /** Every registered resource of a type, in registration order. */
  resourcesOfType(type: string): RegisteredResource[];
}

/**
 * Loads the stack's committed config, installs the mocks, runs the program
 * through `load` and waits until it has registered every resource. Lookups
 * are then synchronous, so a missing resource fails at once instead of
 * waiting for the test timeout.
 *
 * A program registers its resources when its module first loads, and Vitest
 * caches modules per test file. Before each extra run in the same file, such
 * as with other `config`, call `vi.resetModules()` so `load` imports the
 * program afresh; otherwise it returns the cached module and registers
 * nothing.
 */
export async function runMockedStack<T>(
  options: MockStackOptions,
  load: () => Promise<T>,
): Promise<MockedStack<T>> {
  const { project, config } = readStackConfig(
    options.projectDir,
    options.stack,
    options.config ?? {},
  );
  const registered: RegisteredResource[] = [];
  const unmocked = new Set<string>();
  const retained = new Set<string>();

  await Pulumi.runtime.setMocks(
    {
      newResource: ({ type, name, inputs, provider }) => {
        const retainOnDelete = retained.has(resourceKey(type, name));
        const resource = { type, name, inputs, provider, retainOnDelete };
        registered.push(resource);
        const computed = options.state?.[type]?.(resource, config) ?? {};
        return {
          id: computed.id ?? resourceKey(type, name),
          state: { ...inputs, ...computed.state },
        };
      },
      call: ({ token, inputs, provider }) => {
        const call = options.calls?.[token];
        if (!call) {
          unmocked.add(token);
          // Pulumi rethrows a failed invoke as `new Error(err.details)`, so
          // the message must also be in `details` to survive.
          const message = `call ${token} has no mock`;
          throw Object.assign(new Error(message), { details: message });
        }
        return call(inputs, config, provider);
      },
    },
    project,
    options.stack,
  );
  Pulumi.runtime.setAllConfig(config);
  // Pulumi doesn't pass `retainOnDelete` to the mocks, so note it from each
  // request on its way to them.
  const monitor: any = Pulumi.runtime.getMonitor();
  const registerResource = monitor.registerResource.bind(monitor);
  monitor.registerResource = (request: any, callback: unknown) => {
    if (request.getRetainondelete())
      retained.add(resourceKey(request.getType(), request.getName()));
    return registerResource(request, callback);
  };

  const program = await load();
  // Drains the queue of pending resource registrations. Nothing registers
  // after this, so the registry below is complete.
  await Pulumi.runtime.disconnect();
  // A failed call otherwise surfaces only as rejected outputs, far from the
  // cause. Fail the run itself, so `beforeAll` names each missing mock.
  if (unmocked.size > 0) {
    throw new Error(`calls with no mock: ${[...unmocked].toSorted().join(", ")}`);
  }

  return {
    program,
    config,
    keys: () => registered.map((r) => resourceKey(r.type, r.name)).toSorted(),
    resource: (type, name) => {
      const matches = registered.filter((r) => r.type === type && r.name === name);
      if (matches.length === 0)
        throw new Error(`resource ${resourceKey(type, name)} was never registered`);
      if (matches.length > 1)
        throw new Error(`resource ${resourceKey(type, name)} was registered twice`);
      return matches[0].inputs;
    },
    resources: () => [...registered],
    resourcesOfType: (type) => registered.filter((r) => r.type === type),
  };
}

/** Resolves an output's value; mocks resolve every output, so this settles. */
export function outputValue<T>(output: Pulumi.Output<T>): Promise<T> {
  return new Promise((resolve) => output.apply(resolve));
}

/**
 * Splits a registered input into its secretness and plain value. Pulumi
 * marks a whole input secret when any value nested in it is, so a secret
 * field makes its enclosing top-level input secret.
 */
export function secretInput(input: unknown): { secret: boolean; value: any } {
  const secret = Pulumi.runtime.isRpcSecret(input);
  return { secret, value: secret ? Pulumi.runtime.unwrapRpcSecret(input) : input };
}

// Merges project config from Pulumi.yaml with the stack's own config, the way
// the Pulumi CLI does, then the test's overrides. Bare keys are namespaced
// with the project name.
function readStackConfig(projectDir: string, stack: string, overrides: Record<string, string>) {
  // A stack file is absent until its stack is initialised; its config is then empty.
  const readYaml = (file: string) => {
    try {
      return parse(readFileSync(Path.join(projectDir, file), "utf8")) ?? {};
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT" && file !== "Pulumi.yaml") return {};
      throw error;
    }
  };
  const projectFile = readYaml("Pulumi.yaml");
  const stackFile = readYaml(`Pulumi.${stack}.yaml`);
  const project: string = projectFile.name;
  const fullKey = (key: string) => (key.includes(":") ? key : `${project}:${key}`);

  const config: Record<string, string> = {};
  // Secret or structured values the helper can't use unless a test overrides them.
  const unusable = new Set<string>();
  const entries = [
    ...Object.entries(projectFile.config ?? {}),
    ...Object.entries(stackFile.config ?? {}),
  ];
  for (const [rawKey, rawValue] of entries) {
    const key = fullKey(rawKey);
    unusable.delete(key);
    if (rawValue === null || typeof rawValue !== "object") {
      config[key] = String(rawValue);
      continue;
    }
    // Project config may also be `{ value }`, or a `{ type, default }` declaration.
    const value = (rawValue as Inputs).value ?? (rawValue as Inputs).default;
    if ("secure" in rawValue || (value !== undefined && typeof value === "object")) {
      delete config[key];
      unusable.add(key);
    } else if (value !== undefined) {
      config[key] = String(value);
    }
  }
  for (const [rawKey, value] of Object.entries(overrides)) {
    const key = fullKey(rawKey);
    unusable.delete(key);
    config[key] = value;
  }
  if (unusable.size > 0) {
    throw new Error(
      `config ${[...unusable].join(", ")} is secret or structured; set a plain test value with the \`config\` option`,
    );
  }
  return { project, config };
}

/**
 * Whether the program set `protect` on a resource. The mocks never see
 * resource options, so this reads the field Pulumi keeps them in.
 */
export function isProtected(resource: Pulumi.Resource): boolean {
  // oxlint-disable-next-line no-underscore-dangle -- Pulumi's name for it
  return (resource as unknown as { __protect?: boolean }).__protect === true;
}
